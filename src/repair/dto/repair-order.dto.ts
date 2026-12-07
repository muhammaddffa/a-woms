import { z } from 'zod';

const uuid = z.string().uuid();
const maxDecimals = (digits: number) => (v: number) =>
  Math.abs(v * 10 ** digits - Math.round(v * 10 ** digits)) < 1e-6;

// Pemakaian part: selalu terhadap SATU reservasi milik Perintah Perbaikan itu (tidak ada part di luar reservasi).
// Harga tidak dikirim klien: diambil sistem dari rata-rata bergerak saat pengeluaran.
export const recordPartSchema = z
  .object({
    reservationId: uuid,
    quantity: z
      .number()
      .positive()
      .max(999_999)
      .refine(maxDecimals(4), 'Maksimal 4 desimal'),
    note: z.string().trim().min(3).max(300).optional(),
  })
  .strict();
export type RecordPartDto = z.infer<typeof recordPartSchema>;

export const completeSchema = z
  .object({
    note: z
      .string()
      .trim()
      .min(5, 'Catatan minimal 5 karakter')
      .max(500)
      .optional(),
  })
  .strict()
  .optional();
export type CompleteDto = z.infer<typeof completeSchema>;

export const cancelSchema = z
  .object({
    reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(500),
  })
  .strict();
export type CancelDto = z.infer<typeof cancelSchema>;
