import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perm, parseWith } from '../common/utils/garage-adapter.js';
import {
  AddAlternativeDto,
  CreatePartDto,
  ListPartQuery,
  UpdatePartDto,
  addAlternativeSchema,
  createPartSchema,
  listPartQuerySchema,
  updatePartSchema,
} from './dto/part.dto.js';
import { PartService } from './part.service.js';

@Controller('parts')
export class PartController {
  constructor(private readonly service: PartService) {}

  @Get()
  @Perm('part:read')
  list(@Query() query: unknown) {
    return this.service.list(parseWith<ListPartQuery>(listPartQuerySchema, query));
  }

  @Get(':id')
  @Perm('part:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }

  @Post()
  @Perm('part:manage')
  create(@Body() body: unknown) {
    return this.service.create(parseWith<CreatePartDto>(createPartSchema, body));
  }

  @Patch(':id')
  @Perm('part:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.service.update(id, parseWith<UpdatePartDto>(updatePartSchema, body));
  }

  @Post(':id/alternatives')
  @Perm('part:manage')
  addAlternative(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.service.addAlternative(id, parseWith<AddAlternativeDto>(addAlternativeSchema, body));
  }

  @Delete(':id/alternatives/:alternativePartId')
  @Perm('part:manage')
  removeAlternative(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('alternativePartId', ParseUUIDPipe) alternativePartId: string,
  ) {
    return this.service.removeAlternative(id, alternativePartId);
  }
}
