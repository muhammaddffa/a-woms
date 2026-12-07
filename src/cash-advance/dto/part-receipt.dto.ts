import { z } from 'zod';
import { uuidSchema } from '../../common/dto/uuid.dto.js';

// Qty diterima: 0 sampai 999999, maksimal 4 desimal (sesuai Decimal(18,4)). Nol berarti barang tidak diterima.
const receivedQty = z.coerce
  .number()
  .min(0, 'Qty tidak boleh negatif')
  .max(999_999, 'Qty maksimal 999999')
  .refine(
    (v) => Math.abs(v * 10_000 - Math.round(v * 10_000)) < 1e-6,
    'Maksimal 4 desimal',
  );

// Konfirmasi penerimaan fisik barang atas satu cashbon pembelian part. Seluruh baris cashbon wajib diisi.
export const confirmReceiptSchema = z
  .object({
    note: z.string().trim().max(500).optional(),
    items: z
      .array(
        z
          .object({
            cashAdvanceItemId: uuidSchema,
            receivedQuantity: receivedQty,
          })
          .strict(),
      )
      .min(1, 'Minimal satu baris')
      .max(100, 'Maksimal 100 baris')
      .refine(
        (l) => new Set(l.map((i) => i.cashAdvanceItemId)).size === l.length,
        'Baris tidak boleh dobel',
      ),
  })
  .strict();
export type ConfirmReceiptDto = z.infer<typeof confirmReceiptSchema>;
