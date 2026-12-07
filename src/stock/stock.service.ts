import {
BadRequestException,
ConflictException,
Injectable,
NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import {
StockMovementType,
StockSourceType,
} from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
AdjustmentDto,
BalanceQuery,
LowStockQuery,
MovementQuery,
OpeningBalanceDto,
} from './dto/stock.dto.js';
import {
Dec,
DecValue,
ZERO,
applyAdjust,
applyIssue,
applyRelease,
applyReceipt,
applyReserve,
dayStartWib,
round2,
round4,
} from './stock.math.js';

type Tx = Prisma.TransactionClient;

interface MovementBase {
partId: string;
warehouseId: string;
actorId: string;
sourceType: StockSourceType;
sourceId?: string | null;
note?: string | null;
}

const toDec = (v: DecValue): Dec => new Prisma.Decimal(v);

/**
 * StockService adalah SATU-SATUNYA pintu perubahan stok.
 *
 * - receive / issue / adjust / reserve / release WAJIB dipanggil di dalam transaksi
 *   (parameter `tx`), agar dokumen pemanggil (penerimaan, perintah perbaikan, opname)
 *   dan stok berubah atomik.
 * - Baris saldo dikunci (SELECT ... FOR UPDATE) sehingga dua proses tidak dapat
 *   memakai stok yang sama secara bersamaan.
 * - Tidak ada endpoint yang memanggil receive/issue langsung: keduanya hanya dipakai
 *   modul lanjutan (penerimaan pembelian, perintah perbaikan, opname).
 */
@Injectable()
export class StockService {
constructor(private readonly prisma: PrismaService) {}

// ------------------------------------------------------------------
// Operasi inti (dipakai modul lain di dalam transaksi)
// ------------------------------------------------------------------

/** Penerimaan: stok bertambah, rata-rata bergerak dihitung ulang. */
async receive(
  tx: Tx,
  p: MovementBase & { quantity: DecValue; unitCost: DecValue },
) {
  const qty = toDec(p.quantity);
  const unitCost = round4(p.unitCost);
  if (qty.lessThanOrEqualTo(0))
    throw new BadRequestException('Qty penerimaan harus lebih dari 0');
  if (unitCost.isNegative())
    throw new BadRequestException('Harga tidak boleh negatif');

  await this.assertRefs(tx, p.partId, p.warehouseId, true);
  const bal = await this.lockBalance(tx, p.partId, p.warehouseId);
  const next = applyReceipt(bal, qty, unitCost);

  await this.persist(tx, bal.id, {
    onHand: next.onHand,
    avgCost: next.avgCost,
  });
  return this.record(tx, p, {
    type: StockMovementType.IN,
    delta: qty,
    unitCost,
    onHandAfter: next.onHand,
    avgCostAfter: next.avgCost,
  });
}

/** Pengeluaran: harga keluar = rata-rata saat itu (snapshot). Ditolak bila stok tidak cukup. */
async issue(
  tx: Tx,
  p: MovementBase & { quantity: DecValue; releaseReserved?: DecValue },
) {
  const qty = toDec(p.quantity);
  if (qty.lessThanOrEqualTo(0))
    throw new BadRequestException('Qty pengeluaran harus lebih dari 0');

  await this.assertRefs(tx, p.partId, p.warehouseId, false);
  const bal = await this.lockBalance(tx, p.partId, p.warehouseId);
  let next: ReturnType<typeof applyIssue>;
  try {
    next = applyIssue(
      bal,
      qty,
      p.releaseReserved ? toDec(p.releaseReserved) : ZERO,
    );
  } catch (e) {
    throw new ConflictException((e as Error).message);
  }

  await this.persist(tx, bal.id, {
    onHand: next.onHand,
    reserved: next.reserved,
  });
  return this.record(tx, p, {
    type: StockMovementType.OUT,
    delta: qty.negated(),
    unitCost: next.unitCost,
    onHandAfter: next.onHand,
    avgCostAfter: bal.avgCost,
  });
}

/** Penyesuaian bertanda (+/-), dipakai opname dan koreksi manual. Rata-rata tidak berubah. */
async adjust(tx: Tx, p: MovementBase & { quantityDelta: DecValue }) {
  const delta = toDec(p.quantityDelta);
  if (delta.isZero())
    throw new BadRequestException('Penyesuaian tidak boleh nol');

  await this.assertRefs(tx, p.partId, p.warehouseId, false);
  const bal = await this.lockBalance(tx, p.partId, p.warehouseId);
  let next: ReturnType<typeof applyAdjust>;
  try {
    next = applyAdjust(bal, delta);
  } catch (e) {
    throw new ConflictException((e as Error).message);
  }

  await this.persist(tx, bal.id, { onHand: next.onHand });
  return this.record(tx, p, {
    type: StockMovementType.ADJUST,
    delta,
    unitCost: bal.avgCost,
    onHandAfter: next.onHand,
    avgCostAfter: bal.avgCost,
  });
}

/** Stok tersedia (onHand - reserved); baris saldo dikunci untuk transaksi ini. */
async availableLocked(
  tx: Tx,
  partId: string,
  warehouseId: string,
): Promise<Dec> {
  await this.assertRefs(tx, partId, warehouseId, false);
  const bal = await this.lockBalance(tx, partId, warehouseId);
  return round4(bal.onHand.minus(bal.reserved));
}

/**
 * Reservasi: reserved bertambah. Stok fisik tidak berubah, jadi TIDAK mencatat movement;
 * jejaknya ada pada tabel stock_reservations milik dokumen pemanggil.
 */
async reserve(
  tx: Tx,
  p: { partId: string; warehouseId: string; quantity: DecValue },
) {
  const qty = toDec(p.quantity);
  if (qty.lessThanOrEqualTo(0))
    throw new BadRequestException('Qty reservasi harus lebih dari 0');

  await this.assertRefs(tx, p.partId, p.warehouseId, false);
  const bal = await this.lockBalance(tx, p.partId, p.warehouseId);
  let next: ReturnType<typeof applyReserve>;
  try {
    next = applyReserve(bal, qty);
  } catch (e) {
    throw new ConflictException((e as Error).message);
  }
  await this.persist(tx, bal.id, { reserved: next.reserved });
}

/** Pelepasan reservasi (dipakai pembatalan Perintah Perbaikan di langkah lanjutan). */
async release(
  tx: Tx,
  p: { partId: string; warehouseId: string; quantity: DecValue },
) {
  const qty = toDec(p.quantity);
  if (qty.lessThanOrEqualTo(0))
    throw new BadRequestException('Qty pelepasan harus lebih dari 0');

  await this.assertRefs(tx, p.partId, p.warehouseId, false);
  const bal = await this.lockBalance(tx, p.partId, p.warehouseId);
  let next: ReturnType<typeof applyRelease>;
  try {
    next = applyRelease(bal, qty);
  } catch (e) {
    throw new ConflictException((e as Error).message);
  }
  await this.persist(tx, bal.id, { reserved: next.reserved });
}

// ------------------------------------------------------------------
// Operasi via API
// ------------------------------------------------------------------

/** Saldo awal: hanya untuk part yang belum punya riwayat apa pun di gudang tersebut. */
async openingBalance(actorId: string, dto: OpeningBalanceDto) {
  const warehouseId = await this.resolveWarehouse(dto.warehouseId);
  const ids = dto.items.map((i) => i.partId);
  if (new Set(ids).size !== ids.length)
    throw new BadRequestException('Part duplikat dalam satu permintaan');

  return this.prisma.$transaction(
    async (tx: Tx) => {
      for (const item of dto.items) {
        const used = await tx.stockMovement.count({
          where: { partId: item.partId, warehouseId },
        });
        if (used > 0) {
          throw new ConflictException(
            `Part ${item.partId} sudah memiliki riwayat stok; gunakan penyesuaian/opname`,
          );
        }
        const qty = toDec(item.quantity);
        if (qty.lessThanOrEqualTo(0))
          throw new BadRequestException('Qty saldo awal harus lebih dari 0');
        await this.receive(tx, {
          partId: item.partId,
          warehouseId,
          quantity: qty,
          unitCost: item.unitCost,
          actorId,
          sourceType: StockSourceType.OPENING_BALANCE,
          note: 'Saldo awal',
        });
      }
      return { warehouseId, posted: dto.items.length };
    },
    { timeout: 30_000 },
  );
}

/** Penyesuaian manual (alasan wajib, tercatat di buku stok dengan pelaku). */
async manualAdjustment(actorId: string, dto: AdjustmentDto) {
  const warehouseId = await this.resolveWarehouse(dto.warehouseId);
  return this.prisma.$transaction((tx: Tx) =>
    this.adjust(tx, {
      partId: dto.partId,
      warehouseId,
      quantityDelta: dto.quantityDelta,
      actorId,
      sourceType: StockSourceType.MANUAL_ADJUSTMENT,
      note: dto.note,
    }),
  );
}

// ------------------------------------------------------------------
// Pembacaan
// ------------------------------------------------------------------

async balances(q: BalanceQuery) {
  const where: Record<string, unknown> = {};
  if (q.warehouseId) where.warehouseId = q.warehouseId;
  if (q.partId) where.partId = q.partId;
  if (q.q) {
    where.part = {
      OR: [
        { code: { contains: q.q, mode: 'insensitive' } },
        { name: { contains: q.q, mode: 'insensitive' } },
      ],
    };
  }
  const [total, rows] = await this.prisma.$transaction([
    this.prisma.stockBalance.count({ where }),
    this.prisma.stockBalance.findMany({
      where,
      orderBy: { part: { code: 'asc' } },
      take: q.limit,
      skip: q.offset,
      include: {
        part: {
          select: {
            id: true,
            code: true,
            name: true,
            unit: true,
            minStock: true,
          },
        },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    }),
  ]);
  const items = rows.map((r: any) => ({
    ...r,
    available: round4(r.onHand.minus(r.reserved)),
    stockValue: round2(r.onHand.times(r.avgCost)),
  }));
  return { total, limit: q.limit, offset: q.offset, items };
}

/** Part aktif dengan stok tersedia di bawah minimum (dasar rencana pembelian, Step 7f/7h). */
async lowStock(q: LowStockQuery) {
  const warehouseId = await this.resolveWarehouse(q.warehouseId);
  const parts = await this.prisma.part.findMany({
    where: { isActive: true, minStock: { gt: 0 } },
    orderBy: { code: 'asc' },
    select: {
      id: true,
      code: true,
      name: true,
      unit: true,
      minStock: true,
      balances: {
        where: { warehouseId },
        select: { onHand: true, reserved: true, avgCost: true },
      },
    },
  });
  const items = parts
    .map((p: any) => {
      const b = p.balances[0];
      const onHand: Dec = b ? b.onHand : ZERO;
      const reserved: Dec = b ? b.reserved : ZERO;
      const available = onHand.minus(reserved);
      return {
        partId: p.id,
        code: p.code,
        name: p.name,
        unit: p.unit,
        minStock: p.minStock,
        onHand,
        reserved,
        available,
        shortage: round4(p.minStock.minus(available)),
        avgCost: b ? b.avgCost : ZERO,
      };
    })
    .filter((x: any) => x.available.lessThan(x.minStock));
  return { warehouseId, count: items.length, items };
}

async movements(q: MovementQuery) {
  const where: Record<string, unknown> = {};
  if (q.warehouseId) where.warehouseId = q.warehouseId;
  if (q.partId) where.partId = q.partId;
  if (q.type) where.type = q.type;
  if (q.from || q.to) {
    const range: Record<string, Date> = {};
    if (q.from) range.gte = dayStartWib(q.from);
    if (q.to) {
      const end = dayStartWib(q.to);
      end.setUTCDate(end.getUTCDate() + 1); // inklusif sampai akhir hari WIB
      range.lt = end;
    }
    where.createdAt = range;
  }
  const [total, items] = await this.prisma.$transaction([
    this.prisma.stockMovement.count({ where }),
    this.prisma.stockMovement.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit,
      skip: q.offset,
      include: {
        part: { select: { code: true, name: true, unit: true } },
        warehouse: { select: { code: true, name: true } },
        actor: { select: { id: true, username: true, fullName: true } },
      },
    }),
  ]);
  return { total, limit: q.limit, offset: q.offset, items };
}

/** Gudang yang dipakai: yang diminta, atau satu-satunya gudang aktif. */
async resolveWarehouse(warehouseId?: string): Promise<string> {
  if (warehouseId) {
    const wh = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
    });
    if (!wh || !wh.isActive)
      throw new BadRequestException(
        'Gudang tidak ditemukan atau tidak aktif',
      );
    return wh.id;
  }
  const active = await this.prisma.warehouse.findMany({
    where: { isActive: true },
    select: { id: true },
    take: 2,
  });
  if (active.length === 1) return active[0].id;
  throw new BadRequestException(
    active.length === 0
      ? 'Belum ada gudang aktif'
      : 'warehouseId wajib diisi (ada lebih dari satu gudang aktif)',
  );
}

// ------------------------------------------------------------------
// Internal
// ------------------------------------------------------------------

/**
 * Query dijalankan berurutan: `tx` memakai satu koneksi, dan Promise.all di dalam
 * transaksi interaktif memicu peringatan pg "client.query() ... already executing a query".
 */
private async assertRefs(
  tx: Tx,
  partId: string,
  warehouseId: string,
  requireActivePart: boolean,
) {
  const part = await tx.part.findUnique({
    where: { id: partId },
    select: { isActive: true },
  });
  const wh = await tx.warehouse.findUnique({
    where: { id: warehouseId },
    select: { isActive: true },
  });
  if (!part) throw new NotFoundException('Part tidak ditemukan');
  if (!wh) throw new NotFoundException('Gudang tidak ditemukan');
  if (!wh.isActive) throw new BadRequestException('Gudang tidak aktif');
  if (requireActivePart && !part.isActive)
    throw new BadRequestException('Part tidak aktif');
}

/** Pastikan baris saldo ada (aman bila bersamaan), lalu kunci untuk transaksi ini. */
private async lockBalance(tx: Tx, partId: string, warehouseId: string) {
  await tx.stockBalance.createMany({
    data: [{ partId, warehouseId }],
    skipDuplicates: true,
  });
  const rows = (await tx.$queryRaw(
    Prisma.sql`SELECT id::text AS id, on_hand, reserved, avg_cost
                FROM stock_balances
                WHERE part_id = ${partId}::uuid AND warehouse_id = ${warehouseId}::uuid
                FOR UPDATE`,
  )) as Array<{
    id: string;
    on_hand: DecValue;
    reserved: DecValue;
    avg_cost: DecValue;
  }>;
  if (rows.length !== 1)
    throw new ConflictException('Gagal mengunci saldo stok');
  const r = rows[0];
  return {
    id: r.id,
    onHand: toDec(r.on_hand),
    reserved: toDec(r.reserved),
    avgCost: toDec(r.avg_cost),
  };
}

private persist(
  tx: Tx,
  id: string,
  data: { onHand?: Dec; reserved?: Dec; avgCost?: Dec },
) {
  return tx.stockBalance.update({ where: { id }, data });
}

private record(
  tx: Tx,
  p: MovementBase,
  m: {
    type: StockMovementType;
    delta: Dec;
    unitCost: Dec;
    onHandAfter: Dec;
    avgCostAfter: Dec;
  },
) {
  return tx.stockMovement.create({
    data: {
      partId: p.partId,
      warehouseId: p.warehouseId,
      type: m.type,
      quantityDelta: m.delta,
      unitCost: m.unitCost,
      totalCost: round2(m.delta.abs().times(m.unitCost)),
      onHandAfter: m.onHandAfter,
      avgCostAfter: m.avgCostAfter,
      sourceType: p.sourceType,
      sourceId: p.sourceId ?? null,
      note: p.note ?? null,
      actorId: p.actorId,
    },
  });
}
}
