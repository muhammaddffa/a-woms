-- CreateEnum
CREATE TYPE "AssessmentDecision" AS ENUM ('PERBAIKI', 'GANTI_PART_BARU', 'GANTI_PART_ALTERNATIF', 'TIDAK_PERLU_TINDAKAN');

-- CreateEnum
CREATE TYPE "RepairOrderStatus" AS ENUM ('ISSUED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CONSUMED', 'RELEASED');

-- AlterTable
ALTER TABLE "damage_reports" ADD COLUMN     "assessed_at" TIMESTAMPTZ(6),
ADD COLUMN     "assessed_by" UUID;

-- CreateTable
CREATE TABLE "damage_assessments" (
    "id" UUID NOT NULL,
    "damage_report_item_id" UUID NOT NULL,
    "decision" "AssessmentDecision" NOT NULL,
    "reason" TEXT NOT NULL,
    "original_part_id" UUID,
    "part_id" UUID,
    "quantity" DECIMAL(18,4),
    "available_at_assessment" DECIMAL(18,4),
    "estimated_part_cost" DECIMAL(18,2),
    "assessed_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "damage_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repair_orders" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "damage_report_id" UUID NOT NULL,
    "status" "RepairOrderStatus" NOT NULL DEFAULT 'ISSUED',
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "repair_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" UUID NOT NULL,
    "repair_order_id" UUID NOT NULL,
    "damage_assessment_id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "damage_assessments_damage_report_item_id_key" ON "damage_assessments"("damage_report_item_id");

-- CreateIndex
CREATE INDEX "damage_assessments_part_id_idx" ON "damage_assessments"("part_id");

-- CreateIndex
CREATE UNIQUE INDEX "repair_orders_number_key" ON "repair_orders"("number");

-- CreateIndex
CREATE UNIQUE INDEX "repair_orders_damage_report_id_key" ON "repair_orders"("damage_report_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_reservations_damage_assessment_id_key" ON "stock_reservations"("damage_assessment_id");

-- CreateIndex
CREATE INDEX "stock_reservations_part_id_warehouse_id_status_idx" ON "stock_reservations"("part_id", "warehouse_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_repair_order_id_idx" ON "stock_reservations"("repair_order_id");

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_assessed_by_fkey" FOREIGN KEY ("assessed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_assessments" ADD CONSTRAINT "damage_assessments_damage_report_item_id_fkey" FOREIGN KEY ("damage_report_item_id") REFERENCES "damage_report_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_assessments" ADD CONSTRAINT "damage_assessments_original_part_id_fkey" FOREIGN KEY ("original_part_id") REFERENCES "parts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_assessments" ADD CONSTRAINT "damage_assessments_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_assessments" ADD CONSTRAINT "damage_assessments_assessed_by_fkey" FOREIGN KEY ("assessed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_orders" ADD CONSTRAINT "repair_orders_damage_report_id_fkey" FOREIGN KEY ("damage_report_id") REFERENCES "damage_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_orders" ADD CONSTRAINT "repair_orders_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_repair_order_id_fkey" FOREIGN KEY ("repair_order_id") REFERENCES "repair_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_damage_assessment_id_fkey" FOREIGN KEY ("damage_assessment_id") REFERENCES "damage_assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
