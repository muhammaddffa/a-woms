import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, Perm } from '../common/utils/garage-adapter.js';
import { reasonSchema, type ReasonDto } from './dto/cash-advance.dto.js';
import { createPartPurchaseSchema, type CreatePartPurchaseDto } from './dto/part-purchase.dto.js';
import { PartPurchaseService } from './part-purchase.service.js';

// Cashbon pembelian part garasi. Permission khusus (purchase_request:advance) agar garasi tidak mendapat
// cash_advance:create (yang membuka pembuatan cashbon Work Order) maupun cash_advance:view (data uang semua).
// Langkah cek, setujui, bayar, verifikasi, dan LPJ memakai endpoint /cash-advances yang sudah ada.
@Controller('cash-advances/part-purchase')
export class PartPurchaseController {
  constructor(private readonly service: PartPurchaseService) {}

  @Post()
  @Perm('purchase_request:advance')
  create(
    @Actor() actor: AuthUser,
    @Body(new ZodValidationPipe(createPartPurchaseSchema)) dto: CreatePartPurchaseDto,
  ) {
    return this.service.create(actor, dto);
  }

  @Get(':id')
  @Perm('purchase_request:advance')
  get(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.get(actor, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Perm('purchase_request:advance')
  cancel(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(reasonSchema)) dto: ReasonDto,
  ) {
    return this.service.cancel(actor, id, dto.reason);
  }
}