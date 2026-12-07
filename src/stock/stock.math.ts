import { Prisma } from '../generated/prisma/client.js';

/** Fungsi murni (tanpa database) untuk perhitungan stok. Mudah diuji. */
const D = Prisma.Decimal;
export type Dec = Prisma.Decimal;
export type DecValue = string | number | Dec;

export const ZERO: Dec = new D(0);
export const round4 = (v: DecValue): Dec =>
  new D(v).toDecimalPlaces(4, D.ROUND_HALF_UP);
export const round2 = (v: DecValue): Dec =>
  new D(v).toDecimalPlaces(2, D.ROUND_HALF_UP);

export interface StockState {
  onHand: Dec;
  reserved: Dec;
  avgCost: Dec;
}

/** Penerimaan: rata-rata bergerak (moving average). */
export function applyReceipt(s: StockState, qty: Dec, unitCost: Dec) {
  const newOnHand = s.onHand.plus(qty);
  const avg = s.onHand
    .times(s.avgCost)
    .plus(qty.times(unitCost))
    .div(newOnHand);
  return { onHand: round4(newOnHand), avgCost: round4(avg) };
}

/**
 * Pengeluaran. `releaseReserved` = bagian qty yang memakai reservasi (dipakai Step 7d).
 * Stok yang boleh dikeluarkan = onHand - (reserved - releaseReserved).
 */
export function applyIssue(
  s: StockState,
  qty: Dec,
  releaseReserved: Dec = ZERO,
) {
  const reservedAfter = s.reserved.minus(releaseReserved);
  if (reservedAfter.isNegative()) {
    throw new RangeError('Pelepasan reservasi melebihi reservasi yang ada');
  }
  const available = s.onHand.minus(reservedAfter);
  if (qty.greaterThan(available)) {
    throw new RangeError(
      `Stok tidak cukup: tersedia ${available.toFixed(4)}, diminta ${qty.toFixed(4)}`,
    );
  }
  return {
    onHand: round4(s.onHand.minus(qty)),
    reserved: round4(reservedAfter),
    unitCost: s.avgCost, // snapshot harga keluar = rata-rata saat itu
  };
}

/** Penyesuaian bertanda; stok fisik tidak boleh di bawah reservasi. */
export function applyAdjust(s: StockState, delta: Dec) {
  const newOnHand = s.onHand.plus(delta);
  if (newOnHand.isNegative())
    throw new RangeError('Penyesuaian membuat stok negatif');
  if (newOnHand.lessThan(s.reserved)) {
    throw new RangeError(
      'Penyesuaian membuat stok fisik lebih kecil dari reservasi',
    );
  }
  return { onHand: round4(newOnHand) };
}

/** Reservasi: hanya dari stok tersedia (onHand - reserved). */
export function applyReserve(s: StockState, qty: Dec) {
  const available = s.onHand.minus(s.reserved);
  if (qty.greaterThan(available)) {
    throw new RangeError(
      `Stok tidak cukup untuk reservasi: tersedia ${available.toFixed(4)}, diminta ${qty.toFixed(4)}`,
    );
  }
  return { reserved: round4(s.reserved.plus(qty)) };
}

/** Pelepasan reservasi (tanpa mengeluarkan stok fisik). */
export function applyRelease(s: StockState, qty: Dec) {
  const after = s.reserved.minus(qty);
  if (after.isNegative())
    throw new RangeError('Pelepasan melebihi reservasi yang ada');
  return { reserved: round4(after) };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Batas bulan menurut WIB (UTC+7). Laporan bulanan mengikuti hari kerja perusahaan. */
export function monthRangeWib(
  year: number,
  month: number,
): { start: Date; end: Date } {
  const ny = month === 12 ? year + 1 : year;
  const nm = month === 12 ? 1 : month + 1;
  return {
    start: new Date(`${year}-${pad2(month)}-01T00:00:00+07:00`),
    end: new Date(`${ny}-${pad2(nm)}-01T00:00:00+07:00`),
  };
}

/** Awal hari (WIB) dari string YYYY-MM-DD. */
export function dayStartWib(date: string): Date {
  return new Date(`${date}T00:00:00+07:00`);
}
