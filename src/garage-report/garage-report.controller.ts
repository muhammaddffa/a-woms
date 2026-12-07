import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Perm } from '../common/utils/garage-adapter.js';
import {
  summaryQuerySchema,
  transactionsQuerySchema,
  type SummaryQuery,
  type TransactionsQuery,
} from './dto/garage-report.dto.js';
import { GarageReportService } from './garage-report.service.js';
import { buildGarageWorkbook } from './garage-report.xlsx.js';

// Harga/nilai uang wajib part_cost:read (logika AND). Jika Perm hanya menerima satu kode,
// ganti dengan dua dekorator atau sesuaikan adapter.
@Controller('reports/garage')
export class GarageReportController {
  constructor(private readonly service: GarageReportService) {}

  @Get('summary')
  @Perm('garage_report:read', 'part_cost:read')
  summary(@Query(new ZodValidationPipe(summaryQuerySchema)) q: SummaryQuery) {
    return this.service.summary(q);
  }

  @Get('low-stock')
  @Perm('garage_report:read', 'part_cost:read')
  lowStock() {
    return this.service.lowStock();
  }

  @Get('transactions')
  @Perm('garage_report:read', 'part_cost:read')
  async transactions(
    @Query(new ZodValidationPipe(transactionsQuerySchema)) q: TransactionsQuery,
  ) {
    if (q.format !== 'xlsx') return this.service.transactions(q);

    const [tx, totals] = await Promise.all([
      this.service.transactions(q, true),
      this.service.periodTotals(q),
    ]);
    const buf = await buildGarageWorkbook({
      rows: tx.items,
      totalRows: tx.total,
      truncated: tx.truncated,
      totals,
      from: q.from,
      to: q.to,
      type: q.type,
      source: q.source,
    });
    const kind = q.type
      ? { IN: 'masuk', OUT: 'keluar', ADJUST: 'penyesuaian' }[q.type]
      : 'semua';
    return new StreamableFile(buf, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="laporan-garasi-${kind}-${q.from}_${q.to}.xlsx"`,
    });
  }
}
