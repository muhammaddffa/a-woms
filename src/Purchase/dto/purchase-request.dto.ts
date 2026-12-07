import { z } from 'zod';
import { decimalString } from '../../common/utils/garage-schemas.js';

const uuid = z.string().uuid();
const qty = decimalString().refine((v) => Number(v) > 0 && Number(v) <= 999_999, 'Qty harus lebih dari 0 dan maksimal 999999');

export const PR_SOURCES = ['WAITING_PART', 'LOW_STOCK', 'MANUAL'] as const;
export const PR_STATUSES = ['DRAFT', 'SUBMITTED', 'PRICED', 'CANCELLED'] as const;

// Staf garasi hanya mengisi kebutuhan (part dan qty). Harga tidak dikirim di sini; diisi keuangan lewat pricing.
// Aturan sumber: WAITING_PART wajib menunjuk laporan (damageReportId); LOW_STOCK dan MANUAL tidak boleh.
const itemSchema = z
  .object({
    partId: uuid,
    quantity: qty,
    source: z.enum(PR_SOURCES).default('MANUAL'),
    damageReportId: uuid.optional(),
    note: z.string().trim().min(3).max(300).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.source === 'WAITING_PART' && !v.damageReportId) {
      ctx.addIssue({ code: 'custom', path: ['damageReportId'], message: 'Laporan wajib untuk sumber WAITING_PART' });
    }
    if (v.source !== 'WAITING_PART' && v.damageReportId) {
      ctx.addIssue({ code: 'custom', path: ['damageReportId'], message: 'Laporan hanya untuk sumber WAITING_PART' });
    }
  });

const note = z.string().trim().min(3).max(500);

export const createPurchaseRequestSchema = z
  .object({ note: note.optional(), items: z.array(itemSchema).min(1).max(100) })
  .strict();
export type CreatePurchaseRequestDto = z.infer<typeof createPurchaseRequestSchema>;
export type PurchaseRequestItemDto = z.infer<typeof itemSchema>;

export const updatePurchaseRequestSchema = z
  .object({ note: note.optional(), items: z.array(itemSchema).min(1).max(100).optional() })
  .strict()
  .refine((v) => v.note !== undefined || v.items !== undefined, 'Tidak ada perubahan');
export type UpdatePurchaseRequestDto = z.infer<typeof updatePurchaseRequestSchema>;

// Keuangan mengisi estimasi harga satuan untuk SEMUA baris sekaligus.
export const pricingSchema = z
  .object({
    items: z
      .array(z.object({ itemId: uuid, estimatedUnitCost: decimalString() }).strict())
      .min(1)
      .max(100),
  })
  .strict();
export type PricingDto = z.infer<typeof pricingSchema>;

export const cancelPurchaseRequestSchema = z
  .object({ reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(500) })
  .strict();
export type CancelPurchaseRequestDto = z.infer<typeof cancelPurchaseRequestSchema>;

export const listPurchaseRequestQuerySchema = z.object({
  status: z.enum(PR_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListPurchaseRequestQuery = z.infer<typeof listPurchaseRequestQuerySchema>;