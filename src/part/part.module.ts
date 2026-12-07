import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PartController } from './part.controller.js';
import { PartService } from './part.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [PartController],
  providers: [PartService],
  exports: [PartService],
})
export class PartModule {}
