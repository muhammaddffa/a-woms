import { z } from 'zod';
import { uuidSchema } from '../../common/dto/uuid.dto.js';

export const containerPositionReportQuerySchema = z.object({
  customerId: uuidSchema,
  workOrderId: uuidSchema.optional(),
  // Secara bawaan kontainer berposisi "selesai" tidak ikut. Bila workOrderId diisi, semua ikut.
  includeDone: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  format: z.enum(['json', 'xlsx']).default('json'),
});
export type ContainerPositionReportQuery = z.infer<typeof containerPositionReportQuerySchema>;
