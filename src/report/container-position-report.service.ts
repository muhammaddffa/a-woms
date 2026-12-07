import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ContainerPositionReportQuery } from './dto/report.dto.js';
import { POSITION_DONE_CODE } from './report.constants.js';

export interface ContainerPositionRow {
  no: number;
  stuffing: string;
  plateNo: string;
  driverName: string;
  driverPhone: string;
  containerNo: string;
  sealNo: string;
  tare: number | null; // kilogram
  feet: string;
  bookingNo: string;
  destination: string;
  position: string;
  feetActual: string;
  invoiceNo: string; // modul invoice belum ada; dikosongkan
}

export interface ContainerPositionReport {
  customer: { id: string; code: string; name: string };
  reportDate: string; // 'DD Mon YYYY' menurut WIB
  rows: ContainerPositionRow[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Tanggal laporan menurut WIB (UTC+7), format seperti laporan lama: 02 Nov 2026.
export function formatReportDate(now: Date = new Date()): string {
  const d = new Date(now.getTime() + 7 * 3600_000);
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

@Injectable()
export class ContainerPositionReportService {
  constructor(private readonly prisma: PrismaService) {}

  // Laporan operasional untuk pabrik: tidak memuat biaya, tarif, atau data keuangan apa pun.
  async build(query: ContainerPositionReportQuery): Promise<ContainerPositionReport> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: query.customerId },
      select: { id: true, code: true, name: true },
    });
    if (!customer) throw new NotFoundException('Customer tidak ditemukan');

    if (query.workOrderId) {
      const wo = await this.prisma.workOrder.findFirst({
        where: { id: query.workOrderId, customerId: customer.id },
        select: { id: true },
      });
      if (!wo) throw new NotFoundException('Work Order tidak ditemukan pada customer ini');
    }

    const hideDone = !query.includeDone && !query.workOrderId;
    const items = await this.prisma.workOrderItem.findMany({
      where: {
        status: 'ACTIVE',
        workOrder: {
          customerId: customer.id,
          status: { not: 'CANCELLED' },
          ...(query.workOrderId ? { id: query.workOrderId } : {}),
        },
        ...(hideDone
          ? { OR: [{ currentPositionId: null }, { currentPosition: { code: { not: POSITION_DONE_CODE } } }] }
          : {}),
      },
      orderBy: [{ workOrder: { number: 'asc' } }, { lineNo: 'asc' }],
      select: {
        stuffingLocation: true,
        containerNo: true,
        sealNo: true,
        tare: true,
        containerSize: true,
        actualContainerSize: true,
        referenceNo: true,
        destination: true,
        vehicle: { select: { plateNo: true } },
        driver: { select: { name: true, phone: true } },
        currentPosition: { select: { name: true } },
      },
    });

    return {
      customer,
      reportDate: formatReportDate(),
      rows: items.map((it, i) => ({
        no: i + 1,
        stuffing: it.stuffingLocation ?? '',
        plateNo: it.vehicle?.plateNo ?? '',
        driverName: it.driver?.name ?? '',
        driverPhone: it.driver?.phone ?? '',
        containerNo: it.containerNo ?? '',
        sealNo: it.sealNo ?? '',
        tare: it.tare === null ? null : Number(it.tare),
        feet: it.containerSize ?? '',
        bookingNo: it.referenceNo ?? '',
        destination: it.destination ?? '',
        position: it.currentPosition?.name ?? '',
        feetActual: it.actualContainerSize ?? '',
        invoiceNo: '',
      })),
    };
  }
}
