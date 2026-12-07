import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { VehicleComponentController } from './vehicle-component.controller.js';
import { VehicleComponentService } from './vehicle-component.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [VehicleComponentController],
  providers: [VehicleComponentService],
  exports: [VehicleComponentService],
})
export class VehicleComponentModule {}
