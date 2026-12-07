import { z } from 'zod';
import { uuidSchema } from '../../common/dto/uuid.dto.js';

// userId null = lepas tautan driver dari akun.
export const linkDriverUserSchema = z.object({ userId: uuidSchema.nullable() }).strict();

export type LinkDriverUserDto = z.infer<typeof linkDriverUserSchema>;