-- CreateEnum
CREATE TYPE "DamageUrgency" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "DamageReportStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'INSPECTING', 'CONFIRMED', 'ASSESSED', 'WAITING_PART', 'APPROVED', 'IN_REPAIR', 'DONE', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AttachmentOwnerType" ADD VALUE 'DAMAGE_REPORT';

-- CreateTable
CREATE TABLE "damage_reports" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "reported_by" UUID NOT NULL,
    "driver_id" UUID,
    "urgency" "DamageUrgency" NOT NULL DEFAULT 'MEDIUM',
    "odometer_km" INTEGER,
    "location" TEXT,
    "description" TEXT,
    "status" "DamageReportStatus" NOT NULL DEFAULT 'DRAFT',
    "cancel_reason" TEXT,
    "submitted_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "damage_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "damage_report_items" (
    "id" UUID NOT NULL,
    "damage_report_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "component_id" UUID NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "damage_report_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "damage_reports_number_key" ON "damage_reports"("number");

-- CreateIndex
CREATE INDEX "damage_reports_vehicle_id_created_at_idx" ON "damage_reports"("vehicle_id", "created_at");

-- CreateIndex
CREATE INDEX "damage_reports_reported_by_status_idx" ON "damage_reports"("reported_by", "status");

-- CreateIndex
CREATE INDEX "damage_reports_status_created_at_idx" ON "damage_reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "damage_report_items_component_id_idx" ON "damage_report_items"("component_id");

-- CreateIndex
CREATE UNIQUE INDEX "damage_report_items_damage_report_id_line_no_key" ON "damage_report_items"("damage_report_id", "line_no");

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_reported_by_fkey" FOREIGN KEY ("reported_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_report_items" ADD CONSTRAINT "damage_report_items_damage_report_id_fkey" FOREIGN KEY ("damage_report_id") REFERENCES "damage_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_report_items" ADD CONSTRAINT "damage_report_items_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "vehicle_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
