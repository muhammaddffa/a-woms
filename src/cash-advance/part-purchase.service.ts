import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { sumDecimals } from '../common/utils/decimal.util.js';
import { hasPermission } from '../common/utils/garage-adapter.js';
import {
  lockNumberSeries,
  nextNumber,
} from '../common/utils/number-generator.util.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WorkflowSettingService } from '../workflow-setting/workflow-setting.service.js';
import { DEAD_STATUSES, yymm } from './cash-advance.helpers.js';
import { CashAdvanceService } from './cash-advance.service.js';
import type { CreatePartPurchaseDto } from './dto/part-purchase.dto.js';

const NOT_FOUND = 'Cashbon pembelian part tidak ditemukan';

// Cashbon pembelian part garasi (tipe PART_PURCHASE). Alur setelah dibuat memakai langkah cashbon yang
// sudah ada (cek, setujui, bayar, verifikasi transfer, LPJ, pengembalian) tanpa perubahan perilaku.
// Perbedaan: tanpa Work Order, baris menunjuk item Permintaan Pembelian, tanpa biaya di luar rencana,
// dan tanpa tagihan ke customer.
@Injectable()
export class PartPurchaseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly advances: CashAdvanceService,
    private readonly workflow: WorkflowSettingService,
  ) {}

  async create(actor: AuthUser, dto: CreatePartPurchaseDto) {
    const holderId = dto.holderId ?? actor.id;
    const holder = await this.prisma.user.findUnique({
      where: { id: holderId },
      select: { isActive: true, fullName: true },
    });
    if (!holder?.isActive)
      throw new BadRequestException(
        'Pemegang dana tidak ditemukan atau tidak aktif',
      );

    const prefix = `PP/${yymm(dto.advanceDate)}/`;
    const id = await this.prisma.$transaction(async (tx) => {
      // Kunci baris permintaan lebih dulu (urutan tetap) agar pembatalan permintaan dan pembuatan cashbon
      // yang bersamaan tidak keduanya lolos, lalu kunci baris item untuk batas kumulatif.
      await tx.$queryRaw`SELECT id FROM purchase_requests WHERE id = ${dto.purchaseRequestId}::uuid FOR UPDATE`;
      const itemIds = dto.items.map((i) => i.purchaseRequestItemId).sort();
      await tx.$queryRaw`SELECT id FROM purchase_request_items WHERE id = ANY(${itemIds}::uuid[]) ORDER BY id FOR UPDATE`;

      const pr = await tx.purchaseRequest.findUnique({
        where: { id: dto.purchaseRequestId },
        select: {
          number: true,
          status: true,
          items: {
            select: {
              id: true,
              estimatedTotal: true,
              part: { select: { code: true } },
            },
          },
        },
      });
      if (!pr)
        throw new NotFoundException('Permintaan Pembelian tidak ditemukan');
      if (pr.status !== 'PRICED') {
        throw new ConflictException(
          'Cashbon hanya dapat dibuat dari Permintaan Pembelian berstatus PRICED',
        );
      }
      const byId = new Map(pr.items.map((i) => [i.id, i]));
      for (const input of dto.items) {
        if (!byId.has(input.purchaseRequestItemId)) {
          throw new BadRequestException(
            'Ada baris yang bukan bagian dari Permintaan Pembelian ini',
          );
        }
      }

      // Batas kumulatif per baris: seluruh cashbon aktif untuk satu baris <= estimasi total baris.
      const existing = await tx.cashAdvanceItem.groupBy({
        by: ['purchaseRequestItemId'],
        where: {
          purchaseRequestItemId: { in: itemIds },
          cashAdvance: { status: { notIn: DEAD_STATUSES } },
        },
        _sum: { advanceAmount: true },
      });
      const used = new Map<string, Prisma.Decimal>();
      for (const e of existing) {
        if (e.purchaseRequestItemId)
          used.set(
            e.purchaseRequestItemId,
            e._sum.advanceAmount ?? new Prisma.Decimal(0),
          );
      }
      for (const input of dto.items) {
        const item = byId.get(input.purchaseRequestItemId)!;
        const remaining = (item.estimatedTotal ?? new Prisma.Decimal(0)).sub(
          used.get(item.id) ?? 0,
        );
        if (new Prisma.Decimal(input.advanceAmount).gt(remaining)) {
          throw new ConflictException(
            `Pengajuan untuk part ${item.part.code} melebihi estimasi. Sisa yang dapat diajukan: ${remaining.toFixed(2)}`,
          );
        }
      }

      await lockNumberSeries(tx, prefix);
      const last = await tx.cashAdvance.findFirst({
        where: { number: { startsWith: prefix } },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      const total = sumDecimals(dto.items.map((i) => i.advanceAmount));
      const created = await tx.cashAdvance.create({
        data: {
          number: nextNumber(prefix, last?.number ?? null),
          advanceType: 'PART_PURCHASE',
          advanceDate: dto.advanceDate,
          recipient: dto.recipient ?? holder.fullName,
          holderId,
          description: dto.description ?? `Pembelian part ${pr.number}`,
          requiredSteps: await this.workflow.resolveRequiredSteps(
            tx,
            'CASH_ADVANCE',
            total,
          ),
          createdById: actor.id,
          items: {
            create: dto.items.map((i) => ({
              purchaseRequestItemId: i.purchaseRequestItemId,
              advanceAmount: i.advanceAmount,
              note: i.note,
            })),
          },
        },
        select: { id: true },
      });
      return created.id;
    });
    return this.advances.findOne(id);
  }

  // Pembuat dan pemegang dana melihat cashbon miliknya; pemegang cash_advance:view melihat semua.
  // Selain itu dianggap tidak ada (404).
  async get(actor: AuthUser, id: string) {
    const ca = await this.prisma.cashAdvance.findFirst({
      where: { id, advanceType: 'PART_PURCHASE' },
      select: { createdById: true, holderId: true },
    });
    if (!ca) throw new NotFoundException(NOT_FOUND);
    if (
      ca.createdById !== actor.id &&
      ca.holderId !== actor.id &&
      !hasPermission(actor, 'cash_advance:view')
    ) {
      throw new NotFoundException(NOT_FOUND);
    }
    return this.advances.findOne(id);
  }

  // Jalur pembatalan oleh pembuat (garasi tidak memegang cash_advance:create). Hanya tipe PART_PURCHASE.
  async cancel(actor: AuthUser, id: string, reason: string) {
    const ca = await this.prisma.cashAdvance.findFirst({
      where: { id, advanceType: 'PART_PURCHASE' },
      select: { id: true },
    });
    if (!ca) throw new NotFoundException(NOT_FOUND);
    return this.advances.cancel(actor, id, reason);
  }
}
