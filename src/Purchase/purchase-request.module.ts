import { Module } from '@nestjs/common';
import { ApprovalModule } from '../approval/approval.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StockModule } from '../stock/stock.module.js';
import { PurchaseRequestController } from './purchase-request.controller.js';
import { PurchaseRequestService } from './purchase-request.service.js';

@Module({
  imports: [PrismaModule, StockModule, ApprovalModule],
  controllers: [PurchaseRequestController],
  providers: [PurchaseRequestService],
  exports: [PurchaseRequestService], // dipakai 7f-2 (cashbon PART_PURCHASE) dan 7f-3 (penerimaan)
})
export class PurchaseRequestModule {}