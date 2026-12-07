import {
  BadRequestException,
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
import { PrismaService } from '../prisma/prisma.service.js';
import { round2, round4, ZERO, type Dec } from '../stock/stock.math.js';
import { StockService } from '../stock/stock.service.js';
import type { UpsertAssessmentDto } from './dto/damage-assessment.dto.js';

type Tx = Prisma.TransactionClient;

const NOT_FOUND = 'Laporan kerusakan tidak ditemukan';

const partBrief = { select: { id: true, code: true, name: true, unit: true } } as const;

const assessmentSelect = {
  id: true,
  decision: true,
  reason: true,
  quantity: true,
  availableAtAssessment: true,
  estimatedPartCost: true,
  createdAt: true,
  updatedAt: true,
  originalPart: partBrief,
  part: partBrief,
  assessedBy: { select: { id: true, fullName: true } },
} as const;

export type PartBrief = {
  id: string;
  code: string;
  name: string;
  unit: string;
};

interface Requirement {
  part: PartBrief;
  required: Dec;
}

// Estimasi biaya part adalah data harga: dibuang dari respons bila pengguna tanpa part_cost:read.
function view<T extends { estimatedPartCost: unknown }>(a: T, canSeeCost: boolean) {
  if (canSeeCost) return a;
  const { estimatedPartCost: _hidden, ...rest } = a;
  return rest;
}

// Kebutuhan part dijumlahkan per part (beberapa item laporan dapat memakai part yang sama).
function requirementsOf(rows: Array<{ quantity: Dec | null; part: PartBrief | null }>): Map<string, Requirement> {
  const map = new Map<string, Requirement>();
  for (const a of rows) {
    if (!a.part || !a.quantity) continue;
    const cur = map.get(a.part.id);
    map.set(a.part.id, { part: a.part, required: (cur?.required ?? ZERO).plus(a.quantity) });
  }
  return map;
}

@Injectable()
export class DamageAssessmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly approvals: ApprovalService,
  ) {}

  // ---------------------------------------------------------------------
  // Pembacaan: analisis per item, Perintah Perbaikan, dan ketersediaan stok terkini
  // ---------------------------------------------------------------------
  async get(actor: AuthUser, reportId: string) {
    const canCost = hasPermission(actor, 'part_cost:read');
    const report = await this.prisma.damageReport.findUnique({
      where: { id: reportId },
      select: {
        id: true,
        number: true,
        status: true,
        assessedAt: true,
        assessedBy: { select: { id: true, fullName: true } },
        repairOrder: {
          select: {
            id: true,
            number: true,
            status: true,
            issuedAt: true,
            issuedBy: { select: { id: true, fullName: true } },
          },
        },
        items: {
          orderBy: { lineNo: 'asc' },
          select: {
            id: true,
            lineNo: true,
            description: true,
            component: { select: { id: true, code: true, name: true } },
            assessment: { select: assessmentSelect },
          },
        },
      },
    });
    if (!report) throw new NotFoundException(NOT_FOUND);

    // Ketersediaan stok terkini hanya relevan selama menunggu penerbitan.
    let stock: {
      warehouseId: string;
      parts: Array<{ part: PartBrief; required: Dec; available: Dec; enough: boolean }>;
    } | null = null;
    if (report.status === 'ASSESSED' || report.status === 'WAITING_PART') {
      const reqs = requirementsOf(report.items.flatMap((i) => (i.assessment ? [i.assessment] : [])));
      if (reqs.size > 0) {
        const warehouseId = await this.stock.resolveWarehouse();
        const balances = await this.prisma.stockBalance.findMany({
          where: { warehouseId, partId: { in: [...reqs.keys()] } },
          select: { partId: true, onHand: true, reserved: true },
        });
        const availableByPart = new Map(balances.map((b) => [b.partId, round4(b.onHand.minus(b.reserved))]));
        stock = {
          warehouseId,
          parts: [...reqs.values()].map((r) => {
            const available = availableByPart.get(r.part.id) ?? ZERO;
            return { part: r.part, required: r.required, available, enough: available.greaterThanOrEqualTo(r.required) };
          }),
        };
      }
    }

    return {
      ...report,
      items: report.items.map((i) => ({ ...i, assessment: i.assessment ? view(i.assessment, canCost) : null })),
      stock,
    };
  }

  // ---------------------------------------------------------------------
  // Analisis per item (hanya saat laporan CONFIRMED)
  // ---------------------------------------------------------------------
  async upsertItem(actor: AuthUser, reportId: string, itemId: string, dto: UpsertAssessmentDto) {
    const canCost = hasPermission(actor, 'part_cost:read');
    const replaces = dto.decision === 'GANTI_PART_BARU' || dto.decision === 'GANTI_PART_ALTERNATIF';

    const item = await this.prisma.damageReportItem.findFirst({
      where: { id: itemId, damageReportId: reportId },
      select: { id: true },
    });
    if (!item) throw new NotFoundException('Komponen rusak tidak ditemukan pada laporan ini');

    // Validasi part, snapshot ketersediaan, dan estimasi biaya part (dihitung sistem).
    let available: Dec | null = null;
    let estimatedPartCost: Dec | null = null;
    if (replaces) {
      const [part, original] = await Promise.all([
        this.prisma.part.findUnique({ where: { id: dto.partId! }, select: { id: true, isActive: true } }),
        dto.originalPartId
          ? this.prisma.part.findUnique({ where: { id: dto.originalPartId }, select: { id: true } })
          : Promise.resolve(null),
      ]);
      if (!part) throw new BadRequestException('Part tidak ditemukan');
      if (!part.isActive) throw new BadRequestException('Part tidak aktif');
      if (dto.decision === 'GANTI_PART_ALTERNATIF') {
        if (!original) throw new BadRequestException('Part asal tidak ditemukan');
        const link = await this.prisma.partAlternative.findUnique({
          where: { partId_alternativePartId: { partId: dto.originalPartId!, alternativePartId: dto.partId! } },
          select: { partId: true },
        });
        if (!link) throw new BadRequestException('Part yang dipilih bukan alternatif terdaftar dari part asal');
      }
      const warehouseId = await this.stock.resolveWarehouse();
      const bal = await this.prisma.stockBalance.findUnique({
        where: { partId_warehouseId: { partId: dto.partId!, warehouseId } },
        select: { onHand: true, reserved: true, avgCost: true },
      });
      available = bal ? round4(bal.onHand.minus(bal.reserved)) : ZERO;
      estimatedPartCost = bal ? round2(new Prisma.Decimal(dto.quantity!).times(bal.avgCost)) : null;
    }

    const data = {
      decision: dto.decision,
      reason: dto.reason,
      originalPartId: dto.decision === 'GANTI_PART_ALTERNATIF' ? dto.originalPartId! : null,
      partId: replaces ? dto.partId! : null,
      quantity: replaces ? new Prisma.Decimal(dto.quantity!) : null,
      availableAtAssessment: available,
      estimatedPartCost,
      assessedById: actor.id,
    };

    const saved = await this.prisma.$transaction(async (tx: Tx) => {
      // Menyentuh baris laporan dengan syarat status: mengunci laporan sampai transaksi selesai,
      // sehingga penyelesaian analisis yang bersamaan tidak dapat menyela.
      const guard = await tx.damageReport.updateMany({
        where: { id: reportId, status: 'CONFIRMED' },
        data: { updatedAt: new Date() },
      });
      if (guard.count !== 1) {
        const exists = await tx.damageReport.findUnique({ where: { id: reportId }, select: { id: true } });
        if (!exists) throw new NotFoundException(NOT_FOUND);
        throw new ConflictException('Analisis hanya dapat diisi saat laporan berstatus CONFIRMED');
      }
      return tx.damageAssessment.upsert({
        where: { damageReportItemId: itemId },
        create: { damageReportItemId: itemId, ...data },
        update: data,
        select: assessmentSelect,
      });
    });
    return view(saved, canCost);
  }

  // CONFIRMED -> ASSESSED. Seluruh komponen rusak harus sudah dianalisis dan minimal satu
  // memerlukan tindakan. Penyelesai analisis dicatat (dasar pemisahan tugas dengan penerbit).
  async finalize(actor: AuthUser, reportId: string) {
    await this.prisma.$transaction(async (tx: Tx) => {
      const report = await tx.damageReport.findUnique({
        where: { id: reportId },
        select: { status: true, items: { select: { assessment: { select: { decision: true } } } } },
      });
      if (!report) throw new NotFoundException(NOT_FOUND);
      if (report.status !== 'CONFIRMED' || !canTransition(report.status, 'ASSESSED')) {
        throw new ConflictException('Analisis hanya dapat diselesaikan saat laporan berstatus CONFIRMED');
      }
      const missing = report.items.filter((i) => !i.assessment).length;
      if (missing > 0) {
        throw new ConflictException(`Masih ada ${missing} komponen rusak yang belum dianalisis`);
      }
      if (report.items.every((i) => i.assessment!.decision === 'TIDAK_PERLU_TINDAKAN')) {
        throw new ConflictException(
          'Minimal satu komponen harus memerlukan tindakan. Penutupan laporan tanpa tindakan belum didukung',
        );
      }
      const res = await tx.damageReport.updateMany({
        where: { id: reportId, status: 'CONFIRMED' },
        data: { status: 'ASSESSED', assessedById: actor.id, assessedAt: new Date() },
      });
      if (res.count !== 1) throw new ConflictException('Analisis hanya dapat diselesaikan saat laporan berstatus CONFIRMED');
      await this.approvals.record(tx, {
        docType: 'DAMAGE_REPORT',
        docId: reportId,
        step: 'CHECK',
        action: 'DONE',
        actorId: actor.id,
        note: 'Analisis diselesaikan',
      });
    });
    return this.get(actor, reportId);
  }

  // ---------------------------------------------------------------------
  // Penerbitan Perintah Perbaikan (repair_order:issue)
  //  - Stok seluruh part cukup  : reservasi semua part + Perintah Perbaikan terbit, laporan APPROVED.
  //  - Ada part yang kurang     : TIDAK ada reservasi, laporan WAITING_PART, kekurangan dilaporkan.
  //  Dapat dipanggil ulang dari WAITING_PART setelah stok tersedia. Penerbit tidak boleh orang yang
  //  menyelesaikan analisis.
  // ---------------------------------------------------------------------
  async issue(actor: AuthUser, reportId: string) {
    type Shortage = { part: PartBrief; required: Dec; available: Dec; shortage: Dec };
    type Outcome = { outcome: 'ISSUED' } | { outcome: 'WAITING_PART'; shortages: Shortage[] };

    const result: Outcome = await this.prisma.$transaction(async (tx: Tx): Promise<Outcome> => {
      const report = await tx.damageReport.findUnique({
        where: { id: reportId },
        select: {
          status: true,
          assessedById: true,
          items: {
            select: {
              assessment: { select: { id: true, decision: true, quantity: true, part: partBrief } },
            },
          },
        },
      });
      if (!report) throw new NotFoundException(NOT_FOUND);
      if (report.status !== 'ASSESSED' && report.status !== 'WAITING_PART') {
        throw new ConflictException('Perintah Perbaikan hanya dapat diterbitkan saat laporan berstatus ASSESSED atau WAITING_PART');
      }
      if (report.assessedById === actor.id) {
        throw new ForbiddenException('Penerbit Perintah Perbaikan tidak boleh orang yang menyelesaikan analisis');
      }

      // Kunci laporan sampai transaksi selesai: dua penerbitan bersamaan tidak keduanya lolos.
      const lock = await tx.damageReport.updateMany({
        where: { id: reportId, status: { in: ['ASSESSED', 'WAITING_PART'] } },
        data: { updatedAt: new Date() },
      });
      if (lock.count !== 1) throw new ConflictException('Laporan sedang diproses atau statusnya sudah berubah');

      const assessments = report.items.flatMap((i) => (i.assessment ? [i.assessment] : []));
      const reqs = requirementsOf(assessments);
      const warehouseId = await this.stock.resolveWarehouse();

      // Urutan part tetap (kode id) agar dua transaksi tidak saling mengunci berlawanan arah.
      const partIds = [...reqs.keys()].sort();
      const shortages: Shortage[] = [];
      for (const partId of partIds) {
        const r = reqs.get(partId)!;
        const available = await this.stock.availableLocked(tx, partId, warehouseId);
        if (available.lessThan(r.required)) {
          shortages.push({ part: r.part, required: r.required, available, shortage: round4(r.required.minus(available)) });
        }
      }

      if (shortages.length > 0) {
        if (report.status === 'ASSESSED') {
          const res = await tx.damageReport.updateMany({
            where: { id: reportId, status: 'ASSESSED' },
            data: { status: 'WAITING_PART' },
          });
          if (res.count !== 1) throw new ConflictException('Status laporan sudah berubah');
        }
        return { outcome: 'WAITING_PART', shortages };
      }

      const number = await this.nextRepairOrderNumber(tx);
      const order = await tx.repairOrder.create({
        data: { number, damageReportId: reportId, issuedById: actor.id },
        select: { id: true },
      });
      for (const a of assessments) {
        if (!a.part || !a.quantity) continue;
        await this.stock.reserve(tx, { partId: a.part.id, warehouseId, quantity: a.quantity });
        await tx.stockReservation.create({
          data: {
            repairOrderId: order.id,
            damageAssessmentId: a.id,
            partId: a.part.id,
            warehouseId,
            quantity: a.quantity,
          },
        });
      }
      const res = await tx.damageReport.updateMany({
        where: { id: reportId, status: { in: ['ASSESSED', 'WAITING_PART'] } },
        data: { status: 'APPROVED' },
      });
      if (res.count !== 1) throw new ConflictException('Status laporan sudah berubah');
      await this.approvals.record(tx, {
        docType: 'DAMAGE_REPORT',
        docId: reportId,
        step: 'APPROVE',
        action: 'DONE',
        actorId: actor.id,
        note: `Perintah Perbaikan ${number} diterbitkan`,
      });
      return { outcome: 'ISSUED' };
    });

    const detail = await this.get(actor, reportId);
    return result.outcome === 'WAITING_PART'
      ? { outcome: result.outcome, shortages: result.shortages, ...detail }
      : { outcome: result.outcome, ...detail };
  }

  // Nomor RO/YYMM/NNNN (bulan WIB), aman untuk permintaan bersamaan (advisory lock per bulan + unique).
  private async nextRepairOrderNumber(tx: Tx): Promise<string> {
    const wib = new Date(Date.now() + 7 * 3_600_000);
    const prefix = `RO/${String(wib.getUTCFullYear()).slice(2)}${String(wib.getUTCMonth() + 1).padStart(2, '0')}/`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
    const last = await tx.repairOrder.findFirst({
      where: { number: { startsWith: prefix } },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    const seq = last ? Number.parseInt(last.number.slice(prefix.length), 10) + 1 : 1;
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }
}
