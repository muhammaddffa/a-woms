import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, Perm, parseWith } from '../common/utils/garage-adapter.js';
import {
  cancelPurchaseRequestSchema,
  createPurchaseRequestSchema,
  listPurchaseRequestQuerySchema,
  pricingSchema,
  updatePurchaseRequestSchema,
  type CancelPurchaseRequestDto,
  type CreatePurchaseRequestDto,
  type ListPurchaseRequestQuery,
  type PricingDto,
  type UpdatePurchaseRequestDto,
} from './dto/purchase-request.dto.js';
import { PurchaseRequestService } from './purchase-request.service.js';

// Permintaan Pembelian part garasi (Step 7f-1). Tanpa uang: hanya kebutuhan dan estimasi harga.
// Harga dibuang dari respons bagi pengguna tanpa part_cost:read.
@Controller('purchase-requests')
export class PurchaseRequestController {
  constructor(private readonly service: PurchaseRequestService) {}

  // Harus dideklarasikan sebelum ':id'.
  @Get('suggestions')
  @Perm('purchase_request:read')
  suggestions() {
    return this.service.suggestions();
  }

  @Get()
  @Perm('purchase_request:read')
  list(@Actor() actor: AuthUser, @Query() query: unknown) {
    return this.service.list(
      actor,
      parseWith<ListPurchaseRequestQuery>(
        listPurchaseRequestQuerySchema,
        query,
      ),
    );
  }

  @Get(':id')
  @Perm('purchase_request:read')
  get(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.get(actor, id);
  }

  @Post()
  @Perm('purchase_request:create')
  create(
    @Actor() actor: AuthUser,
    @Body(new ZodValidationPipe(createPurchaseRequestSchema))
    dto: CreatePurchaseRequestDto,
  ) {
    return this.service.create(actor, dto);
  }

  @Patch(':id')
  @Perm('purchase_request:create')
  update(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(updatePurchaseRequestSchema))
    dto: UpdatePurchaseRequestDto,
  ) {
    return this.service.update(actor, id, dto);
  }

  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @Perm('purchase_request:create')
  submit(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.submit(actor, id);
  }

  // Keuangan mengisi estimasi harga satuan seluruh baris (SUBMITTED -> PRICED; dapat diisi ulang saat PRICED).
  @Put(':id/pricing')
  @Perm('purchase_request:price', 'part_cost:read')
  price(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(pricingSchema)) dto: PricingDto,
  ) {
    return this.service.price(actor, id, dto);
  }

  // Pembuat atau pemegang purchase_request:price.
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Perm('purchase_request:read')
  cancel(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(cancelPurchaseRequestSchema))
    dto: CancelPurchaseRequestDto,
  ) {
    return this.service.cancel(actor, id, dto);
  }
}
