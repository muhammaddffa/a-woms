import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perm, parseWith } from '../common/utils/garage-adapter.js';
import { boolQuery } from '../common/utils/garage-schemas.js';
import {
  CreateVehicleComponentDto,
  UpdateVehicleComponentDto,
  createVehicleComponentSchema,
  updateVehicleComponentSchema,
} from './dto/vehicle-component.dto.js';
import { VehicleComponentService } from './vehicle-component.service.js';

@Controller('vehicle-components')
export class VehicleComponentController {
  constructor(private readonly service: VehicleComponentService) {}

  @Get()
  @Perm('vehicle_component:read')
  list(@Query('includeInactive') includeInactive?: string) {
    const inc = includeInactive ? parseWith<boolean>(boolQuery, includeInactive) : false;
    return this.service.list(inc);
  }

  @Post()
  @Perm('vehicle_component:manage')
  create(@Body() body: unknown) {
    return this.service.create(parseWith<CreateVehicleComponentDto>(createVehicleComponentSchema, body));
  }

  @Patch(':id')
  @Perm('vehicle_component:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.service.update(id, parseWith<UpdateVehicleComponentDto>(updateVehicleComponentSchema, body));
  }
}
