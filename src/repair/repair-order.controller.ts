import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, Perm } from '../common/utils/garage-adapter.js';
import {
  cancelSchema,
  completeSchema,
  recordPartSchema,
  type CancelDto,
  type CompleteDto,
  type RecordPartDto,
} from './dto/repair-order.dto.js';
import { RepairOrderService } from './repair-order.service.js';

// Pelaksanaan Perintah Perbaikan (Step 7e). Rute diawali damage-reports/:id/repair-order, sejalan
// dengan penerbitan di modul damage-assessment. Harga part dibuang dari respons tanpa part_cost:read.
@Controller('damage-reports')
export class RepairOrderController {
  constructor(private readonly service: RepairOrderService) {}

  @Get(':id/repair-order')
  @Perm('damage_report:read')
  get(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.get(actor, id);
  }

  // APPROVED -> IN_REPAIR
  @Post(':id/repair-order/start')
  @HttpCode(HttpStatus.OK)
  @Perm('repair_order:execute')
  start(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.start(actor, id);
  }

  // Mencatat pemakaian part (stok keluar, reservasi berkurang).
  @Post(':id/repair-order/parts')
  @HttpCode(HttpStatus.CREATED)
  @Perm('repair_order:execute')
  recordPart(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(recordPartSchema)) dto: RecordPartDto,
  ) {
    return this.service.recordPart(actor, id, dto);
  }

  // IN_REPAIR -> DONE (penutup tidak boleh penerbit; sisa reservasi dilepas).
  @Post(':id/repair-order/complete')
  @HttpCode(HttpStatus.OK)
  @Perm('repair_order:execute')
  complete(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(completeSchema)) dto: CompleteDto,
  ) {
    return this.service.complete(actor, id, dto);
  }

  // APPROVED -> CANCELLED (hanya sebelum dimulai; semua reservasi dilepas).
  @Post(':id/repair-order/cancel')
  @HttpCode(HttpStatus.OK)
  @Perm('repair_order:issue')
  cancel(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(cancelSchema)) dto: CancelDto,
  ) {
    return this.service.cancel(actor, id, dto);
  }
}
