import { Module } from '@nestjs/common';
import { ApprovalModule } from '../approval/approval.module.js';
import { AttachmentModule } from '../attachment/attachment.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DamageReportController } from './damage-report.controller.js';
import { DamageReportService } from './damage-report.service.js';

// Catatan: AttachmentModule harus meng-export AttachmentService dan ApprovalModule meng-export ApprovalService.
@Module({
  imports: [PrismaModule, AttachmentModule, ApprovalModule],
  controllers: [DamageReportController],
  providers: [DamageReportService],
})
export class DamageReportModule {}