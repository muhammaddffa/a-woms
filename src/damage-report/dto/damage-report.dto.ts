import { z } from 'zod';
import { uuidSchema } from '../../common/dto/uuid.dto.js';

export const DAMAGE_URGENCIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const DAMAGE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'INSPECTING',
  'CONFIRMED',
  'ASSESSED',
  'WAITING_PART',
  'APPROVED',
  'IN_REPAIR',
  'DONE',
  'REJECTED',
  'CANCELLED',
] as const;
// Hasil pemeriksaan lapangan: TERKONFIRMASI (CONFIRMED) atau TIDAK_TERBUKTI (NOT_PROVEN).
export const INSPECTION_RESULTS = ['CONFIRMED', 'NOT_PROVEN'] as const;

// Teks opsional: dipangkas, string kosong menjadi null.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const itemSchema = z
  .object({
    componentId: uuidSchema,
    description: z.string().trim().min(5, 'Deskripsi kerusakan minimal 5 karakter').max(1000),
  })
  .strict();

const odometerSchema = z.number().int().min(0).max(9_999_999).nullable().optional();

// .strict(): field tak dikenal (mis. status, reportedById) ditolak, bukan diabaikan.
export const createDamageReportSchema = z
  .object({
    vehicleId: uuidSchema,
    urgency: z.enum(DAMAGE_URGENCIES).default('MEDIUM'),
    odometerKm: odometerSchema,
    location: optionalText(255),
    description: optionalText(2000),
    items: z.array(itemSchema).min(1, 'Minimal satu komponen rusak').max(20),
  })
  .strict();

// Tanpa default agar field yang tidak dikirim tidak ikut berubah.
export const updateDamageReportSchema = z
  .object({
    vehicleId: uuidSchema.optional(),
    urgency: z.enum(DAMAGE_URGENCIES).optional(),
    odometerKm: odometerSchema,
    location: optionalText(255),
    description: optionalText(2000),
    items: z.array(itemSchema).min(1, 'Minimal satu komponen rusak').max(20).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Tidak ada perubahan yang dikirim' });

export const cancelDamageReportSchema = z
  .object({ reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(500) })
  .strict();

// Temuan wajib untuk kedua hasil. Pada NOT_PROVEN, temuan inilah alasan penutupan laporan.
export const concludeInspectionSchema = z
  .object({
    result: z.enum(INSPECTION_RESULTS),
    findings: z.string().trim().min(10, 'Temuan minimal 10 karakter').max(2000),
  })
  .strict();

export const listDamageReportsQuerySchema = z.object({
  status: z.enum(DAMAGE_STATUSES).optional(),
  vehicleId: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateDamageReportDto = z.infer<typeof createDamageReportSchema>;
export type UpdateDamageReportDto = z.infer<typeof updateDamageReportSchema>;
export type CancelDamageReportDto = z.infer<typeof cancelDamageReportSchema>;
export type ConcludeInspectionDto = z.infer<typeof concludeInspectionSchema>;
export type ListDamageReportsQuery = z.infer<typeof listDamageReportsQuerySchema>;