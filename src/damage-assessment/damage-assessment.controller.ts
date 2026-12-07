import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, Perm } from '../common/utils/garage-adapter.js';
import { DamageAssessmentService } from './damage-assessment.service.js';
import { upsertAssessmentSchema, type UpsertAssessmentDto } from './dto/damage-assessment.dto.js';

// Analisis dan Perintah Perbaikan adalah data internal garasi: pembacaan memerlukan
// damage_report:read (driver pelapor tidak melihatnya). Harga (estimasi biaya part) dibuang dari
// respons bila pengguna tanpa part_cost:read.
@Controller('damage-reports')
export class DamageAssessmentController {
  constructor(private readonly service: DamageAssessmentService) {}

  @Get(':id/assessment')
  @Perm('damage_report:read')
  get(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.get(actor, id);
  }

  // Mengisi atau mengganti analisis satu komponen rusak (hanya saat laporan CONFIRMED).
  @Put(':id/assessment/items/:itemId')
  @Perm('damage_assessment:create')
  upsertItem(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Param('itemId', ParseIdPipe) itemId: string,
    @Body(new ZodValidationPipe(upsertAssessmentSchema)) dto: UpsertAssessmentDto,
  ) {
    return this.service.upsertItem(actor, id, itemId, dto);
  }

  // CONFIRMED -> ASSESSED.
  @Post(':id/assessment/finalize')
  @HttpCode(HttpStatus.OK)
  @Perm('damage_assessment:create')
  finalize(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.finalize(actor, id);
  }

  // ASSESSED atau WAITING_PART -> APPROVED (stok cukup) atau WAITING_PART (stok kurang).
  // Keduanya 200; hasilnya ada pada field `outcome`.
  @Post(':id/repair-order/issue')
  @HttpCode(HttpStatus.OK)
  @Perm('repair_order:issue')
  issue(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.issue(actor, id);
  }
}
