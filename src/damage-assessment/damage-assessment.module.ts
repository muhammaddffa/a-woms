import { Module } from '@nestjs/common';
import { ApprovalModule } from '../approval/approval.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StockModule } from '../stock/stock.module.js';
import { DamageAssessmentController } from './damage-assessment.controller.js';
import { DamageAssessmentService } from './damage-assessment.service.js';

// StockModule meng-export StockService; ApprovalModule meng-export ApprovalService.
@Module({
  imports: [PrismaModule, StockModule, ApprovalModule],
  controllers: [DamageAssessmentController],
  providers: [DamageAssessmentService],
})
export class DamageAssessmentModule {}
