import { randomInt } from 'node:crypto';
import type { DamageReportStatus } from '../generated/prisma/enums.js';

// Peta transisi status Laporan Kerusakan. Step 7b hanya memakai DRAFT -> SUBMITTED
// dan pembatalan oleh pelapor; transisi lain disiapkan untuk 7c sampai 7e dan dapat
// disesuaikan saat step itu dikerjakan.
export const REPORT_TRANSITIONS: Record<DamageReportStatus, readonly DamageReportStatus[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['INSPECTING', 'CANCELLED'],
  INSPECTING: ['CONFIRMED', 'REJECTED'],
  CONFIRMED: ['ASSESSED'],
  ASSESSED: ['WAITING_PART', 'APPROVED'],
  WAITING_PART: ['APPROVED'],
  APPROVED: ['IN_REPAIR', 'CANCELLED'],
  IN_REPAIR: ['DONE'],
  DONE: [],
  REJECTED: [],
  CANCELLED: [],
};

export const canTransition = (from: DamageReportStatus, to: DamageReportStatus): boolean =>
  REPORT_TRANSITIONS[from].includes(to);

// Status saat pelapor sendiri masih boleh membatalkan laporannya.
export const REPORTER_CANCELLABLE: readonly DamageReportStatus[] = ['DRAFT', 'SUBMITTED'];

// Nomor laporan: DR-YYYYMMDD-XXXX (tanggal WIB, 4 karakter acak tanpa karakter yang mudah tertukar).
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function newReportNumber(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const ymd = wib.toISOString().slice(0, 10).replace(/-/g, '');
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `DR-${ymd}-${suffix}`;
}
