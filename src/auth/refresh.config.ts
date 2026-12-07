// src/auth/refresh.config.ts
// Konfigurasi refresh token dari environment (dibaca langsung agar tidak bergantung pada skema env.config).
// Tambahkan ke .env bila ingin mengubah nilai bawaan:
//   REFRESH_IDLE_DAYS=7             masa tak-aktif (diperpanjang setiap rotasi)
//   REFRESH_ABSOLUTE_DAYS=30        batas mutlak sejak login
//   REFRESH_REUSE_GRACE_SECONDS=10  toleransi permintaan ganda (mis. dua tab) setelah rotasi
//   REFRESH_COOKIE_SECURE=true      bawaan: true bila NODE_ENV=production
//   REFRESH_COOKIE_SAMESITE=lax     lax | strict | none (none wajib secure)
const int = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export type SameSite = 'lax' | 'strict' | 'none';

export function refreshConfig() {
  const sameRaw = (process.env.REFRESH_COOKIE_SAMESITE ?? 'lax').toLowerCase();
  const sameSite: SameSite =
    sameRaw === 'strict' || sameRaw === 'none' ? sameRaw : 'lax';
  const secure =
    process.env.REFRESH_COOKIE_SECURE !== undefined
      ? process.env.REFRESH_COOKIE_SECURE === 'true'
      : process.env.NODE_ENV === 'production';
  return {
    idleMs: int(process.env.REFRESH_IDLE_DAYS, 7) * 86_400_000,
    absoluteMs: int(process.env.REFRESH_ABSOLUTE_DAYS, 30) * 86_400_000,
    graceMs: int(process.env.REFRESH_REUSE_GRACE_SECONDS, 10) * 1000,
    cookieName: 'awoms_rt',
    cookiePath: '/api/auth', // sama dengan global prefix + controller auth
    secure: secure || sameSite === 'none',
    sameSite,
  };
}
