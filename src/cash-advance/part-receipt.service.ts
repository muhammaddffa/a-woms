import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalService } from '../approval/approval.service.js';
import type { AuthUser } from '../auth/types/auth.types.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StockService } from '../stock/stock.service.js';
import {
  DEAD_STATUSES,
  reportStartStatus,
  type Db,
} from './cash-advance.helpers.js';
import type { ConfirmReceiptDto } from './dto/part-receipt.dto.js';

const NOT_FOUND = 'Cashbon pembelian part tidak ditemukan';

// Konfirmasi penerimaan fisik barang (Step 7f-3). Dilakukan staf garasi yang BUKAN pembuat dan BUKAN pemegang dana
// (yang membeli tidak mengonfirmasi penerimaannya sendiri). Wajib sebelum LPJ diajukan. Stok IN dibuat saat LPJ
// disetujui (CashAdvanceReportService.approve): qty = qty terkonfirmasi, harga satuan = realisasi LPJ / qty.
// Tidak ada nilai uang pada respons endpoint ini.
@Injectable()
export class PartReceiptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly approvals: ApprovalService,
  ) {}

  private async loadAdvance(db: Db, id: string) {
    const ca = await db.cashAdvance.findFirst({
      where: { id, advanceType: 'PART_PURCHASE' },
      select: {
        id: true,
        number: true,
        status: true,
        requiredSteps: true,
        createdById: true,
        holderId: true,
        items: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            purchaseRequestItemId: true,
            purchaseRequestItem: {
              select: {
                quantity: true,
                part: {
                  select: { id: true, code: true, name: true, unit: true },
                },
              },
            },
            receiptItem: { select: { receivedQuantity: true } },
          },
        },
        purchaseReceipt: {
          select: {
            id: true,
            receivedAt: true,
            note: true,
            postedAt: true,
            warehouseId: true,
            receivedBy: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!ca) throw new NotFoundException(NOT_FOUND);
    return ca;
  }

  // Qty yang sudah dikonfirmasi pada cashbon AKTIF lain untuk baris permintaan yang sama.
  private async othersReceived(
    db: Db,
    prItemIds: string[],
    excludeCashAdvanceId: string,
  ) {
    const rows = await db.purchaseReceiptItem.findMany({
      where: {
        cashAdvanceItem: {
          purchaseRequestItemId: { in: prItemIds },
          cashAdvanceId: { not: excludeCashAdvanceId },
          cashAdvance: { status: { notIn: DEAD_STATUSES } },
        },
      },
      select: {
        receivedQuantity: true,
        cashAdvanceItem: { select: { purchaseRequestItemId: true } },
      },
    });
    const map = new Map<string, Prisma.Decimal>();
    for (const r of rows) {
      const key = r.cashAdvanceItem.purchaseRequestItemId;
      if (!key) continue;
      map.set(
        key,
        (map.get(key) ?? new Prisma.Decimal(0)).plus(r.receivedQuantity),
      );
    }
    return map;
  }

  async get(actor: AuthUser, id: string) {
    const ca = await this.loadAdvance(this.prisma, id);
    const prItemIds = ca.items.flatMap((i) =>
      i.purchaseRequestItemId ? [i.purchaseRequestItemId] : [],
    );
    const others = await this.othersReceived(this.prisma, prItemIds, id);
    const open = reportStartStatus(ca.requiredSteps);
    // Alasan penerima (actor) tidak dapat mengonfirmasi; undefined bila dapat. Urutan: sudah diposting, status
    // belum/tidak lagi tahap penerimaan, lalu pemisahan tugas (pembuat atau pemegang dana).
    const blockedReason: 'POSTED' | 'STATUS' | 'SEPARATION' | undefined = ca
      .purchaseReceipt?.postedAt
      ? 'POSTED'
      : ca.status !== open
        ? 'STATUS'
        : ca.holderId === actor.id || ca.createdById === actor.id
          ? 'SEPARATION'
          : undefined;
    return {
      cashAdvanceId: ca.id,
      number: ca.number,
      status: ca.status,
      canConfirm: blockedReason === undefined,
      blockedReason,
      receipt: ca.purchaseReceipt
        ? {
            receivedAt: ca.purchaseReceipt.receivedAt,
            receivedBy: ca.purchaseReceipt.receivedBy,
            note: ca.purchaseReceipt.note,
            posted: ca.purchaseReceipt.postedAt !== null,
          }
        : null,
      items: ca.items.map((i) => {
        const ordered =
          i.purchaseRequestItem?.quantity ?? new Prisma.Decimal(0);
        const elsewhere =
          (i.purchaseRequestItemId && others.get(i.purchaseRequestItemId)) ||
          new Prisma.Decimal(0);
        return {
          cashAdvanceItemId: i.id,
          part: i.purchaseRequestItem?.part ?? null,
          orderedQuantity: ordered,
          receivable: ordered.minus(elsewhere),
          receivedQuantity: i.receiptItem?.receivedQuantity ?? null,
        };
      }),
    };
  }

  // Daftar cashbon pembelian part yang menunggu konfirmasi penerimaan, untuk calon penerima (bukan pembuat dan bukan
  // pemegang dana). Tanpa nilai uang. Status "terbuka" = TRANSFER_VERIFIED, atau PAID bila verifikasi transfer tidak berlaku.
  async listPending(actor: AuthUser) {
    const rows = await this.prisma.cashAdvance.findMany({
      where: {
        advanceType: 'PART_PURCHASE',
        createdById: { not: actor.id },
        holderId: { not: actor.id },
        OR: [
          { status: 'TRANSFER_VERIFIED' },
          {
            status: 'PAID',
            NOT: { requiredSteps: { has: 'VERIFY_TRANSFER' } },
          },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        number: true,
        advanceDate: true,
        holder: { select: { id: true, fullName: true } },
        items: {
          orderBy: { id: 'asc' },
          select: {
            purchaseRequestItem: {
              select: {
                quantity: true,
                part: { select: { code: true, name: true, unit: true } },
              },
            },
          },
        },
        purchaseReceipt: { select: { id: true } },
      },
    });
    return {
      count: rows.length,
      items: rows.map((r) => ({
        cashAdvanceId: r.id,
        number: r.number,
        advanceDate: r.advanceDate,
        holder: r.holder,
        confirmed: r.purchaseReceipt !== null,
        parts: r.items.flatMap((i) =>
          i.purchaseRequestItem
            ? [
                {
                  ...i.purchaseRequestItem.part,
                  orderedQuantity: i.purchaseRequestItem.quantity,
                },
              ]
            : [],
        ),
      })),
    };
  }

  // Membuat atau mengganti konfirmasi (selama cashbon masih pada status pembukaan LPJ dan stok belum diposting).
  async put(actor: AuthUser, id: string, dto: ConfirmReceiptDto) {
    const pre = await this.loadAdvance(this.prisma, id);
    if (pre.holderId === actor.id || pre.createdById === actor.id) {
      throw new ForbiddenException(
        'Penerima barang tidak boleh pembuat cashbon atau pemegang dana (pemisahan tugas)',
      );
    }
    const warehouseId =
      pre.purchaseReceipt?.warehouseId ?? (await this.stock.resolveWarehouse());
    const itemIds = pre.items
      .flatMap((i) =>
        i.purchaseRequestItemId ? [i.purchaseRequestItemId] : [],
      )
      .sort();

    await this.prisma.$transaction(
      async (tx) => {
        // Kunci cashbon, lalu baris permintaan (urutan id) agar dua konfirmasi bersamaan tidak sama-sama lolos batas.
        await tx.$queryRaw`SELECT id FROM cash_advances WHERE id = ${id}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM purchase_request_items WHERE id = ANY(${itemIds}::uuid[]) ORDER BY id FOR UPDATE`;

        const ca = await this.loadAdvance(tx, id);
        const open = reportStartStatus(ca.requiredSteps);
        if (ca.status !== open) {
          throw new ConflictException(
            `Penerimaan barang hanya dapat dikonfirmasi saat status ${open}. Status saat ini: ${ca.status}`,
          );
        }
        if (ca.purchaseReceipt?.postedAt) {
          throw new ConflictException(
            'Penerimaan sudah diposting ke stok dan tidak dapat diubah',
          );
        }

        const given = new Map(
          dto.items.map((i) => [i.cashAdvanceItemId, i.receivedQuantity]),
        );
        if (
          given.size !== ca.items.length ||
          !ca.items.every((i) => given.has(i.id))
        ) {
          throw new BadRequestException(
            'Qty diterima wajib diisi untuk seluruh baris cashbon, masing-masing satu kali',
          );
        }

        const others = await this.othersReceived(tx, itemIds, id);
        for (const it of ca.items) {
          const qty = new Prisma.Decimal(given.get(it.id)!);
          const ordered =
            it.purchaseRequestItem?.quantity ?? new Prisma.Decimal(0);
          const limit = ordered.minus(
            (it.purchaseRequestItemId &&
              others.get(it.purchaseRequestItemId)) ||
              0,
          );
          if (qty.gt(limit)) {
            throw new ConflictException(
              `Part ${it.purchaseRequestItem?.part.code ?? '-'}: qty diterima melebihi yang diminta. ` +
                `Sisa yang dapat dikonfirmasi: ${limit.toFixed(4)}`,
            );
          }
        }

        let receiptId: string;
        if (ca.purchaseReceipt) {
          receiptId = ca.purchaseReceipt.id;
          await tx.purchaseReceiptItem.deleteMany({ where: { receiptId } });
          await tx.purchaseReceipt.update({
            where: { id: receiptId },
            data: {
              receivedById: actor.id,
              receivedAt: new Date(),
              note: dto.note ?? null,
            },
          });
        } else {
          const created = await tx.purchaseReceipt.create({
            data: {
              cashAdvanceId: id,
              warehouseId,
              receivedById: actor.id,
              note: dto.note ?? null,
            },
            select: { id: true },
          });
          receiptId = created.id;
        }
        await tx.purchaseReceiptItem.createMany({
          data: ca.items.map((it) => ({
            receiptId,
            cashAdvanceItemId: it.id,
            receivedQuantity: new Prisma.Decimal(given.get(it.id)!),
          })),
        });
        await this.approvals.record(tx, {
          docType: 'CASH_ADVANCE',
          docId: id,
          step: 'RECEIVE',
          action: 'DONE',
          actorId: actor.id,
          note: 'Penerimaan barang dikonfirmasi',
        });
      },
      { timeout: 15_000 },
    );
    return this.get(actor, id);
  }
}
