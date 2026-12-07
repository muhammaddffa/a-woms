-- CreateEnum
CREATE TYPE "DamageInspectionResult" AS ENUM ('CONFIRMED', 'NOT_PROVEN');

-- AlterEnum
ALTER TYPE "ApprovalDocType" ADD VALUE 'DAMAGE_REPORT';

-- CreateTable
CREATE TABLE "damage_inspections" (
    "id" UUID NOT NULL,
    "damage_report_id" UUID NOT NULL,
    "inspector_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inspected_at" TIMESTAMPTZ(6),
    "findings" TEXT,
    "result" "DamageInspectionResult",

    CONSTRAINT "damage_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "damage_inspections_damage_report_id_key" ON "damage_inspections"("damage_report_id");

-- CreateIndex
CREATE INDEX "damage_inspections_inspector_id_started_at_idx" ON "damage_inspections"("inspector_id", "started_at");

-- AddForeignKey
ALTER TABLE "damage_inspections" ADD CONSTRAINT "damage_inspections_damage_report_id_fkey" FOREIGN KEY ("damage_report_id") REFERENCES "damage_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_inspections" ADD CONSTRAINT "damage_inspections_inspector_id_fkey" FOREIGN KEY ("inspector_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
