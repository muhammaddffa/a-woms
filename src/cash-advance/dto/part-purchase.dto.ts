import { z } from 'zod';
import { dateSchema, uuidSchema } from '../../common/dto/uuid.dto.js';
import { moneySchema } from '../../common/utils/decimal.util.js';

const text = (max: number) => z.string().trim().max(max);
const positiveMoney = moneySchema.refine((v) => v > 0, 'Harus lebih dari 0');

// Cashbon pembelian part dibuat dari Permintaan Pembelian berstatus PRICED. Boleh sebagian baris dan
// sebagian jumlah; total per baris tidak boleh melebihi estimasi baris itu dikurangi cashbon aktif lain.
// Field tak dikenal ditolak (.strict()): tipe, status, dan work order tidak dapat dikirim klien.
export const createPartPurchaseSchema = z
  .object({
    purchaseRequestId: uuidSchema,
    advanceDate: dateSchema,
    recipient: text(200).min(1, 'Penerima wajib diisi').optional(),
    holderId: uuidSchema.optional(),
    description: text(1000).optional(),
    items: z
      .array(
        z
          .object({
            purchaseRequestItemId: uuidSchema,
            advanceAmount: positiveMoney,
            note: text(500).optional(),
          })
          .strict(),
      )
      .min(1, 'Minimal satu baris')
      .max(100, 'Maksimal 100 baris')
      .refine(
        (list) =>
          new Set(list.map((i) => i.purchaseRequestItemId)).size ===
          list.length,
        'Baris permintaan tidak boleh dobel dalam satu cashbon',
      ),
  })
  .strict();
export type CreatePartPurchaseDto = z.infer<typeof createPartPurchaseSchema>;