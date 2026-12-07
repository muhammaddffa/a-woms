import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ClosePeriodDto, SnapshotQuery } from './dto/stock.dto.js';
import { DecValue, monthRangeWib, round2 } from './stock.math.js';
import { StockService } from './stock.service.js';

interface LedgerRow {
  part_id: string;
  warehouse_id: string;
  opening_qty: DecValue;
  in_qty: DecValue;
  out_qty: DecValue;
  adjust_qty: DecValue;
  closing_qty: DecValue;
  closing_avg_cost: DecValue;
}

/**
 * Penutupan periode bulanan (batas bulan menurut WIB).
 * Identitas: closing = opening + in - out + adjust (out disimpan sebagai angka positif).
 * Dihitung ulang dari buku stok (append-only), sehingga hasilnya dapat diaudit.
 */
@Injectable()
export class StockSnapshotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
  ) {}

  async closePeriod(dto: ClosePeriodDto) {
    const { start, end } = monthRangeWib(dto.year, dto.month);
    if (end.getTime() > Date.now()) {
      throw new BadRequestException('Periode belum berakhir; tidak dapat ditutup');
    }
    const already = await this.prisma.stockPeriodSnapshot.count({
      where: { year: dto.year, month: dto.month },
    });
    if (already > 0) throw new ConflictException('Periode ini sudah ditutup');

    const rows = (await this.prisma.$queryRaw(
      Prisma.sql`
        SELECT part_id::text AS part_id, warehouse_id::text AS warehouse_id,
          COALESCE(SUM(quantity_delta) FILTER (WHERE created_at < ${start}), 0) AS opening_qty,
          COALESCE(SUM(quantity_delta) FILTER (WHERE created_at >= ${start} AND type = 'IN'), 0) AS in_qty,
          COALESCE(-SUM(quantity_delta) FILTER (WHERE created_at >= ${start} AND type = 'OUT'), 0) AS out_qty,
          COALESCE(SUM(quantity_delta) FILTER (WHERE created_at >= ${start} AND type = 'ADJUST'), 0) AS adjust_qty,
          COALESCE(SUM(quantity_delta), 0) AS closing_qty,
          (ARRAY_AGG(avg_cost_after ORDER BY created_at DESC, id DESC))[1] AS closing_avg_cost
        FROM stock_movements
        WHERE created_at < ${end}
        GROUP BY part_id, warehouse_id`,
    )) as LedgerRow[];

    const data = rows.map((r) => {
      const closing = new Prisma.Decimal(r.closing_qty);
      const avg = new Prisma.Decimal(r.closing_avg_cost);
      return {
        partId: r.part_id,
        warehouseId: r.warehouse_id,
        year: dto.year,
        month: dto.month,
        openingQty: r.opening_qty,
        inQty: r.in_qty,
        outQty: r.out_qty,
        adjustQty: r.adjust_qty,
        closingQty: closing,
        closingAvgCost: avg,
        closingValue: round2(closing.times(avg)),
      };
    });

    if (data.length > 0) {
      // Unique (part, warehouse, year, month) menjaga dari penutupan ganda yang bersamaan.
      await this.prisma.stockPeriodSnapshot.createMany({ data });
    }
    return { year: dto.year, month: dto.month, rows: data.length };
  }

  async list(q: SnapshotQuery) {
    const where: Record<string, unknown> = { year: q.year, month: q.month };
    if (q.warehouseId) where.warehouseId = q.warehouseId;
    const items = await this.prisma.stockPeriodSnapshot.findMany({
      where,
      orderBy: { part: { code: 'asc' } },
      include: {
        part: { select: { code: true, name: true, unit: true } },
        warehouse: { select: { code: true, name: true } },
      },
    });
    return { year: q.year, month: q.month, count: items.length, items };
  }
}
