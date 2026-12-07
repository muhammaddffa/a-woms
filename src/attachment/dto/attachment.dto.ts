import { z } from 'zod';
import { uuidSchema } from '../../common/dto/uuid.dto.js';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

// Daftar (GET /attachments) hanya untuk dokumen cashbon, yang dijaga permission cash_advance:view.
// Lampiran laporan kerusakan sengaja TIDAK ada di sini: dibaca lewat
// GET /damage-reports/:id/attachments agar pemeriksaan kepemilikan per laporan berlaku.
const listOwnerTypeSchema = z.enum(['CASH_ADVANCE', 'CASH_ADVANCE_ITEM', 'CASH_ADVANCE_EXTRA_COST', 'ADVANCE_RETURN']);
const uploadOwnerTypeSchema = z.enum([
  'CASH_ADVANCE',
  'CASH_ADVANCE_ITEM',
  'CASH_ADVANCE_EXTRA_COST',
  'ADVANCE_RETURN',
  'DAMAGE_REPORT',
  'DAMAGE_INSPECTION'
]);

export const uploadAttachmentSchema = z.object({
  ownerType: uploadOwnerTypeSchema,
  ownerId: uuidSchema,
  kind: z.enum(['RECEIPT', 'PHOTO', 'PDF', 'TRANSFER_PROOF']),
});

export const listAttachmentsQuerySchema = z.object({
  ownerType: listOwnerTypeSchema,
  ownerId: uuidSchema,
});

export type UploadAttachmentDto = z.infer<typeof uploadAttachmentSchema>;
export type ListAttachmentsQuery = z.infer<typeof listAttachmentsQuerySchema>;

// Bentuk file hasil multer (memory storage), tanpa bergantung pada @types/multer.
export interface UploadedBlob {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;

}