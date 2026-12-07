/**
 * ADAPTOR INTEGRASI MODUL GARASI
 *
 * Semua titik temu antara modul garasi dan kode repo yang sudah ada dikumpulkan di sini.
 * Jika nama export/path di repo Anda berbeda, cukup ubah berkas ini (satu tempat).
 *
 * Asumsi (sesuaikan bila perlu):
 *  - decorator permission  : src/auth/decorators/permissions.decorator.ts  -> export `Permissions(...codes)`
 *  - decorator user aktif  : src/auth/decorators/current-user.decorator.ts -> export `CurrentUser`
 *  - guard JWT + permission dipasang global (controller tidak perlu @UseGuards)
 *  - objek user dari JWT memuat id (`id` / `sub` / `userId`) dan daftar kode permission (`permissions`)
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { PermissionCode } from '../constants/permission.constant.js';

/**
 * Mewajibkan permission (semua kode harus dimiliki, mengikuti perilaku PermissionsGuard repo).
 * PermissionCode mencakup kode garasi, jadi tidak perlu cast.
 */
export const Perm = (...codes: PermissionCode[]) => Permissions(...codes);

/** Parameter handler: user yang sedang login. */
export const Actor = CurrentUser;

export interface ActorLike {
  id?: string;
  sub?: string;
  userId?: string;
  permissions?: string[] | Set<string>;
}

export function actorIdOf(user: ActorLike): string {
  const id = user?.id ?? user?.sub ?? user?.userId;
  if (!id) throw new BadRequestException('Identitas pengguna tidak ditemukan pada token');
  return id;
}

export function hasPermission(user: ActorLike, code: string): boolean {
  const p = user?.permissions;
  if (!p) return false;
  return Array.isArray(p) ? p.includes(code) : p.has(code);
}

/**
 * Syarat "salah satu dari" beberapa permission, diperiksa di dalam handler.
 * Dipakai bila sebuah endpoint boleh diakses beberapa permission berbeda
 * (mis. GET /vehicles: work_order:view ATAU vehicle:read).
 */
export function assertAnyPermission(user: ActorLike, codes: readonly string[]): void {
  if (!codes.some((c) => hasPermission(user, c))) {
    throw new ForbiddenException('Anda tidak memiliki akses untuk tindakan ini');
  }
}

/** Validasi body/query dengan skema zod; kegagalan menjadi 400 dengan rincian per field. */
export function parseWith<T>(
  schema: { safeParse(data: unknown): { success: boolean; data?: any; error?: any } },
  data: unknown,
): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    const issues: Array<{ path: Array<string | number>; message: string }> = r.error?.issues ?? [];
    throw new BadRequestException({
      message: 'Validasi gagal',
      errors: issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return r.data as T;
}