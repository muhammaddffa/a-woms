import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalService } from '../approval/approval.service.js';
import type { AuthUser } from '../auth/types/auth.types.js';
import { hasPermission } from '../common/utils/garage-adapter.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ZERO, round2, round4, type Dec } from '../stock/stock.math.js';
import { StockService } from '../stock/stock.service.js';
import type {
  CancelPurchaseRequestDto,
  CreatePurchaseRequestDto,
  ListPurchaseRequestQuery,
  PricingDto,
  PurchaseRequestItemDto,
  UpdatePurchaseRequestDto,
} from './dto/purchase-request.dto.js';

type Tx = Prisma.TransactionClient;

const NOT_FOUND = 'Permintaan Pembelian tidak ditemukan';
// Status yang masih "membuka" kebutuhan (dikurangkan dari saran). 7f-3 akan menyesuaikan setelah penerimaan.
const ACTIVE_STATUSES = ['DRAFT', 'SUBMITTED', 'PRICED'] as const;

const partBrief = {
  select: { id: true, code: true, name: true, unit: true },
} as const;
const userBrief = { select: { id: true, fullName: true } } as const;

const itemSelect = {
  id: true,
  lineNo: true,
  quantity: true,
  source: true,
  damageReportId: true,
  note: true,
  estimatedUnitCost: true,
  estimatedTotal: true,
  part: partBrief,
} satisfies Prisma.PurchaseRequestItemSelect;

const prSelect = {
  id: true,
  number: true,
  status: true,
  note: true,
  submittedAt: true,
  pricedAt: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  updatedAt: true,
  createdBy: userBrief,
  pricedBy: userBrief,
  items: { orderBy: { lineNo: 'asc' }, select: itemSelect },
} satisfies Prisma.PurchaseRequestSelect;

type PrRow = Prisma.PurchaseRequestGetPayload<{ select: typeof prSelect }>;

// Harga (estimatedUnitCost, estimatedTotal, totalEstimate) dibuang bila pengguna tanpa part_cost:read.
function present(pr: PrRow, canCost: boolean) {
  if (canCost) {
    const total = round2(
      pr.items.reduce((s, i) => s.plus(i.estimatedTotal ?? ZERO), ZERO),
    );
    return { ...pr, totalEstimate: total };
  }
  return {
    ...pr,
    items: pr.items.map((i) => {
      const { estimatedUnitCost: _u, estimatedTotal: _t, ...rest } = i;
      return rest;
    }),
  };
}

@Injectable()
export class PurchaseRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly approvals: ApprovalService,
  ) {}

  // Draf hanya terlihat oleh pembuatnya; status lain terlihat bagi pemegang purchase_request:read.
  private visible(actor: AuthUser): Prisma.PurchaseRequestWhereInput {
    return { OR: [{ status: { not: 'DRAFT' } }, { createdById: actor.id }] };
  }

  async list(actor: AuthUser, q: ListPurchaseRequestQuery) {
    const where: Prisma.PurchaseRequestWhereInput = {
      AND: [this.visible(actor), q.status ? { status: q.status } : {}],
    };
    const [rows, total] = await Promise.all([
      this.prisma.purchaseRequest.findMany({
        where,
        select: prSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit,
        skip: q.offset,
      }),
      this.prisma.purchaseRequest.count({ where }),
    ]);
    const canCost = hasPermission(actor, 'part_cost:read');
    return {
      total,
      limit: q.limit,
      offset: q.offset,
      items: rows.map((r) => present(r, canCost)),
    };
  }

  async get(actor: AuthUser, id: string) {
    const row = await this.prisma.purchaseRequest.findFirst({
      where: { AND: [{ id }, this.visible(actor)] },
      select: prSelect,
    });
    // 404 (bukan 403) agar draf milik orang lain tidak terbuka.
    if (!row) throw new NotFoundException(NOT_FOUND);
    const canCost = hasPermission(actor, 'part_cost:read');
    return {
      ...present(row, canCost),
      advances: await this.advanceSummary(id, canCost),
    };
  }

  // Validasi baris: part unik, aktif; sumber WAITING_PART harus menunjuk laporan WAITING_PART yang memakai part itu.
  private async assertItems(items: PurchaseRequestItemDto[]) {
    const ids = items.map((i) => i.partId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Part duplikat dalam satu permintaan');
    const found = await this.prisma.part.count({
      where: { id: { in: ids }, isActive: true },
    });
    if (found !== ids.length)
      throw new BadRequestException('Part tidak ditemukan atau tidak aktif');
    for (const it of items) {
      if (it.source !== 'WAITING_PART') continue;
      const n = await this.prisma.damageAssessment.count({
        where: {
          partId: it.partId,
          item: {
            damageReportId: it.damageReportId!,
            damageReport: { status: 'WAITING_PART' },
          },
        },
      });
      if (n === 0) {
        throw new BadRequestException(
          'Laporan bukan berstatus WAITING_PART atau tidak membutuhkan part tersebut',
        );
      }
    }
  }

  private itemData(items: PurchaseRequestItemDto[]) {
    return items.map((it, i) => ({
      lineNo: i + 1,
      partId: it.partId,
      quantity: new Prisma.Decimal(it.quantity),
      source: it.source,
      damageReportId: it.damageReportId ?? null,
      note: it.note ?? null,
    }));
  }

  async create(actor: AuthUser, dto: CreatePurchaseRequestDto) {
    await this.assertItems(dto.items);
    const id = await this.prisma.$transaction(async (tx: Tx) => {
      const number = await this.nextNumber(tx);
      const pr = await tx.purchaseRequest.create({
        data: {
          number,
          note: dto.note ?? null,
          createdById: actor.id,
          items: { create: this.itemData(dto.items) },
        },
        select: { id: true },
      });
      return pr.id;
    });
    return this.get(actor, id);
  }

  // Hanya pembuat, hanya DRAFT. items mengganti seluruh daftar.
  async update(actor: AuthUser, id: string, dto: UpdatePurchaseRequestDto) {
    const own = await this.prisma.purchaseRequest.findFirst({
      where: { id, createdById: actor.id },
      select: { status: true },
    });
    if (!own) throw new NotFoundException(NOT_FOUND);
    if (own.status !== 'DRAFT')
      throw new ConflictException(
        'Permintaan hanya dapat diubah saat berstatus DRAFT',
      );
    if (dto.items) await this.assertItems(dto.items);

    await this.prisma.$transaction(async (tx: Tx) => {
      const res = await tx.purchaseRequest.updateMany({
        where: { id, createdById: actor.id, status: 'DRAFT' },
        data: { note: dto.note, updatedAt: new Date() },
      });
      if (res.count !== 1)
        throw new ConflictException(
          'Permintaan hanya dapat diubah saat berstatus DRAFT',
        );
      if (dto.items) {
        await tx.purchaseRequestItem.deleteMany({
          where: { purchaseRequestId: id },
        });
        await tx.purchaseRequestItem.createMany({
          data: this.itemData(dto.items).map((d) => ({
            ...d,
            purchaseRequestId: id,
          })),
        });
      }
    });
    return this.get(actor, id);
  }

  async submit(actor: AuthUser, id: string) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const own = await tx.purchaseRequest.findFirst({
        where: { id, createdById: actor.id },
        select: { status: true, _count: { select: { items: true } } },
      });
      if (!own) throw new NotFoundException(NOT_FOUND);
      if (own.status !== 'DRAFT')
        throw new ConflictException(
          'Hanya permintaan berstatus DRAFT yang dapat diajukan',
        );
      if (own._count.items === 0)
        throw new BadRequestException(
          'Permintaan harus memuat minimal satu part',
        );
      const res = await tx.purchaseRequest.updateMany({
        where: { id, createdById: actor.id, status: 'DRAFT' },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      });
      if (res.count !== 1)
        throw new ConflictException(
          'Hanya permintaan berstatus DRAFT yang dapat diajukan',
        );
      await this.approvals.record(tx, {
        docType: 'PURCHASE_REQUEST',
        docId: id,
        step: 'SUBMIT',
        action: 'DONE',
        actorId: actor.id,
        note: 'Permintaan Pembelian diajukan',
      });
    });
    return this.get(actor, id);
  }

  // SUBMITTED -> PRICED (dapat diisi ulang saat PRICED). Seluruh baris wajib diisi. Pengisi harga tidak boleh
  // pembuat permintaan (pemisahan tugas). Total = round(qty x harga satuan, 2).
  async price(actor: AuthUser, id: string, dto: PricingDto) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const pr = await tx.purchaseRequest.findFirst({
        where: { AND: [{ id }, this.visible(actor)] },
        select: {
          status: true,
          createdById: true,
          items: { select: { id: true, quantity: true } },
        },
      });
      if (!pr) throw new NotFoundException(NOT_FOUND);
      if (pr.status !== 'SUBMITTED' && pr.status !== 'PRICED') {
        throw new ConflictException(
          'Harga hanya dapat diisi saat berstatus SUBMITTED atau PRICED',
        );
      }
      if (pr.createdById === actor.id) {
        throw new ForbiddenException(
          'Pembuat permintaan tidak boleh mengisi harganya sendiri',
        );
      }
      const given = dto.items.map((i) => i.itemId);
      const expected = pr.items.map((i) => i.id);
      if (
        new Set(given).size !== given.length ||
        given.length !== expected.length ||
        !expected.every((e) => given.includes(e))
      ) {
        throw new BadRequestException(
          'Harga wajib diisi untuk seluruh baris, masing-masing satu kali',
        );
      }
      // Kunci: pembaruan bersyarat status sebelum menulis harga.
      const guard = await tx.purchaseRequest.updateMany({
        where: { id, status: { in: ['SUBMITTED', 'PRICED'] } },
        data: { status: 'PRICED', pricedAt: new Date(), pricedById: actor.id },
      });
      if (guard.count !== 1)
        throw new ConflictException('Status permintaan sudah berubah');
      await this.assertNoActiveAdvances(tx, id, 'Harga tidak dapat diubah');
      const qtyById = new Map(pr.items.map((i) => [i.id, i.quantity]));
      for (const row of dto.items) {
        const unit = round4(row.estimatedUnitCost);
        await tx.purchaseRequestItem.update({
          where: { id: row.itemId },
          data: {
            estimatedUnitCost: unit,
            estimatedTotal: round2(qtyById.get(row.itemId)!.times(unit)),
          },
        });
      }
      await this.approvals.record(tx, {
        docType: 'PURCHASE_REQUEST',
        docId: id,
        step: 'PRICE',
        action: 'DONE',
        actorId: actor.id,
        note: 'Estimasi harga diisi',
      });
    });
    return this.get(actor, id);
  }

  // DRAFT, SUBMITTED, atau PRICED -> CANCELLED. Pembuat atau pemegang purchase_request:price.
  async cancel(actor: AuthUser, id: string, dto: CancelPurchaseRequestDto) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const pr = await tx.purchaseRequest.findFirst({
        where: { AND: [{ id }, this.visible(actor)] },
        select: { status: true, createdById: true },
      });
      if (!pr) throw new NotFoundException(NOT_FOUND);
      if (
        pr.createdById !== actor.id &&
        !hasPermission(actor, 'purchase_request:price')
      ) {
        throw new ForbiddenException(
          'Hanya pembuat atau keuangan yang dapat membatalkan permintaan',
        );
      }
      if (
        !ACTIVE_STATUSES.includes(pr.status as (typeof ACTIVE_STATUSES)[number])
      ) {
        throw new ConflictException('Permintaan sudah dibatalkan');
      }
      const res = await tx.purchaseRequest.updateMany({
        where: { id, status: { in: [...ACTIVE_STATUSES] } },
        data: {
          status: 'CANCELLED',
          cancelReason: dto.reason,
          cancelledAt: new Date(),
        },
      });
      if (res.count !== 1)
        throw new ConflictException('Status permintaan sudah berubah');
      await this.assertNoActiveAdvances(
        tx,
        id,
        'Permintaan tidak dapat dibatalkan',
      );
      await this.approvals.record(tx, {
        docType: 'PURCHASE_REQUEST',
        docId: id,
        step: 'SUBMIT',
        action: 'REJECT',
        actorId: actor.id,
        note: `Dibatalkan: ${dto.reason}`.slice(0, 500),
      });
    });
    return this.get(actor, id);
  }

  // Saran kebutuhan pembelian = (kebutuhan laporan WAITING_PART + stok minimum - stok tersedia) - qty pada
  // Permintaan Pembelian aktif. Hanya kuantitas, tanpa harga. Dihitung dari data terkini (tidak disimpan).
  async suggestions() {
    const warehouseId = await this.stock.resolveWarehouse();

    const waiting = await this.prisma.damageAssessment.findMany({
      where: {
        partId: { not: null },
        quantity: { not: null },
        item: { damageReport: { status: 'WAITING_PART' } },
      },
      select: {
        partId: true,
        quantity: true,
        item: { select: { damageReportId: true } },
      },
    });
    const demand = new Map<string, { qty: Dec; reports: Set<string> }>();
    for (const a of waiting) {
      const cur = demand.get(a.partId!) ?? {
        qty: ZERO,
        reports: new Set<string>(),
      };
      cur.qty = cur.qty.plus(a.quantity!);
      cur.reports.add(a.item.damageReportId);
      demand.set(a.partId!, cur);
    }
    const lowParts = await this.prisma.part.findMany({
      where: { isActive: true, minStock: { gt: 0 } },
      select: { id: true },
    });
    const ids = [...new Set([...demand.keys(), ...lowParts.map((p) => p.id)])];
    if (ids.length === 0) return { warehouseId, count: 0, items: [] };

    const parts = await this.prisma.part.findMany({
      where: { id: { in: ids }, isActive: true },
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        unit: true,
        minStock: true,
        balances: {
          where: { warehouseId },
          select: { onHand: true, reserved: true },
        },
      },
    });
    const open = await this.prisma.purchaseRequestItem.findMany({
      where: {
        partId: { in: ids },
        purchaseRequest: { status: { in: [...ACTIVE_STATUSES] } },
      },
      select: { id: true, partId: true, quantity: true },
    });
    // Qty yang sudah diterima dan diposting ke stok (7f-3) tidak lagi dihitung sebagai permintaan terbuka:
    // stok fisiknya sudah menambah "tersedia", sehingga tanpa pengurangan ini kebutuhan terhitung ganda.
    const postedReceipts = await this.prisma.purchaseReceiptItem.findMany({
      where: {
        receipt: { postedAt: { not: null } },
        cashAdvanceItem: { purchaseRequestItemId: { in: open.map((o) => o.id) } },
      },
      select: {
        receivedQuantity: true,
        cashAdvanceItem: { select: { purchaseRequestItemId: true } },
      },
    });
    const receivedByItem = new Map<string, Dec>();
    for (const r of postedReceipts) {
      const key = r.cashAdvanceItem.purchaseRequestItemId;
      if (key)
        receivedByItem.set(key, (receivedByItem.get(key) ?? ZERO).plus(r.receivedQuantity));
    }
    const openByPart = new Map<string, Dec>();
    for (const o of open) {
      const remaining = o.quantity.minus(receivedByItem.get(o.id) ?? ZERO);
      if (remaining.lessThanOrEqualTo(0)) continue;
      openByPart.set(o.partId, (openByPart.get(o.partId) ?? ZERO).plus(remaining));
    }

    const items = parts.flatMap((p) => {
      const b = p.balances[0];
      const available = b ? round4(b.onHand.minus(b.reserved)) : ZERO;
      const d = demand.get(p.id);
      const waitingDemand = d ? d.qty : ZERO;
      const alreadyRequested = openByPart.get(p.id) ?? ZERO;
      const need = waitingDemand.plus(p.minStock).minus(available);
      const suggestedQuantity = round4(need.minus(alreadyRequested));
      if (suggestedQuantity.lessThanOrEqualTo(0)) return [];
      const sources: string[] = [];
      if (waitingDemand.greaterThan(0)) sources.push('WAITING_PART');
      if (available.lessThan(p.minStock)) sources.push('LOW_STOCK');
      return [
        {
          partId: p.id,
          code: p.code,
          name: p.name,
          unit: p.unit,
          available,
          minStock: p.minStock,
          waitingDemand,
          alreadyRequested,
          suggestedQuantity,
          sources,
          damageReportIds: d ? [...d.reports] : [],
        },
      ];
    });
    return { warehouseId, count: items.length, items };
  }

  // Cashbon aktif (belum ditolak atau dibatalkan) menahan perubahan harga dan pembatalan permintaan.
  // Dipanggil SETELAH pembaruan bersyarat pada baris permintaan (yang mengunci baris itu), sehingga pembuatan
  // cashbon yang bersamaan (yang mengunci baris yang sama lebih dulu) selalu terlihat di sini.
  private async assertNoActiveAdvances(tx: Tx, id: string, prefix: string) {
    const n = await tx.cashAdvanceItem.count({
      where: {
        purchaseRequestItem: { purchaseRequestId: id },
        cashAdvance: { status: { notIn: ['REJECTED', 'CANCELLED'] } },
      },
    });
    if (n > 0)
      throw new ConflictException(
        `${prefix}: masih ada cashbon aktif untuk permintaan ini`,
      );
  }

  // Ringkasan cashbon pembelian part untuk satu permintaan. Nilai uang hanya bagi pemegang part_cost:read.
  private async advanceSummary(prId: string, canCost: boolean) {
    const rows = await this.prisma.cashAdvanceItem.findMany({
      where: { purchaseRequestItem: { purchaseRequestId: prId } },
      select: {
        advanceAmount: true,
        cashAdvance: { select: { id: true, number: true, status: true } },
      },
    });
    const map = new Map<
      string,
      { id: string; number: string; status: string; amount: Dec }
    >();
    for (const r of rows) {
      const cur = map.get(r.cashAdvance.id) ?? {
        ...r.cashAdvance,
        amount: ZERO,
      };
      cur.amount = cur.amount.plus(r.advanceAmount);
      map.set(r.cashAdvance.id, cur);
    }
    return [...map.values()]
      .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0))
      .map((a) =>
        canCost ? a : { id: a.id, number: a.number, status: a.status },
      );
  }

  // Nomor PR/YYMM/NNNN (bulan WIB), aman untuk permintaan bersamaan (advisory lock per bulan + unique).
  private async nextNumber(tx: Tx): Promise<string> {
    const wib = new Date(Date.now() + 7 * 3_600_000);
    const prefix = `PR/${String(wib.getUTCFullYear()).slice(2)}${String(wib.getUTCMonth() + 1).padStart(2, '0')}/`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
    const last = await tx.purchaseRequest.findFirst({
      where: { number: { startsWith: prefix } },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    const seq = last
      ? Number.parseInt(last.number.slice(prefix.length), 10) + 1
      : 1;
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }
}
