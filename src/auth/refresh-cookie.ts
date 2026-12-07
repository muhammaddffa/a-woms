// src/auth/refresh-cookie.ts
import type { Request, Response } from 'express';
import { refreshConfig } from './refresh.config.js';

/** Header penanda permintaan dari aplikasi web (pertahanan CSRF tambahan; wajib ada di CORS allowedHeaders). */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'awoms-web';

export function hasCsrfHeader(req: Request): boolean {
  return req.headers[CSRF_HEADER] === CSRF_VALUE;
}

/** Membaca cookie tanpa cookie-parser. */
export function readRefreshCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  const name = refreshConfig().cookieName;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name)
      return part.slice(i + 1).trim() || undefined;
  }
  return undefined;
}

export function setRefreshCookie(
  res: Response,
  token: string,
  maxAgeMs: number,
): void {
  const c = refreshConfig();
  res.cookie(c.cookieName, token, {
    httpOnly: true,
    secure: c.secure,
    sameSite: c.sameSite,
    path: c.cookiePath,
    maxAge: maxAgeMs,
  });
}

export function clearRefreshCookie(res: Response): void {
  const c = refreshConfig();
  res.clearCookie(c.cookieName, {
    httpOnly: true,
    secure: c.secure,
    sameSite: c.sameSite,
    path: c.cookiePath,
  });
}
