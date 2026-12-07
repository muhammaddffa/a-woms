import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddAlternativeDto, CreatePartDto, ListPartQuery, UpdatePartDto } from './dto/part.dto.js';

const partInclude = {
  component: { select: { id: true, code: true, name: true } },
  alternatives: {
    select: {
      note: true,
      alternativePart: { select: { id: true, code: true, name: true, unit: true, isActive: true } },
    },
  },
} as const;

@Injectable()
export class PartService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ListPartQuery) {
    const where: Record<string, unknown> = {};
    if (q.q) {
      where.OR = [
        { code: { contains: q.q, mode: 'insensitive' } },
        { name: { contains: q.q, mode: 'insensitive' } },
      ];
    }
    if (q.componentId) where.componentId = q.componentId;
    if (q.isActive !== undefined) where.isActive = q.isActive;

    const [total, items] = await this.prisma.$transaction([
      this.prisma.part.count({ where }),
      this.prisma.part.findMany({
        where,
        orderBy: { code: 'asc' },
        take: q.limit,
        skip: q.offset,
        include: { component: { select: { id: true, code: true, name: true } } },
      }),
    ]);
    return { total, limit: q.limit, offset: q.offset, items };
  }

  async get(id: string) {
    const part = await this.prisma.part.findUnique({ where: { id }, include: partInclude });
    if (!part) throw new NotFoundException('Part tidak ditemukan');
    return part;
  }

  async create(dto: CreatePartDto) {
    const exists = await this.prisma.part.findUnique({ where: { code: dto.code } });
    if (exists) throw new ConflictException(`Kode part ${dto.code} sudah dipakai`);
    await this.assertComponent(dto.componentId);
    return this.prisma.part.create({
      data: {
        code: dto.code,
        name: dto.name,
        unit: dto.unit,
        componentId: dto.componentId ?? null,
        minStock: dto.minStock,
        note: dto.note ?? null,
      },
      include: partInclude,
    });
  }

  async update(id: string, dto: UpdatePartDto) {
    await this.get(id);
    if (dto.componentId !== undefined) await this.assertComponent(dto.componentId);
    return this.prisma.part.update({ where: { id }, data: dto, include: partInclude });
  }

  async addAlternative(id: string, dto: AddAlternativeDto) {
    if (id === dto.alternativePartId) {
      throw new BadRequestException('Part tidak dapat menjadi alternatif dirinya sendiri');
    }
    const [a, b] = await Promise.all([
      this.prisma.part.findUnique({ where: { id }, select: { id: true } }),
      this.prisma.part.findUnique({ where: { id: dto.alternativePartId }, select: { id: true, isActive: true } }),
    ]);
    if (!a) throw new NotFoundException('Part tidak ditemukan');
    if (!b) throw new NotFoundException('Part alternatif tidak ditemukan');
    if (!b.isActive) throw new BadRequestException('Part alternatif tidak aktif');

    const dup = await this.prisma.partAlternative.findUnique({
      where: { partId_alternativePartId: { partId: id, alternativePartId: dto.alternativePartId } },
    });
    if (dup) throw new ConflictException('Part alternatif sudah terdaftar');

    await this.prisma.partAlternative.create({
      data: { partId: id, alternativePartId: dto.alternativePartId, note: dto.note ?? null },
    });
    return this.get(id);
  }

  async removeAlternative(id: string, alternativePartId: string) {
    const link = await this.prisma.partAlternative.findUnique({
      where: { partId_alternativePartId: { partId: id, alternativePartId } },
    });
    if (!link) throw new NotFoundException('Relasi part alternatif tidak ditemukan');
    await this.prisma.partAlternative.delete({
      where: { partId_alternativePartId: { partId: id, alternativePartId } },
    });
    return this.get(id);
  }

  private async assertComponent(componentId?: string | null) {
    if (!componentId) return;
    const c = await this.prisma.vehicleComponent.findUnique({ where: { id: componentId } });
    if (!c || !c.isActive) throw new BadRequestException('Komponen tidak ditemukan atau tidak aktif');
  }
}
