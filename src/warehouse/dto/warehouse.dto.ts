import { z } from 'zod';
import { codeSchema, nameSchema } from '../../common/utils/garage-schemas.js';

export const createWarehouseSchema = z.object({
  code: codeSchema,
  name: nameSchema(100),
});
export type CreateWarehouseDto = z.infer<typeof createWarehouseSchema>;

export const updateWarehouseSchema = z
  .object({
    name: nameSchema(100).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan');
export type UpdateWarehouseDto = z.infer<typeof updateWarehouseSchema>;
