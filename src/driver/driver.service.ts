import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { LookupQuery } from '../common/dto/lookup-query.dto.js';
import { isUniqueViolation } from '../common/constants/role.constant.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Kode role bagi akun driver (dibuat lewat seed, dikelola HRD/admin lewat UI).
const DRIVER_ROLE_CODE = 'DRIVER';

const driverSelect = {
  id: true,
  code: true,
  name: true,
  userId: true,
} as const;

@Injectable()
export class DriverService {
  private readonly logger = new Logger(DriverService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Hanya baca. CRUD lengkap (permission master:manage) menyusul.
  list(query: LookupQuery) {
    return this.prisma.driver.findMany({
      where: {
        ...(query.search
          ? {
              OR: [
                { code: { contains: query.search, mode: 'insensitive' } },
                { name: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: driverSelect,
      orderBy: { name: 'asc' },
      take: 200,
    });
  }

  // Menautkan driver ke akun User (agar driver dapat melapor sendiri), atau melepasnya (userId null).
  async linkUser(actorId: string, driverId: string, userId: string | null) {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true, userId: true },
    });
    if (!driver) throw new NotFoundException('Driver tidak ditemukan');

    if (userId !== null) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          isActive: true,
          roles: {
            where: { role: { code: DRIVER_ROLE_CODE, isActive: true } },
            select: { roleId: true },
          },
        },
      });
      if (!user) throw new NotFoundException('User tidak ditemukan');
      if (!user.isActive)
        throw new BadRequestException('User nonaktif tidak dapat ditautkan');
      if (user.roles.length === 0)
        throw new BadRequestException(
          `User belum memiliki role ${DRIVER_ROLE_CODE}`,
        );
    }

    try {
      const updated = await this.prisma.driver.update({
        where: { id: driverId },
        data: { userId },
        select: driverSelect,
      });
      // Penautan menentukan identitas pelapor; dicatat di log aplikasi (tabel audit menyusul di Step S).
      this.logger.log(
        `Driver ${driverId}: tautan user ${driver.userId ?? '-'} -> ${userId ?? '-'} oleh ${actorId}`,
      );
      return updated;
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('User sudah tertaut ke driver lain');
      throw e;
    }
  }
  // Laporan kerusakan yang masih berjalan membuat kendaraan belum "siap jalan".
  private static readonly OPEN_DAMAGE_STATUSES = [
    'SUBMITTED',
    'INSPECTING',
    'CONFIRMED',
    'ASSESSED',
    'WAITING_PART',
    'APPROVED',
    'IN_REPAIR',
  ] as const;

  async getAssignedVehicle(userId: string) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!driver) return null;

    const item = await this.prisma.workOrderItem.findFirst({
      where: {
        driverId: driver.id,
        status: 'ACTIVE',
        vehicleId: { not: null },
        workOrder: { status: { notIn: ['CLOSED', 'CANCELLED'] } },
        OR: [
          { currentPositionId: null },
          { currentPosition: { code: { not: 'DONE' } } },
        ],
      },
      orderBy: [
        { workOrder: { orderDate: 'desc' } },
        { workOrder: { createdAt: 'desc' } },
        { lineNo: 'desc' },
      ],
      select: {
        containerNo: true,
        destination: true,
        workOrder: { select: { number: true } },
        vehicle: { select: { id: true, plateNo: true, assetType: true } },
      },
    });
    if (!item?.vehicle) return null;

    const openReports = await this.prisma.damageReport.count({
      where: {
        vehicleId: item.vehicle.id,
        status: { in: [...DriverService.OPEN_DAMAGE_STATUSES] },
      },
    });

    return {
      id: item.vehicle.id,
      plateNo: item.vehicle.plateNo,
      assetType: item.vehicle.assetType,
      workOrderNumber: item.workOrder.number,
      containerNo: item.containerNo,
      destination: item.destination,
      ready: openReports === 0,
    };
  }
}
