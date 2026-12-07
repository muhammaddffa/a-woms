import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService, type SessionMeta } from './auth.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';
import {
  changePasswordSchema,
  loginSchema,
  type ChangePasswordDto,
  type LoginDto,
} from './dto/auth.dto.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  clearRefreshCookie,
  hasCsrfHeader,
  readRefreshCookie,
  setRefreshCookie,
} from './refresh-cookie.js';
import type { AuthUser } from './types/auth.types.js';

const metaOf = (req: Request): SessionMeta => ({
  ip: req.ip,
  userAgent: String(req.headers['user-agent'] ?? '').slice(0, 255) || undefined,
});

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Dibatasi 5 percobaan per menit per IP untuk menahan brute force.
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { body, refresh } = await this.authService.loginWithSession(
      dto,
      metaOf(req),
    );
    setRefreshCookie(res, refresh.token, refresh.maxAgeMs);
    return body;
  }

  // Publik: access token boleh sudah kedaluwarsa; yang diperiksa adalah cookie refresh.
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!hasCsrfHeader(req))
      throw new ForbiddenException('Permintaan tidak valid');
    const raw = readRefreshCookie(req);
    if (!raw) throw new UnauthorizedException('Sesi berakhir');

    const out = await this.authService.refresh(raw, metaOf(req));
    if (out.status === 'ok') {
      setRefreshCookie(res, out.refresh.token, out.refresh.maxAgeMs);
      return {
        accessToken: out.accessToken,
        tokenType: 'Bearer',
        expiresIn: out.expiresIn,
      };
    }
    // 'replay': cookie di peramban kemungkinan sudah diganti oleh permintaan pemenang; jangan dihapus.
    if (out.status === 'invalid') clearRefreshCookie(res);
    throw new UnauthorizedException('Sesi berakhir');
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!hasCsrfHeader(req))
      throw new ForbiddenException('Permintaan tidak valid');
    const raw = readRefreshCookie(req);
    if (raw) await this.authService.logout(raw);
    clearRefreshCookie(res);
    return { message: 'Berhasil keluar' };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(changePasswordSchema)) dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(user.id, dto);
  }
}
