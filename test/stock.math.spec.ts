import { Prisma } from '../src/generated/prisma/client.js';
import { applyAdjust, applyIssue, applyReceipt, dayStartWib, monthRangeWib, ZERO } from '../src/stock/stock.math.js';

const d = (v: string | number) => new Prisma.Decimal(v);
const st = (onHand: string, reserved: string, avgCost: string) => ({
  onHand: d(onHand), reserved: d(reserved), avgCost: d(avgCost),
});

describe('stock.math', () => {
  describe('applyReceipt (rata-rata bergerak)', () => {
    it('menghitung rata-rata tertimbang', () => {
      const r = applyReceipt(st('10', '0', '100000'), d(5), d(130000));
      expect(r.onHand.toString()).toBe('15');
      expect(r.avgCost.toString()).toBe('110000');
    });
    it('stok kosong: rata-rata = harga masuk', () => {
      const r = applyReceipt(st('0', '0', '0'), d(4), d('250000.5'));
      expect(r.avgCost.toString()).toBe('250000.5');
    });
    it('membulatkan 4 desimal (half up)', () => {
      const r = applyReceipt(st('3', '0', '100'), d(1), d(101)); // 401/4 = 100.25
      expect(r.avgCost.toString()).toBe('100.25');
      const r2 = applyReceipt(st('2', '0', '100'), d(1), d(101)); // 301/3 = 100.3333...
      expect(r2.avgCost.toString()).toBe('100.3333');
    });
    it('stok lama berharga nol tidak merusak rata-rata', () => {
      const r = applyReceipt(st('5', '0', '0'), d(5), d(100)); // 500/10
      expect(r.avgCost.toString()).toBe('50');
    });
  });

  describe('applyIssue', () => {
    it('mengeluarkan dan memakai rata-rata sebagai harga keluar', () => {
      const r = applyIssue(st('10', '0', '110000'), d(4));
      expect(r.onHand.toString()).toBe('6');
      expect(r.unitCost.toString()).toBe('110000');
    });
    it('menolak bila melebihi stok', () => {
      expect(() => applyIssue(st('3', '0', '1'), d(4))).toThrow(/Stok tidak cukup/);
    });
    it('reservasi mengurangi stok tersedia', () => {
      expect(() => applyIssue(st('10', '8', '1'), d(3))).toThrow(/Stok tidak cukup/);
      const r = applyIssue(st('10', '8', '1'), d(2));
      expect(r.onHand.toString()).toBe('8');
    });
    it('memakai reservasi sendiri melepas reservasi', () => {
      const r = applyIssue(st('10', '8', '1'), d(8), d(8));
      expect(r.onHand.toString()).toBe('2');
      expect(r.reserved.toString()).toBe('0');
    });
    it('menolak pelepasan reservasi berlebih', () => {
      expect(() => applyIssue(st('10', '2', '1'), d(1), d(3))).toThrow(/reservasi/);
    });
  });

  describe('applyAdjust', () => {
    it('positif dan negatif', () => {
      expect(applyAdjust(st('5', '0', '1'), d(2)).onHand.toString()).toBe('7');
      expect(applyAdjust(st('5', '0', '1'), d(-5)).onHand.toString()).toBe('0');
    });
    it('menolak stok negatif dan di bawah reservasi', () => {
      expect(() => applyAdjust(st('5', '0', '1'), d(-6))).toThrow(/negatif/);
      expect(() => applyAdjust(st('5', '4', '1'), d(-2))).toThrow(/reservasi/);
    });
  });

  describe('batas bulan WIB', () => {
    it('Desember melewati tahun', () => {
      const { start, end } = monthRangeWib(2026, 12);
      expect(start.toISOString()).toBe('2026-11-30T17:00:00.000Z');
      expect(end.toISOString()).toBe('2026-12-31T17:00:00.000Z');
    });
    it('awal hari WIB', () => {
      expect(dayStartWib('2026-11-10').toISOString()).toBe('2026-11-09T17:00:00.000Z');
    });
  });

  it('ZERO adalah nol', () => expect(ZERO.isZero()).toBe(true));
});
