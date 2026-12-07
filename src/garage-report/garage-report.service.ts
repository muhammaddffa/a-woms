import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StockService } from '../stock/stock.service.js';
import { dayStartWib } from '../stock/stock.math.js';
import type { SummaryQuery, TransactionsQuery } from './dto/garage-report.dto.js';

const WIB_MS = 7 * 3600 * 1000;
export const EXPORT_MAX_ROWS = 20_000;

const currentMonthWib = () => new Date(Date.now() + WIB_MS).toISOString().slice(0, 7);
const shift = (ym: string, delta: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const fmtWib = (d: Date) =>
  new Date(d.getTime() + WIB_MS).toISOString().replace('T', ' ').slice(0, 16);

export interface MonthPoint {
  month: string;
  /** Nilai barang diterima (stok masuk dari pembelian): beban yang sudah terjadi. */
  receivedValue: number;
  /** Kas pembelian part yang LPJ-nya disetujui bulan itu (realisasi). */
  cashPurchase: number;
  /** Nilai part yang dipakai di Perintah Perbaikan. */
  repairUsage: number;
  /** Nilai penyesuaian stok bertanda (+ tambah, - kurang). */
  adjustment: number;
}

export interface TransactionRow {
  id: string;
  at: string;
  type: string;
  source: string;
  documentNo: string;
  partCode: string;
  partName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  total: number;
  actor: string;
  note: string;
}

@Injectable()
export class GarageReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
  ) {}

  async summary(q: SummaryQuery) {
    const month = q.month ?? currentMonthWib();
    const months = Array.from({ length: 12 }, (_, i) => shift(month, i - 11));
    const from = dayStartWib(`${months[0]}-01`);
    const to = dayStartWib(`${shift(month, 1)}-01`);

    const mv = await this.prisma.$queryRaw<
      Array<{ month: string; type: string; source: string; total: unknown; signed: unknown }>
    >(Prisma.sql`
      SELECT to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month,
             type::text AS type, source_type::text AS source,
             SUM(total_cost) AS total, SUM(quantity_delta * unit_cost) AS signed
      FROM stock_movements
      WHERE created_at >= ${from} AND created_at < ${to}
      GROUP BY 1, 2, 3`);

    // Kas keluar pembelian part = realisasi LPJ yang disetujui pada bulan itu.
    const cash = await this.prisma.$queryRaw<Array<{ month: string; total: unknown }>>(Prisma.sql`
      SELECT to_char(ah.acted_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month,
             SUM(i.actual_amount) AS total
      FROM approval_history ah
      JOIN cash_advances ca ON ca.id = ah.doc_id
      JOIN cash_advance_items i ON i.cash_advance_id = ca.id
      WHERE ah.doc_type = 'CASH_ADVANCE' AND ah.step = 'REPORT_APPROVE' AND ah.action = 'DONE'
        AND ca.advance_type = 'PART_PURCHASE'
        AND ah.acted_at >= ${from} AND ah.acted_at < ${to}
      GROUP BY 1`);

    const trend: MonthPoint[] = months.map((m) => ({
      month: m, receivedValue: 0, cashPurchase: 0, repairUsage: 0, adjustment: 0,
    }));
    const at = (m: string) => trend.find((t) => t.month === m);
    for (const r of mv) {
      const p = at(r.month);
      if (!p) continue;
      if (r.type === 'IN' && r.source === 'PURCHASE_RECEIPT') p.receivedValue += Number(r.total);
      if (r.type === 'OUT' && r.source === 'REPAIR_ORDER') p.repairUsage += Number(r.total);
      if (r.type === 'ADJUST') p.adjustment += Number(r.signed);
    }
    for (const r of cash) {
      const p = at(r.month);
      if (p) p.cashPurchase += Number(r.total);
    }

    const balances = await this.prisma.stockBalance.findMany({ select: { onHand: true, avgCost: true } });
    const inventoryValue = balances.reduce(
      (s, b) => s + Number(b.onHand.times(b.avgCost)), 0);
    const low = await this.stock.lowStock({} as never);

    return {
      month,
      current: trend[trend.length - 1],
      trend,
      inventoryValue: Math.round(inventoryValue * 100) / 100,
      lowStockCount: low.count,
      note: 'Nilai barang diterima, kas pembelian, dan pemakaian part tidak dijumlahkan (menghindari hitung ganda).',
    };
  }

  async lowStock() {
    return this.stock.lowStock({} as never);
  }

  async transactions(q: TransactionsQuery, forExport = false) {
    const end = dayStartWib(q.to);
    end.setUTCDate(end.getUTCDate() + 1);
    const where: Prisma.StockMovementWhereInput = {
      createdAt: { gte: dayStartWib(q.from), lt: end },
      ...(q.type ? { type: q.type } : {}),
      ...(q.source ? { sourceType: q.source } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.stockMovement.count({ where }),
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: forExport ? EXPORT_MAX_ROWS : q.limit,
        skip: forExport ? 0 : q.offset,
        include: {
          part: { select: { code: true, name: true, unit: true } },
          actor: { select: { fullName: true } },
        },
      }),
    ]);

    const docs = await this.documentNumbers(rows.map((r) => [r.sourceType, r.sourceId] as const));
    const items: TransactionRow[] = rows.map((r) => ({
      id: r.id,
      at: fmtWib(r.createdAt),
      type: r.type,
      source: r.sourceType,
      documentNo: (r.sourceId && docs.get(r.sourceId)) || '',
      partCode: r.part.code,
      partName: r.part.name,
      unit: r.part.unit,
      quantity: Number(r.quantityDelta),
      unitCost: Number(r.unitCost),
      total: Number(r.type === 'OUT' || Number(r.quantityDelta) < 0 ? r.totalCost.negated() : r.totalCost),
      actor: r.actor.fullName,
      note: r.note ?? '',
    }));
    return { total, truncated: forExport && total > EXPORT_MAX_ROWS, limit: q.limit, offset: q.offset, items };
  }

  /** Total per jenis dan sumber untuk SELURUH periode/filter (bukan hanya baris yang diekspor). */
  async periodTotals(q: TransactionsQuery) {
    const from = dayStartWib(q.from);
    const end = dayStartWib(q.to);
    end.setUTCDate(end.getUTCDate() + 1);
    const typeCond = q.type ? Prisma.sql`AND type::text = ${q.type}` : Prisma.empty;
    const srcCond = q.source ? Prisma.sql`AND source_type::text = ${q.source}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<
      Array<{ type: string; source: string; n: number; total: unknown; signed: unknown }>
    >(Prisma.sql`
      SELECT type::text AS type, source_type::text AS source, COUNT(*)::int AS n,
             SUM(total_cost) AS total, SUM(quantity_delta * unit_cost) AS signed
      FROM stock_movements
      WHERE created_at >= ${from} AND created_at < ${end} ${typeCond} ${srcCond}
      GROUP BY 1, 2 ORDER BY 1, 2`);
    return rows.map((r) => ({
      type: r.type,
      source: r.source,
      count: r.n,
      // ADJUST bertanda (+/-); IN dan OUT ditampilkan sebagai nilai positif.
      value: Number(r.type === 'ADJUST' ? r.signed : r.total),
    }));
  }

  /**
   * Nomor dokumen dari sourceId. ASUMSI: REPAIR_ORDER -> id RepairOrder;
   * PURCHASE_RECEIPT -> id PurchaseReceipt atau CashAdvance. Bila tidak cocok, kolom kosong.
   */
  private async documentNumbers(pairs: ReadonlyArray<readonly [string, string | null]>) {
    const map = new Map<string, string>();
    const ids = (t: string) => [...new Set(pairs.filter(([s, id]) => s === t && id).map(([, id]) => id as string))];
    const ro = ids('REPAIR_ORDER');
    if (ro.length)
      (await this.prisma.repairOrder.findMany({ where: { id: { in: ro } }, select: { id: true, number: true } }))
        .forEach((x) => map.set(x.id, x.number));
    const pr = ids('PURCHASE_RECEIPT');
    if (pr.length) {
      (await this.prisma.cashAdvance.findMany({ where: { id: { in: pr } }, select: { id: true, number: true } }))
        .forEach((x) => map.set(x.id, x.number));
      (await this.prisma.purchaseReceipt.findMany({
        where: { id: { in: pr } },
        select: { id: true, cashAdvance: { select: { number: true } } },
      })).forEach((x) => map.set(x.id, x.cashAdvance.number));
    }
    return map;
  }
}