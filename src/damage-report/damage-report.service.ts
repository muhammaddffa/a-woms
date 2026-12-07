import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalService } from '../approval/approval.service.js';
import type { AuthUser } from '../auth/types/auth.types.js';
import { AttachmentService } from '../attachment/attachment.service.js';
import { isUniqueViolation } from '../common/constants/role.constant.js';
import { hasPermission } from '../common/utils/garage-adapter.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  canTransition,
  newReportNumber,
  REPORTER_CANCELLABLE,
} from './damage-report.helpers.js';
import type {
  ConcludeInspectionDto,
  CreateDamageReportDto,
  ListDamageReportsQuery,
  UpdateDamageReportDto,
} from './dto/damage-report.dto.js';

const reportSelect = {
  id: true,
  number: true,
  urgency: true,
  odometerKm: true,
  location: true,
  description: true,
  status: true,
  cancelReason: true,
  submittedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  vehicle: { select: { id: true, plateNo: true, assetType: true } },
  reportedBy: { select: { id: true, fullName: true } },
  driver: { select: { id: true, code: true, name: true } },
  items: {
    select: {
      id: true,
      lineNo: true,
      description: true,
      component: { select: { id: true, code: true, name: true } },
    },
    orderBy: { lineNo: 'asc' },
  },
  // Null sampai pemeriksaan dimulai. Temuan dan hasil terisi setelah disimpulkan.
  inspection: {
    select: {
      id: true,
      startedAt: true,
      inspectedAt: true,
      findings: true,
      result: true,
      inspector: { select: { id: true, fullName: true } },
    },
  },
} as const;

const NOT_FOUND = 'Laporan kerusakan tidak ditemukan';

@Injectable()
export class DamageReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attachments: AttachmentService,
    private readonly approvals: ApprovalService,
  ) {}

  // Batas visibilitas di backend: pemegang damage_report:read melihat semua,
  // pemegang damage_report:read_own hanya laporan yang ia buat sendiri.
  private visibility(actor: AuthUser): { reportedById?: string } {
    if (hasPermission(actor, 'damage_report:read')) return {};
    if (hasPermission(actor, 'damage_report:read_own'))
      return { reportedById: actor.id };
    throw new ForbiddenException(
      'Anda tidak memiliki akses untuk tindakan ini',
    );
  }

  async list(actor: AuthUser, query: ListDamageReportsQuery) {
    const where = {
      ...this.visibility(actor),
      ...(query.status ? { status: query.status } : {}),
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.damageReport.findMany({
        where,
        select: reportSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit,
        skip: query.offset,
      }),
      this.prisma.damageReport.count({ where }),
    ]);
    return { total, limit: query.limit, offset: query.offset, items };
  }

  async findOne(actor: AuthUser, id: string) {
    const row = await this.prisma.damageReport.findFirst({
      where: { id, ...this.visibility(actor) },
      select: reportSelect,
    });
    // 404 (bukan 403) agar keberadaan laporan milik orang lain tidak terbuka.
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  private fetch(id: string) {
    return this.prisma.damageReport.findUniqueOrThrow({
      where: { id },
      select: reportSelect,
    });
  }

  private async assertVehicleExists(vehicleId: string) {
    const v = await this.prisma.vehicle.findUnique({
      where: { id: vehicleId },
      select: { id: true },
    });
    if (!v) throw new BadRequestException('Kendaraan tidak ditemukan');
  }

  private async assertComponentsActive(componentIds: string[]) {
    const unique = [...new Set(componentIds)];
    const found = await this.prisma.vehicleComponent.count({
      where: { id: { in: unique }, isActive: true },
    });
    if (found !== unique.length) {
      throw new BadRequestException(
        'Komponen kendaraan tidak ditemukan atau tidak aktif',
      );
    }
  }

  async create(actor: AuthUser, dto: CreateDamageReportDto) {
    await this.assertVehicleExists(dto.vehicleId);
    await this.assertComponentsActive(dto.items.map((i) => i.componentId));
    // Driver yang tertaut ke akun pelapor (bila ada) dicatat sebagai snapshot.
    const driver = await this.prisma.driver.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.damageReport.create({
          data: {
            number: newReportNumber(),
            vehicleId: dto.vehicleId,
            reportedById: actor.id,
            driverId: driver?.id ?? null,
            urgency: dto.urgency,
            odometerKm: dto.odometerKm ?? null,
            location: dto.location ?? null,
            description: dto.description ?? null,
            items: {
              create: dto.items.map((it, i) => ({
                lineNo: i + 1,
                componentId: it.componentId,
                description: it.description,
              })),
            },
          },
          select: reportSelect,
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    throw new ConflictException(
      'Nomor laporan gagal dibuat, silakan coba lagi',
    );
  }

  async update(actor: AuthUser, id: string, dto: UpdateDamageReportDto) {
    const own = await this.prisma.damageReport.findFirst({
      where: { id, reportedById: actor.id },
      select: { status: true },
    });
    if (!own) throw new NotFoundException(NOT_FOUND);
    if (own.status !== 'DRAFT')
      throw new ConflictException(
        'Laporan hanya dapat diubah saat berstatus DRAFT',
      );

    if (dto.vehicleId) await this.assertVehicleExists(dto.vehicleId);
    if (dto.items)
      await this.assertComponentsActive(dto.items.map((i) => i.componentId));

    await this.prisma.$transaction(async (tx) => {
      // Kondisi status ikut di WHERE agar perubahan bersamaan dengan pengajuan tidak lolos.
      const res = await tx.damageReport.updateMany({
        where: { id, reportedById: actor.id, status: 'DRAFT' },
        data: {
          vehicleId: dto.vehicleId,
          urgency: dto.urgency,
          odometerKm: dto.odometerKm,
          location: dto.location,
          description: dto.description,
          updatedAt: new Date(),
        },
      });
      if (res.count !== 1)
        throw new ConflictException(
          'Laporan hanya dapat diubah saat berstatus DRAFT',
        );
      if (dto.items) {
        await tx.damageReportItem.deleteMany({ where: { damageReportId: id } });
        await tx.damageReportItem.createMany({
          data: dto.items.map((it, i) => ({
            damageReportId: id,
            lineNo: i + 1,
            componentId: it.componentId,
            description: it.description,
          })),
        });
      }
    });
    return this.fetch(id);
  }

  async submit(actor: AuthUser, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const own = await tx.damageReport.findFirst({
        where: { id, reportedById: actor.id },
        select: { status: true, _count: { select: { items: true } } },
      });
      if (!own) throw new NotFoundException(NOT_FOUND);
      if (!canTransition(own.status, 'SUBMITTED')) {
        throw new ConflictException(
          'Hanya laporan berstatus DRAFT yang dapat diajukan',
        );
      }
      if (own._count.items === 0)
        throw new BadRequestException(
          'Laporan harus memuat minimal satu komponen rusak',
        );
      const res = await tx.damageReport.updateMany({
        where: { id, reportedById: actor.id, status: 'DRAFT' },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      });
      if (res.count !== 1)
        throw new ConflictException(
          'Hanya laporan berstatus DRAFT yang dapat diajukan',
        );
    });
    return this.fetch(id);
  }

  async cancel(actor: AuthUser, id: string, reason: string) {
    const own = await this.prisma.damageReport.findFirst({
      where: { id, reportedById: actor.id },
      select: { status: true },
    });
    if (!own) throw new NotFoundException(NOT_FOUND);
    if (
      !REPORTER_CANCELLABLE.includes(own.status) ||
      !canTransition(own.status, 'CANCELLED')
    ) {
      throw new ConflictException(
        'Laporan hanya dapat dibatalkan saat berstatus DRAFT atau SUBMITTED',
      );
    }
    const res = await this.prisma.damageReport.updateMany({
      where: {
        id,
        reportedById: actor.id,
        status: { in: [...REPORTER_CANCELLABLE] },
      },
      data: {
        status: 'CANCELLED',
        cancelReason: reason,
        cancelledAt: new Date(),
      },
    });
    if (res.count !== 1) {
      throw new ConflictException(
        'Laporan hanya dapat dibatalkan saat berstatus DRAFT atau SUBMITTED',
      );
    }
    return this.fetch(id);
  }

  // ---------------------------------------------------------------------
  // P2: pemeriksaan lapangan oleh garasi (permission damage_report:inspect di controller)
  // ---------------------------------------------------------------------

  // SUBMITTED -> INSPECTING. Pemeriksa tidak boleh pelapor laporan itu sendiri.
  // Perpindahan status dan pembuatan baris pemeriksaan dalam satu transaksi; kondisi status
  // ikut di WHERE sehingga pembatalan oleh pelapor dan pemeriksaan bersamaan tidak keduanya lolos.
  async startInspection(actor: AuthUser, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const report = await tx.damageReport.findUnique({
        where: { id },
        select: { status: true, reportedById: true },
      });
      if (!report) throw new NotFoundException(NOT_FOUND);
      if (report.reportedById === actor.id) {
        throw new ForbiddenException(
          'Pelapor tidak dapat memeriksa laporannya sendiri',
        );
      }
      if (!canTransition(report.status, 'INSPECTING')) {
        throw new ConflictException(
          'Hanya laporan berstatus SUBMITTED yang dapat diperiksa',
        );
      }
      const res = await tx.damageReport.updateMany({
        where: { id, status: 'SUBMITTED' },
        data: { status: 'INSPECTING' },
      });
      if (res.count !== 1)
        throw new ConflictException(
          'Hanya laporan berstatus SUBMITTED yang dapat diperiksa',
        );
      await tx.damageInspection.create({
        data: { damageReportId: id, inspectorId: actor.id },
      });
    });
    return this.fetch(id);
  }

  // INSPECTING -> CONFIRMED (terkonfirmasi) atau REJECTED (tidak terbukti). Hanya pemeriksa yang
  // memulai pemeriksaan yang dapat menyimpulkannya. Jejak dicatat di approval_history
  // (docType DAMAGE_REPORT, step CHECK; DONE = terkonfirmasi, REJECT = tidak terbukti).
  async concludeInspection(
    actor: AuthUser,
    id: string,
    dto: ConcludeInspectionDto,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const report = await tx.damageReport.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!report) throw new NotFoundException(NOT_FOUND);
      if (report.status !== 'INSPECTING') {
        throw new ConflictException('Laporan tidak sedang dalam pemeriksaan');
      }
      const inspection = await tx.damageInspection.findUnique({
        where: { damageReportId: id },
        select: { id: true, inspectorId: true, result: true },
      });
      if (!inspection)
        throw new ConflictException('Laporan tidak sedang dalam pemeriksaan');
      if (inspection.inspectorId !== actor.id) {
        throw new ForbiddenException(
          'Hanya pemeriksa yang memulai pemeriksaan yang dapat menyimpulkannya',
        );
      }
      if (inspection.result !== null)
        throw new ConflictException('Pemeriksaan sudah disimpulkan');

      const next = dto.result === 'CONFIRMED' ? 'CONFIRMED' : 'REJECTED';
      if (!canTransition(report.status, next)) {
        throw new ConflictException('Perpindahan status tidak diizinkan');
      }
      const res = await tx.damageReport.updateMany({
        where: { id, status: 'INSPECTING' },
        data: { status: next },
      });
      if (res.count !== 1)
        throw new ConflictException('Laporan tidak sedang dalam pemeriksaan');
      await tx.damageInspection.update({
        where: { id: inspection.id },
        data: {
          result: dto.result,
          findings: dto.findings,
          inspectedAt: new Date(),
        },
      });
      await this.approvals.record(tx, {
        docType: 'DAMAGE_REPORT',
        docId: id,
        step: 'CHECK',
        action: dto.result === 'CONFIRMED' ? 'DONE' : 'REJECT',
        actorId: actor.id,
        note: dto.findings.slice(0, 500),
      });
    });
    return this.fetch(id);
  }

  // ---------------------------------------------------------------------
  // Lampiran: foto laporan (pelapor) dan foto pemeriksaan (pemeriksa), dibaca mengikuti visibilitas laporan
  // ---------------------------------------------------------------------
  private async assertVisible(actor: AuthUser, id: string) {
    const row = await this.prisma.damageReport.findFirst({
      where: { id, ...this.visibility(actor) },
      select: { id: true },
    });
    if (!row) throw new NotFoundException(NOT_FOUND);
  }

  async listAttachments(actor: AuthUser, id: string) {
    await this.assertVisible(actor, id);
    return this.attachments.listForOwner('DAMAGE_REPORT', id);
  }

  async openAttachment(actor: AuthUser, id: string, attachmentId: string) {
    await this.assertVisible(actor, id);
    return this.attachments.openForOwner('DAMAGE_REPORT', id, attachmentId);
  }

  private async inspectionIdOf(id: string) {
    const inspection = await this.prisma.damageInspection.findUnique({
      where: { damageReportId: id },
      select: { id: true },
    });
    return inspection?.id ?? null;
  }

  async listInspectionAttachments(actor: AuthUser, id: string) {
    await this.assertVisible(actor, id);
    const inspectionId = await this.inspectionIdOf(id);
    if (!inspectionId) return [];
    return this.attachments.listForOwner('DAMAGE_INSPECTION', inspectionId);
  }

  async openInspectionAttachment(
    actor: AuthUser,
    id: string,
    attachmentId: string,
  ) {
    await this.assertVisible(actor, id);
    const inspectionId = await this.inspectionIdOf(id);
    if (!inspectionId) throw new NotFoundException('Lampiran tidak ditemukan');
    return this.attachments.openForOwner(
      'DAMAGE_INSPECTION',
      inspectionId,
      attachmentId,
    );
  }
}
