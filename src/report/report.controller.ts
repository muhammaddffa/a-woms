import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import { PERMISSIONS } from '../common/constants/permission.constant.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ContainerPositionReportService } from './container-position-report.service.js';
import { buildContainerPositionWorkbook } from './container-position-report.xlsx.js';
import {
  containerPositionReportQuerySchema,
  type ContainerPositionReportQuery,
} from './dto/report.dto.js';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Controller('reports')
export class ReportController {
  constructor(private readonly containerReport: ContainerPositionReportService) {}

  // format=json untuk tampilan layar, format=xlsx untuk dikirim ke pabrik.
  // Berkas dikirim lewat @Res() agar tidak melewati interceptor serialisasi global.
  @Get('container-positions')
  @Permissions(PERMISSIONS.REPORT_VIEW.code)
  async containerPositions(
    @Query(new ZodValidationPipe(containerPositionReportQuerySchema)) query: ContainerPositionReportQuery,
    @Res() res: Response,
  ) {
    const report = await this.containerReport.build(query);
    if (query.format === 'json') {
      res.json(report);
      return;
    }
    const buffer = await buildContainerPositionWorkbook(report);
    const safeCode = report.customer.code.replace(/[^A-Za-z0-9_-]/g, '-');
    const stamp = report.reportDate.replace(/ /g, '');
    res
      .status(200)
      .set({
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="posisi-container-${safeCode}-${stamp}.xlsx"`,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store',
      })
      .send(buffer);
  }
}
