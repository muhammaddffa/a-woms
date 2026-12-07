  import { z } from 'zod';
  import { decimalString } from '../../common/utils/garage-schemas.js';

  const uuid = z.string().uuid();
  const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD');

  export const balanceQuerySchema = z.object({
    warehouseId: uuid.optional(),
    partId: uuid.optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  });
  export type BalanceQuery = z.infer<typeof balanceQuerySchema>;

  export const lowStockQuerySchema = z.object({ warehouseId: uuid.optional() });
  export type LowStockQuery = z.infer<typeof lowStockQuerySchema>;

  export const movementQuerySchema = z.object({
    warehouseId: uuid.optional(),
    partId: uuid.optional(),
    type: z.enum(['IN', 'OUT', 'ADJUST']).optional(),
    from: dateYmd.optional(), // WIB, inklusif
    to: dateYmd.optional(), // WIB, inklusif
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  });
  export type MovementQuery = z.infer<typeof movementQuerySchema>;

  export const openingBalanceSchema = z.object({
    warehouseId: uuid.optional(),
    items: z
      .array(
        z.object({
          partId: uuid,
          quantity: decimalString(),
          unitCost: decimalString(),
        }),
      )
      .min(1)
      .max(500),
  });
  export type OpeningBalanceDto = z.infer<typeof openingBalanceSchema>;

  export const adjustmentSchema = z.object({
    warehouseId: uuid.optional(),
    partId: uuid,
    quantityDelta: decimalString({ signed: true }),
    note: z.string().trim().min(5, 'Alasan penyesuaian minimal 5 karakter').max(300),
  });
  export type AdjustmentDto = z.infer<typeof adjustmentSchema>;

  export const closePeriodSchema = z.object({
    year: z.number().int().min(2020).max(2100),
    month: z.number().int().min(1).max(12),
  });
  export type ClosePeriodDto = z.infer<typeof closePeriodSchema>;

  export const snapshotQuerySchema = z.object({
    year: z.coerce.number().int().min(2020).max(2100),
    month: z.coerce.number().int().min(1).max(12),
    warehouseId: uuid.optional(),
  });
  export type SnapshotQuery = z.infer<typeof snapshotQuerySchema>;
