import { Controller, Get, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { PERMISSIONS } from '../common/constants/permission.constant.js';
import { lookupQuerySchema, type LookupQuery } from '../common/dto/lookup-query.dto.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, assertAnyPermission } from '../common/utils/garage-adapter.js';
import { VehicleService } from './vehicle.service.js';

@Controller('vehicles')
export class VehicleController {
  constructor(private readonly vehicleService: VehicleService) {}

  // Boleh untuk pemegang work_order:view (alur WO) ATAU vehicle:read (garasi dan driver).
  @Get()
  list(
    @Actor() actor: AuthUser,
    @Query(new ZodValidationPipe(lookupQuerySchema)) query: LookupQuery,
  ) {
    assertAnyPermission(actor, [PERMISSIONS.WORK_ORDER_VIEW.code, 'vehicle:read']);
    return this.vehicleService.list(query);
  }
}