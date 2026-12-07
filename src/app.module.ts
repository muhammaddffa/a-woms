import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
// import { AppController } from './app.controller.js';
// import { AppService } from './app.service.js';
import { ApprovalModule } from './approval/approval.module.js';
import { BillableChargeModule } from './billable-charge/billable-charge.module.js';
import { PlannedCostModule } from './planned-cost/planned-cost.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from './auth/guards/permissions.guard.js';
import { DecimalSerializerInterceptor } from './common/interceptors/decimal-serializer.interceptor.js';
import { validateEnv } from './config/env.config.js';
import { CashAccountModule } from './cash-account/cash-account.module.js';
import { ChargeTypeModule } from './charge-type/charge-type.module.js';
import { CustomerModule } from './customer/customer.module.js';
import { DriverModule } from './driver/driver.module.js';
import { VehicleModule } from './vehicle/vehicle.module.js';
import { WorkOrderModule } from './work-order/work-order.module.js';
import { WorkOrderItemModule } from './work-order-item/work-order-item.module.js';
import { PermissionModule } from './permission/permission.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RoleModule } from './role/role.module.js';
import { UserModule } from './user/user.module.js';
import { CashAdvanceModule } from './cash-advance/cash-advance.module.js';
import { WorkflowSettingModule } from './workflow-setting/workflow-setting.module.js';
import { AdvanceReturnModule } from './advance-return/advance-return.module.js';
import { ContainerPositionModule } from './container-position/container-position.module.js';
import { ReportModule } from './report/report.module.js';
import { PartModule } from './part/part.module.js';
import { VehicleComponentModule } from './vehicle-component/vehicle-component.module.js';
import { StockModule } from './stock/stock.module.js';
import { WarehouseModule } from './warehouse/warehouse.module.js';
import { DamageReportModule } from './damage-report/damage-report.module.js';
import { DamageAssessmentModule } from './damage-assessment/damage-assessment.module.js';
import { RepairOrderModule } from './repair/repair-order.module.js';
import { PurchaseRequestModule } from './Purchase/purchase-request.module.js';
import { GarageReportModule } from './garage-report/garage-report.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    PrismaModule,
    AuthModule,
    UserModule,
    RoleModule,
    PermissionModule,
    CashAccountModule,
    ChargeTypeModule,
    CustomerModule,
    DriverModule,
    VehicleModule,
    WorkOrderModule,
    WorkOrderItemModule,
    ApprovalModule,
    BillableChargeModule,
    PlannedCostModule,
    CashAdvanceModule,
    WorkflowSettingModule,
    AdvanceReturnModule,
    ContainerPositionModule,
    ReportModule,
    // Modul garasi (Step 7a)
    PartModule,
    VehicleComponentModule,
    StockModule,
    WarehouseModule,
    DamageReportModule,
    DamageAssessmentModule, // Step 7b: penilaian kerusakan
    RepairOrderModule, // Step 7e: pelaksanaan perintah perbaikan
    PurchaseRequestModule, // Step 7f: permintaan pembelian part
    GarageReportModule, // Step 7g: laporan garasi
  ],
  // controllers: [AppController],
  providers: [
    // AppService,
    // Urutan penting: batasi laju -> wajib login -> cek permission.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    // Decimal -> angka biasa di semua respons.
    { provide: APP_INTERCEPTOR, useClass: DecimalSerializerInterceptor },
  ],
})
export class AppModule {}