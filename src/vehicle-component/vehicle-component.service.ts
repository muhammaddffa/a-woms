import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateVehicleComponentDto, UpdateVehicleComponentDto } from './dto/vehicle-component.dto.js';

@Injectable()
export class VehicleComponentService {
  constructor(private readonly prisma: PrismaService) {}

  list(includeInactive = false) {
    return this.prisma.vehicleComponent.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async create(dto: CreateVehicleComponentDto) {
    const exists = await this.prisma.vehicleComponent.findUnique({ where: { code: dto.code } });
    if (exists) throw new ConflictException(`Kode komponen ${dto.code} sudah dipakai`);
    return this.prisma.vehicleComponent.create({ data: dto });
  }

  async update(id: string, dto: UpdateVehicleComponentDto) {
    const c = await this.prisma.vehicleComponent.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Komponen tidak ditemukan');
    return this.prisma.vehicleComponent.update({ where: { id }, data: dto });
  }
}
