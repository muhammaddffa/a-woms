import { z } from 'zod';

/** Kode master: huruf besar, angka, strip, garis bawah. */
export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{1,29}$/, 'Kode 2-30 karakter: huruf besar, angka, "-" atau "_"');

export const nameSchema = (max = 150) => z.string().trim().min(1, 'Wajib diisi').max(max);

/** Angka desimal sebagai string/number, maksimal 4 desimal. Dikonversi ke Decimal di service. */
export const decimalString = (opts: { signed?: boolean } = {}) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(
      z
        .string()
        .regex(
          opts.signed ? /^-?\d{1,14}(\.\d{1,4})?$/ : /^\d{1,14}(\.\d{1,4})?$/,
          'Angka tidak valid (maksimal 4 desimal)',
        ),
    );

export const boolQuery = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true');
