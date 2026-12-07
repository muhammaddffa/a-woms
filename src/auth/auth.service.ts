import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ChangePasswordDto, LoginDto } from './dto/auth.dto.js';
import { refreshConfig } from './refresh.config.js';
import type { AuthUser } from './types/auth.types.js';

const BCRYPT_ROUNDS = 12;

// Dipakai agar waktu respons sama baik user ada maupun tidak
// (mencegah penebakan username lewat selisih waktu).
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_ROUNDS);

export interface SessionMeta {
  ip?: string;
  userAgent?: string;
}
export interface RefreshGrant {
  /** Nilai mentah; hanya dikirim sekali lewat cookie. Di database hanya hash-nya. */
  token: string;
  maxAgeMs: number;
}
export type RefreshOutcome =
  | { status: 'ok'; accessToken: string; expiresIn: number; refresh: RefreshGrant }
  /** Permintaan ganda dalam jendela toleransi (mis. dua tab): ditolak tanpa mencabut sesi. */
  | { status: 'replay' }
  /** Token tidak dikenal, kedaluwarsa, atau dipakai ulang: sesi dicabut. */
  | { status: 'invalid' };

const hashToken = (raw: string): string =>
  createHash('sha256').update(raw).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { username: dto.username },
    });

    const passwordOk = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? DUMMY_HASH,
    );

    // Satu pesan generik untuk semua kegagalan.
    if (!user || !user.isActive || !passwordOk) {
      throw new UnauthorizedException('Username atau password salah');
    }

    const accessToken = await this.jwtService.signAsync({ sub: user.id });
    const authUser = await this.findActiveAuthUser(user.id);

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: this.config.getOrThrow<number>('JWT_EXPIRES_IN_SECONDS'),
      user: authUser,
    };
  }

  /** Login + sesi refresh baru (keluarga token baru). */
  async loginWithSession(dto: LoginDto, meta: SessionMeta) {
    const body = await this.login(dto);
    const userId = body.user?.id;
    if (!userId) throw new UnauthorizedException('Username atau password salah');
    const refresh = await this.startSession(userId, meta);
    return { body, refresh };
  }

  /**
   * Menukar refresh token dengan access token baru (rotasi).
   * - token lama langsung dicabut; token baru dalam keluarga yang sama
   * - token yang sudah dicabut dipakai lagi di luar jendela toleransi = dugaan pencurian: seluruh keluarga dicabut
   * - akun nonaktif atau token kedaluwarsa: keluarga dicabut
   */
  async refresh(raw: string, meta: SessionMeta): Promise<RefreshOutcome> {
    const cfg = refreshConfig();
    const now = new Date();
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(raw) },
    });
    if (!row) return { status: 'invalid' };

    if (row.revokedAt) {
      if (now.getTime() - row.revokedAt.getTime() <= cfg.graceMs) {
        return { status: 'replay' };
      }
      await this.revokeFamily(row.familyId);
      return { status: 'invalid' };
    }

    if (row.expiresAt <= now || row.absoluteExpiresAt <= now) {
      await this.revokeFamily(row.familyId);
      return { status: 'invalid' };
    }

    const user = await this.findActiveAuthUser(row.userId);
    if (!user) {
      await this.revokeFamily(row.familyId);
      return { status: 'invalid' };
    }

    // Pemenang tunggal: hanya satu permintaan yang berhasil mencabut token ini.
    const won = await this.prisma.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (won.count === 0) return { status: 'replay' };

    const next = await this.createRefreshRow(
      user.id,
      row.familyId,
      row.absoluteExpiresAt,
      meta,
    );
    await this.prisma.refreshToken.update({
      where: { id: row.id },
      data: { replacedById: next.id },
    });

    const accessToken = await this.jwtService.signAsync({ sub: user.id });
    return {
      status: 'ok',
      accessToken,
      expiresIn: this.config.getOrThrow<number>('JWT_EXPIRES_IN_SECONDS'),
      refresh: { token: next.token, maxAgeMs: next.maxAgeMs },
    };
  }

  /** Keluar: mencabut seluruh keluarga token dari cookie ini (tanpa error bila tidak dikenal). */
  async logout(raw: string): Promise<void> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(raw) },
      select: { familyId: true },
    });
    if (row) await this.revokeFamily(row.familyId);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Akun tidak ditemukan');

    const ok = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!ok) throw new BadRequestException('Password lama salah');

    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
    // Password berubah: semua sesi refresh (semua perangkat) berakhir.
    await this.revokeAllForUser(userId);
    return { message: 'Password berhasil diubah' };
  }

  /** Dipanggil juga dari modul user bila akun dinonaktifkan atau role dicabut. */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // Memuat user + role + permission dari database. Mengembalikan null bila
  // user tidak ada atau nonaktif. Hanya role yang aktif yang dihitung.
  async findActiveAuthUser(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        fullName: true,
        isActive: true,
        roles: {
          where: { role: { isActive: true } },
          select: {
            role: {
              select: {
                code: true,
                name: true,
                permissions: {
                  select: { permission: { select: { code: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!user || !user.isActive) return null;

    const permissions = new Set<string>();
    for (const ur of user.roles) {
      for (const rp of ur.role.permissions) {
        permissions.add(rp.permission.code);
      }
    }

    return {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      roles: user.roles.map((ur) => ({ code: ur.role.code, name: ur.role.name })),
      permissions: [...permissions].sort(),
    };
  }

  // ---- internal --------------------------------------------------------

  private async startSession(userId: string, meta: SessionMeta): Promise<RefreshGrant> {
    const cfg = refreshConfig();
    const now = Date.now();
    // Pembersihan ringan: baris yang sudah melewati batas mutlak milik user ini.
    await this.prisma.refreshToken.deleteMany({
      where: { userId, absoluteExpiresAt: { lt: new Date(now) } },
    });
    const row = await this.createRefreshRow(
      userId,
      randomUUID(),
      new Date(now + cfg.absoluteMs),
      meta,
    );
    return { token: row.token, maxAgeMs: row.maxAgeMs };
  }

  private async createRefreshRow(
    userId: string,
    familyId: string,
    absoluteExpiresAt: Date,
    meta: SessionMeta,
  ): Promise<{ id: string; token: string; maxAgeMs: number }> {
    const cfg = refreshConfig();
    const now = Date.now();
    const expiresAt = new Date(
      Math.min(now + cfg.idleMs, absoluteExpiresAt.getTime()),
    );
    const token = randomBytes(32).toString('base64url');
    const row = await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: hashToken(token),
        expiresAt,
        absoluteExpiresAt,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      },
      select: { id: true },
    });
    return { id: row.id, token, maxAgeMs: expiresAt.getTime() - now };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}