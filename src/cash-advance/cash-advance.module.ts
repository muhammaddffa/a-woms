import { Module } from '@nestjs/common';
import { ApprovalModule } from '../approval/approval.module.js';
import { AttachmentModule } from '../attachment/attachment.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StockModule } from '../stock/stock.module.js';
import { WorkflowSettingModule } from '../workflow-setting/workflow-setting.module.js';
import { CashAdvanceReportService } from './cash-advance-report.service.js';
import { CashAdvanceController } from './cash-advance.controller.js';
import { CashAdvanceService } from './cash-advance.service.js';
import { PartPurchaseController } from './part-purchase.controller.js';
import { PartPurchaseService } from './part-purchase.service.js';
import { PartReceiptController } from './part-receipt.controller.js';
import { PartReceiptService } from './part-receipt.service.js';

@Module({
  imports: [
    PrismaModule,
    ApprovalModule,
    WorkflowSettingModule,
    AttachmentModule,
    StockModule,
  ],
  controllers: [
    CashAdvanceController,
    PartPurchaseController,
    PartReceiptController,
  ],
  providers: [
    CashAdvanceService,
    CashAdvanceReportService,
    PartPurchaseService,
    PartReceiptService,
  ],
  exports: [CashAdvanceService],
})
export class CashAdvanceModule {}
