import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalService } from '../approval/approval.service.js';
import type { AuthUser } from '../auth/types/auth.types.js';
import { hasPermission } from '../common/utils/garage-adapter.js';
import { canTransition } from '../damage-report/damage-report.helpers.js';
import { Prisma } from '../generated/prisma/client.js';
import { StockSourceType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ZERO, round2 } from '../stock/stock.math.js';
import { StockService } from '../stock/stock.service.js';
import type {
  CancelDto,
  CompleteDto,
  RecordPartDto,
} from './dto/repair-order.dto.js';

type Tx = Prisma.TransactionClient;

const NOT_FOUND = 'Perintah Perbaikan tidak ditemukan';
const partBrief = {
  select: { id: true, code: true, name: true, unit: true },
} as const;
const userBrief = { select: { id: true, fullName: true } } as const;

const partUsageSelect = {
  id: true,
  reservationId: true,
  quantity: true,
  unitCost: true,
  totalCost: true,
  note: true,
  createdAt: true,
  part: partBrief,
  recordedBy: userBrief,
} satisfies Prisma.RepairOrderPartSelect;

const roSelect = {
  id: true,
  number: true,
  status: true,
  issuedAt: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  issuedBy: userBrief,
  damageReport: {
    select: {
      id: true,
      number: true,
      status: true,
      vehicle: { select: { id: true, plateNo: true } },
    },
  },
  reservations: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      quantity: true,
      consumedQuantity: true,
      status: true,
      closedAt: true,
      part: partBrief,
    },
  },
  parts: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: partUsageSelect,
  },
} satisfies Prisma.RepairOrderSelect;

type RoRow = Prisma.RepairOrderGetPayload<{ select: typeof roSelect }>;

// Harga part (unitCost, totalCost, totalPartCost) dibuang bila pengguna tanpa part_cost:read.
function present(ro: RoRow, canCost: boolean) {
  if (canCost) {
    const total = round2(ro.parts.reduce((s, p) => s.plus(p.totalCost), ZERO));
    return { ...ro, totalPartCost: total };
  }
  return {
    ...ro,
    parts: ro.parts.map((p) => {
      const { unitCost: _u, totalCost: _t, ...rest } = p;
      return rest;
    }),
  };
}

@Injectable()
export class RepairOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly approvals: ApprovalService,
  ) {}

  async get(actor: AuthUser, reportId: string) {
    const ro = await this.prisma.repairOrder.findUnique({
      where: { damageReportId: reportId },
      select: roSelect,
    });
    if (!ro) throw new NotFoundException(NOT_FOUND);
    return present(ro, hasPermission(actor, 'part_cost:read'));
  }

  // APPROVED -> IN_REPAIR; Perintah Perbaikan ISSUED -> IN_PROGRESS.
  async start(actor: AuthUser, reportId: string) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const ro = await tx.repairOrder.findUnique({
        where: { damageReportId: reportId },
        select: { id: true, number: true, status: true },
      });
      if (!ro) throw new NotFoundException(NOT_FOUND);
      if (ro.status !== 'ISSUED' || !canTransition('APPROVED', 'IN_REPAIR')) {
        throw new ConflictException(
          'Perintah Perbaikan hanya dapat dimulai saat berstatus ISSUED',
        );
      }
      const rep = await tx.damageReport.updateMany({
        where: { id: reportId, status: 'APPROVED' },
        data: { status: 'IN_REPAIR' },
      });
      if (rep.count !== 1)
        throw new ConflictException('Status laporan sudah berubah');
      const res = await tx.repairOrder.updateMany({
        where: { id: ro.id, status: 'ISSUED' },
        data: { status: 'IN_PROGRESS', startedAt: new Date() },
      });
      if (res.count !== 1)
        throw new ConflictException('Status Perintah Perbaikan sudah berubah');
      await this.approvals.record(tx, {
        docType: 'DAMAGE_REPORT',
        docId: reportId,
        step: 'START',
        action: 'DONE',
        actorId: actor.id,
        note: `Perintah Perbaikan ${ro.number} dimulai`,
      });
    });
    return this.get(actor, reportId);
  }

  // Pemakaian part: stok fisik keluar (StockService.issue dengan releaseReserved = qty), harga =
  // rata-rata bergerak saat itu (snapshot). Jumlah kumulatif tidak boleh melebihi reservasi.
  async recordPart(actor: AuthUser, reportId: string, dto: RecordPartDto) {
    const canCost = hasPermission(actor, 'part_cost:read');
    const qty = new Prisma.Decimal(dto.quantity);

    const usage = await this.prisma.$transaction(async (tx: Tx) => {
      const ro = await tx.repairOrder.findUnique({
        where: { damageReportId: reportId },
        select: { id: true, number: true, status: true },
      });
      if (!ro) throw new NotFoundException(NOT_FOUND);
      if (ro.status !== 'IN_PROGRESS') {
        throw new ConflictException(
          'Pemakaian part hanya dapat dicatat saat Perintah Perbaikan berstatus IN_PROGRESS',
        );
      }
      // Kunci baris laporan: pencatatan bersamaan dan penyelesaian tidak saling menyela.
      const lock = await tx.damageReport.updateMany({
        where: { id: reportId, status: 'IN_REPAIR' },
        data: { updatedAt: new Date() },
      });
      if (lock.count !== 1)
        throw new ConflictException('Laporan tidak sedang dalam perbaikan');

      const resv = await tx.stockReservation.findFirst({
        where: { id: dto.reservationId, repairOrderId: ro.id },
        select: {
          id: true,
          partId: true,
          warehouseId: true,
          quantity: true,
          consumedQuantity: true,
          status: true,
        },
      });
      if (!resv)
        throw new NotFoundException(
          'Reservasi tidak ditemukan pada Perintah Perbaikan ini',
        );
      if (resv.status !== 'ACTIVE')
        throw new ConflictException('Reservasi sudah ditutup');
      const remaining = resv.quantity.minus(resv.consumedQuantity);
      if (qty.greaterThan(remaining)) {
        throw new ConflictException(
          `Jumlah melebihi sisa reservasi (${remaining.toFixed(4)})`,
        );
      }

      const mv = await this.stock.issue(tx, {
        partId: resv.partId,
        warehouseId: resv.warehouseId,
        quantity: qty,
        releaseReserved: qty,
        actorId: actor.id,
        sourceType: StockSourceType.REPAIR_ORDER,
        sourceId: ro.id,
        note: dto.note ?? `Pemakaian part ${ro.number}`,
      });

      const consumed = resv.consumedQuantity.plus(qty);
      const fully = consumed.greaterThanOrEqualTo(resv.quantity);
      const upd = await tx.stockReservation.updateMany({
        where: { id: resv.id, status: 'ACTIVE' },
        data: {
          consumedQuantity: consumed,
          ...(fully ? { status: 'CONSUMED', closedAt: new Date() } : {}),
        },
      });
      if (upd.count !== 1)
        throw new ConflictException('Reservasi sudah berubah');

      return tx.repairOrderPart.create({
        data: {
          repairOrderId: ro.id,
          reservationId: resv.id,
          partId: resv.partId,
          quantity: qty,
          unitCost: mv.unitCost,
          totalCost: mv.totalCost,
          stockMovementId: mv.id,
          note: dto.note ?? null,
          recordedById: actor.id,
        },
        select: partUsageSelect,
      });
    });

    if (canCost) return usage;
    const { unitCost: _u, totalCost: _t, ...rest } = usage;
    return rest;
  }

  // IN_REPAIR -> DONE. Penutup tidak boleh penerbit (pemisahan tugas). Sisa reservasi yang belum
  // terpakai dilepas (status RELEASED; consumedQuantity menyimpan bagian yang terpakai).
  async complete(actor: AuthUser, reportId: string, dto: CompleteDto) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const ro = await tx.repairOrder.findUnique({
        where: { damageReportId: reportId },
        select: {
          id: true,
          number: true,
          status: true,
          issuedById: true,
          reservations: {
            select: {
              id: true,
              partId: true,
              warehouseId: true,
              quantity: true,
              consumedQuantity: true,
              status: true,
            },
          },
        },
      });
      if (!ro) throw new NotFoundException(NOT_FOUND);
      if (ro.status !== 'IN_PROGRESS' || !canTransition('IN_REPAIR', 'DONE')) {
        throw new ConflictException(
          'Perintah Perbaikan hanya dapat diselesaikan saat berstatus IN_PROGRESS',
        );
      }
      if (ro.issuedById === actor.id) {
        throw new ForbiddenException(
          'Penutup Perintah Perbaikan tidak boleh orang yang menerbitkannya',
        );
      }
      const rep = await tx.damageReport.updateMany({
        where: { id: reportId, status: 'IN_REPAIR' },
        data: { status: 'DONE' },
      });
      if (rep.count !== 1)
        throw new ConflictException('Status laporan sudah berubah');

      // Urutan part tetap agar dua transaksi tidak saling mengunci berlawanan arah.
      const active = ro.reservations
        .filter((r) => r.status === 'ACTIVE')
        .sort((a, b) =>
          a.partId < b.partId ? -1 : a.partId > b.partId ? 1 : 0,
        );
      for (const r of active) {
        const remaining = r.quantity.minus(r.consumedQuantity);
        if (remaining.greaterThan(0)) {
          await this.stock.release(tx, {
            partId: r.partId,
            warehouseId: r.warehouseId,
            quantity: remaining,
          });
        }
        const upd = await tx.stockReservation.updateMany({
          where: { id: r.id, status: 'ACTIVE' },
          data: {
            status: remaining.greaterThan(0) ? 'RELEASED' : 'CONSUMED',
            closedAt: new Date(),
          },
        });
        if (upd.count !== 1)
          throw new ConflictException('Reservasi sudah berubah');
      }

      const res = await tx.repairOrder.updateMany({
        where: { id: ro.id, status: 'IN_PROGRESS' },
        data: { status: 'DONE', completedAt: new Date() },
      });
      if (res.count !== 1)
        throw new ConflictException('Status Perintah Perbaikan sudah berubah');
      await this.approvals.record(tx, {
        docType: 'DAMAGE_REPORT',
        docId: reportId,
        step: 'COMPLETE',
        action: 'DONE',
        actorId: actor.id,
        note: `Perintah Perbaikan ${ro.number} selesai${dto?.note ? `: ${dto.note}` : ''}`.slice(
          0,
          500,
        ),
      });
    });
    return this.get(actor, reportId);
  }

  // APPROVED -> CANCELLED (hanya Perintah Perbaikan ISSUED). Semua reservasi dilepas. Kerusakan yang
  // masih ada dilaporkan ulang sebagai laporan baru (tidak ada penerbitan ulang).
  async cancel(actor: AuthUser, reportId: string, dto: CancelDto) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const ro = await tx.repairOrder.findUnique({
        where: { damageReportId: reportId },
        select: {
          id: true,
          number: true,
          status: true,
          reservations: {
            select: {
              id: true,
              partId: true,
              warehouseId: true,
              quantity: true,
              consumedQuantity: true,
              status: true,
            },
          },
        },
      });
      if (!ro) throw new NotFoundException(NOT_FOUND);
      if (ro.status !== 'ISSUED' || !canTransition('APPROVED', 'CANCELLED')) {
        throw new ConflictException(
          'Perintah Perbaikan hanya dapat dibatalkan sebelum dimulai (status ISSUED)',
        );
      }
      const now = new Date();
      const rep = await tx.damageReport.updateMany({
        where: { id: reportId, status: 'APPROVED' },
        data: {
          status: 'CANCELLED',
          cancelReason: dto.reason,
          cancelledAt: now,
        },
      });
      if (rep.count !== 1)
        throw new ConflictException('Status laporan sudah berubah');

      const active = ro.reservations
        .filter((r) => r.status === 'ACTIVE')
        .sort((a, b) =>
          a.partId < b.partId ? -1 : a.partId > b.partId ? 1 : 0,
        );
      for (const r of active) {
        const remaining = r.quantity.minus(r.consumedQuantity);
        if (remaining.greaterThan(0)) {
          await this.stock.release(tx, {
            partId: r.partId,
            warehouseId: r.warehouseId,
            quantity: remaining,
          });
        }
        const upd = await tx.stockReservation.updateMany({
          where: { id: r.id, status: 'ACTIVE' },
          data: { status: 'RELEASED', closedAt: now },
        });
        if (upd.count !== 1)
          throw new ConflictException('Reservasi sudah berubah');
      }

      const res = await tx.repairOrder.updateMany({
        where: { id: ro.id, status: 'ISSUED' },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelReason: dto.reason,
        },
      });
      if (res.count !== 1)
        throw new ConflictException('Status Perintah Perbaikan sudah berubah');
      await this.approvals.record(tx, {
        docType: 'DAMAGE_REPORT',
        docId: reportId,
        step: 'APPROVE',
        action: 'REJECT',
        actorId: actor.id,
        note: `Perintah Perbaikan ${ro.number} dibatalkan: ${dto.reason}`.slice(
          0,
          500,
        ),
      });
    });
    return this.get(actor, reportId);
  }
}
