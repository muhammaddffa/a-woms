import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, Perm } from '../common/utils/garage-adapter.js';
import {
  confirmReceiptSchema,
  type ConfirmReceiptDto,
} from './dto/part-receipt.dto.js';
import { PartReceiptService } from './part-receipt.service.js';

// Konfirmasi penerimaan fisik barang cashbon pembelian part (Step 7f-3).
@Controller('cash-advances/part-purchase')
export class PartReceiptController {
  constructor(private readonly service: PartReceiptService) {}

  // Dideklarasikan sebelum ':id/receipt'. Daftar cashbon yang menunggu konfirmasi penerimaan (tanpa nilai uang).
  @Get('receipts/pending')
  @Perm('purchase_receipt:confirm')
  listPending(@Actor() actor: AuthUser) {
    return this.service.listPending(actor);
  }

  @Get(':id/receipt')
  @Perm('purchase_receipt:confirm')
  get(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.get(actor, id);
  }

  @Put(':id/receipt')
  @Perm('purchase_receipt:confirm')
  put(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(confirmReceiptSchema)) dto: ConfirmReceiptDto,
  ) {
    return this.service.put(actor, id, dto);
  }
}
