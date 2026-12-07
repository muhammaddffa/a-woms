import { Module } from '@nestjs/common';
import { ContainerPositionReportService } from './container-position-report.service.js';
import { ReportController } from './report.controller.js';

@Module({
  controllers: [ReportController],
  providers: [ContainerPositionReportService],
})
export class ReportModule {}
