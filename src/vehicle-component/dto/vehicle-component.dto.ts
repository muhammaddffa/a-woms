import { z } from 'zod';
import { codeSchema, nameSchema } from '../../common/utils/garage-schemas.js';

export const createVehicleComponentSchema = z.object({
  code: codeSchema,
  name: nameSchema(100),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});
export type CreateVehicleComponentDto = z.infer<typeof createVehicleComponentSchema>;

export const updateVehicleComponentSchema = z
  .object({
    name: nameSchema(100).optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan');
export type UpdateVehicleComponentDto = z.infer<typeof updateVehicleComponentSchema>;
