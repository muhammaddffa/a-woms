import { z } from 'zod';

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD');

export const summaryQuerySchema = z
  .object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan YYYY-MM')
      .optional(),
  })
  .strict();
export type SummaryQuery = z.infer<typeof summaryQuerySchema>;

export const transactionsQuerySchema = z
  .object({
    from: ymd,
    to: ymd,
    type: z.enum(['IN', 'OUT', 'ADJUST']).optional(),
    source: z
      .enum([
        'OPENING_BALANCE',
        'PURCHASE_RECEIPT',
        'REPAIR_ORDER',
        'STOCK_OPNAME',
        'MANUAL_ADJUSTMENT',
      ])
      .optional(),
    format: z.enum(['json', 'xlsx']).default('json'),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
  .refine((v) => v.from <= v.to, {
    message: 'from tidak boleh setelah to',
    path: ['from'],
  });
export type TransactionsQuery = z.infer<typeof transactionsQuerySchema>;
