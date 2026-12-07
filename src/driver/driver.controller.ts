import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import type { AuthUser } from '../auth/types/auth.types.js';
import { PERMISSIONS } from '../common/constants/permission.constant.js';
import { lookupQuerySchema, type LookupQuery } from '../common/dto/lookup-query.dto.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, assertAnyPermission } from '../common/utils/garage-adapter.js';
import { linkDriverUserSchema, type LinkDriverUserDto } from './dto/driver.dto.js';
import { DriverService } from './driver.service.js';

@Controller('drivers')
export class DriverController {
  constructor(private readonly driverService: DriverService) {}

  // Boleh untuk pemegang work_order:view (alur WO) ATAU driver:read (garasi).
  @Get()
  list(
    @Actor() actor: AuthUser,
    @Query(new ZodValidationPipe(lookupQuerySchema)) query: LookupQuery,
  ) {
    assertAnyPermission(actor, [PERMISSIONS.WORK_ORDER_VIEW.code, 'driver:read']);
    return this.driverService.list(query);
  }


  @Get('me/vehicle')
myVehicle(@Actor() actor: AuthUser) {
  assertAnyPermission(actor, ['vehicle:read']);
  return this.driverService.getAssignedVehicle(actor.id);
}

  // Tautkan driver ke akun User (userId null = lepas tautan).
  @Patch(':id/user')
  @Permissions(PERMISSIONS.MASTER_MANAGE.code)
  linkUser(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(linkDriverUserSchema)) dto: LinkDriverUserDto,
  ) {
    return this.driverService.linkUser(actor.id, id, dto.userId);
  }
}