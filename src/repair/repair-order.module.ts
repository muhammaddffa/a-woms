import { Module } from '@nestjs/common';
import { ApprovalModule } from '../approval/approval.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StockModule } from '../stock/stock.module.js';
import { RepairOrderController } from './repair-order.controller.js';
import { RepairOrderService } from './repair-order.service.js';

@Module({
  imports: [PrismaModule, StockModule, ApprovalModule],
  controllers: [RepairOrderController],
  providers: [RepairOrderService],
})
export class RepairOrderModule {}