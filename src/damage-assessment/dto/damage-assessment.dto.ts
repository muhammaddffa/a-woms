import { z } from 'zod';

// Nama keputusan mengikuti dokumen konteks (6.1, P3).
export const ASSESSMENT_DECISIONS = [
  'PERBAIKI',
  'GANTI_PART_BARU',
  'GANTI_PART_ALTERNATIF',
  'TIDAK_PERLU_TINDAKAN',
] as const;

const uuid = z.string().uuid();
const maxDecimals = (digits: number) => (v: number) =>
  Math.abs(v * 10 ** digits - Math.round(v * 10 ** digits)) < 1e-6;

// Aturan antar-field:
//  - GANTI_PART_BARU        : partId dan quantity wajib; originalPartId tidak boleh.
//  - GANTI_PART_ALTERNATIF  : originalPartId, partId, dan quantity wajib
//                             (partId harus terdaftar sebagai alternatif originalPartId, dicek di service).
//  - PERBAIKI / TIDAK_PERLU_TINDAKAN : tanpa part dan tanpa quantity.
// Field tak dikenal ditolak (.strict()). Estimasi biaya tidak dikirim klien: dihitung sistem dari
// rata-rata bergerak saat analisis dan hanya tampil bagi pemegang part_cost:read.
export const upsertAssessmentSchema = z
  .object({
    decision: z.enum(ASSESSMENT_DECISIONS),
    reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(1000),
    originalPartId: uuid.optional(),
    partId: uuid.optional(),
    quantity: z.number().positive().max(999_999).refine(maxDecimals(4), 'Maksimal 4 desimal').optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const replaces = v.decision === 'GANTI_PART_BARU' || v.decision === 'GANTI_PART_ALTERNATIF';
    if (replaces) {
      if (!v.partId) ctx.addIssue({ code: 'custom', path: ['partId'], message: 'Part wajib untuk keputusan ganti part' });
      if (v.quantity === undefined) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Jumlah wajib untuk keputusan ganti part' });
      if (v.decision === 'GANTI_PART_ALTERNATIF' && !v.originalPartId) {
        ctx.addIssue({ code: 'custom', path: ['originalPartId'], message: 'Part asal wajib untuk part alternatif' });
      }
      if (v.decision === 'GANTI_PART_BARU' && v.originalPartId) {
        ctx.addIssue({ code: 'custom', path: ['originalPartId'], message: 'Part asal hanya untuk part alternatif' });
      }
    } else if (v.partId || v.originalPartId || v.quantity !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['decision'], message: 'Part dan jumlah hanya untuk keputusan ganti part' });
    }
  });

export type UpsertAssessmentDto = z.infer<typeof upsertAssessmentSchema>;
