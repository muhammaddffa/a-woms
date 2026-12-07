import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StockModule } from '../stock/stock.module.js';
import { GarageReportController } from './garage-report.controller.js';
import { GarageReportService } from './garage-report.service.js';

// StockModule harus meng-export StockService. Daftarkan GarageReportModule di app.module.ts.
@Module({
  imports: [PrismaModule, StockModule],
  controllers: [GarageReportController],
  providers: [GarageReportService],
})
export class GarageReportModule {}
