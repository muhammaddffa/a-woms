import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth.types.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Actor, Perm } from '../common/utils/garage-adapter.js';
import { DamageReportService } from './damage-report.service.js';
import {
  cancelDamageReportSchema,
  concludeInspectionSchema,
  createDamageReportSchema,
  listDamageReportsQuerySchema,
  updateDamageReportSchema,
  type CancelDamageReportDto,
  type ConcludeInspectionDto,
  type CreateDamageReportDto,
  type ListDamageReportsQuery,
  type UpdateDamageReportDto,
} from './dto/damage-report.dto.js';

// Aksi menulis oleh pelapor: damage_report:create (hanya atas laporannya sendiri, dijaga di service).
// Aksi pemeriksaan: damage_report:inspect (garasi).
// Aksi membaca: damage_report:read (semua) atau damage_report:read_own (milik sendiri);
// syarat "salah satu dari" itu diperiksa di service (lihat DamageReportService.visibility).
@Controller('damage-reports')
export class DamageReportController {
  constructor(private readonly service: DamageReportService) {}

  @Post()
  @Perm('damage_report:create')
  create(
    @Actor() actor: AuthUser,
    @Body(new ZodValidationPipe(createDamageReportSchema))
    dto: CreateDamageReportDto,
  ) {
    return this.service.create(actor, dto);
  }

  @Get()
  list(
    @Actor() actor: AuthUser,
    @Query(new ZodValidationPipe(listDamageReportsQuerySchema))
    query: ListDamageReportsQuery,
  ) {
    return this.service.list(actor, query);
  }

  @Get(':id')
  findOne(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.findOne(actor, id);
  }

  @Patch(':id')
  @Perm('damage_report:create')
  update(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(updateDamageReportSchema))
    dto: UpdateDamageReportDto,
  ) {
    return this.service.update(actor, id, dto);
  }

  // Aksi perpindahan status pada dokumen yang sudah ada (bukan membuat sumber daya baru),
  // jadi 200 OK, bukan 201 bawaan NestJS untuk POST.
  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @Perm('damage_report:create')
  submit(@Actor() actor: AuthUser, @Param('id', ParseIdPipe) id: string) {
    return this.service.submit(actor, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Perm('damage_report:create')
  cancel(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(cancelDamageReportSchema))
    dto: CancelDamageReportDto,
  ) {
    return this.service.cancel(actor, id, dto.reason);
  }

  // Unggah foto laporan: POST /attachments (ownerType=DAMAGE_REPORT, kind=PHOTO), hanya saat DRAFT.
  @Get(':id/attachments')
  listAttachments(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
  ) {
    return this.service.listAttachments(actor, id);
  }

  @Get(':id/attachments/:attachmentId/file')
  async file(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Param('attachmentId', ParseIdPipe) attachmentId: string,
  ) {
    const f = await this.service.openAttachment(actor, id, attachmentId);
    return new StreamableFile(f.stream, {
      type: f.mimeType,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
    });
  }

  // ----- P2: pemeriksaan lapangan -----

  @Post(':id/inspection/start')
  @HttpCode(HttpStatus.OK)
  @Perm('damage_report:inspect')
  startInspection(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
  ) {
    return this.service.startInspection(actor, id);
  }

  @Post(':id/inspection/conclude')
  @HttpCode(HttpStatus.OK)
  @Perm('damage_report:inspect')
  concludeInspection(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Body(new ZodValidationPipe(concludeInspectionSchema))
    dto: ConcludeInspectionDto,
  ) {
    return this.service.concludeInspection(actor, id, dto);
  }

  // Unggah foto pemeriksaan: POST /attachments (ownerType=DAMAGE_INSPECTION, ownerId = id pemeriksaan
  // pada field `inspection.id` di detail laporan, kind=PHOTO), hanya oleh pemeriksa selama INSPECTING.
  @Get(':id/inspection/attachments')
  listInspectionAttachments(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
  ) {
    return this.service.listInspectionAttachments(actor, id);
  }

  @Get(':id/inspection/attachments/:attachmentId/file')
  async inspectionFile(
    @Actor() actor: AuthUser,
    @Param('id', ParseIdPipe) id: string,
    @Param('attachmentId', ParseIdPipe) attachmentId: string,
  ) {
    const f = await this.service.openInspectionAttachment(
      actor,
      id,
      attachmentId,
    );
    return new StreamableFile(f.stream, {
      type: f.mimeType,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
    });
  }
}
