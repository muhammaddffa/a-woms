import { z } from 'zod';
import { boolQuery, codeSchema, decimalString, nameSchema } from '../../common/utils/garage-schemas.js';

const unitSchema = z.string().trim().toUpperCase().min(1).max(20);

export const createPartSchema = z.object({
  code: codeSchema,
  name: nameSchema(150),
  unit: unitSchema,
  componentId: z.string().uuid().nullable().optional(),
  minStock: decimalString().default('0'),
  note: z.string().trim().max(500).nullable().optional(),
});
export type CreatePartDto = z.infer<typeof createPartSchema>;

// Kode part tidak dapat diubah setelah dibuat (dipakai di riwayat stok dan laporan).
export const updatePartSchema = z
  .object({
    name: nameSchema(150).optional(),
    unit: unitSchema.optional(),
    componentId: z.string().uuid().nullable().optional(),
    minStock: decimalString().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan');
export type UpdatePartDto = z.infer<typeof updatePartSchema>;

export const listPartQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  componentId: z.string().uuid().optional(),
  isActive: boolQuery.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListPartQuery = z.infer<typeof listPartQuerySchema>;

export const addAlternativeSchema = z.object({
  alternativePartId: z.string().uuid(),
  note: z.string().trim().max(300).nullable().optional(),
});
export type AddAlternativeDto = z.infer<typeof addAlternativeSchema>;
