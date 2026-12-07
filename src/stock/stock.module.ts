import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StockSnapshotService } from './stock-snapshot.service.js';
import { StockController } from './stock.controller.js';
import { StockService } from './stock.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [StockController],
  providers: [StockService, StockSnapshotService],
  exports: [StockService], // dipakai modul lanjutan: penerimaan pembelian, perintah perbaikan, opname
})
export class StockModule {}
