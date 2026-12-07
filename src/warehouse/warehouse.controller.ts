import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Perm, parseWith } from '../common/utils/garage-adapter.js';
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  createWarehouseSchema,
  updateWarehouseSchema,
} from './dto/warehouse.dto.js';
import { WarehouseService } from './warehouse.service.js';

@Controller('warehouses')
export class WarehouseController {
  constructor(private readonly service: WarehouseService) {}

  @Get()
  @Perm('warehouse:read')
  list() {
    return this.service.list();
  }

  @Post()
  @Perm('warehouse:manage')
  create(@Body() body: unknown) {
    return this.service.create(parseWith<CreateWarehouseDto>(createWarehouseSchema, body));
  }

  @Patch(':id')
  @Perm('warehouse:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.service.update(id, parseWith<UpdateWarehouseDto>(updateWarehouseSchema, body));
  }
}
