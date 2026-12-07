-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApprovalStep" ADD VALUE 'START';
ALTER TYPE "ApprovalStep" ADD VALUE 'COMPLETE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RepairOrderStatus" ADD VALUE 'IN_PROGRESS';
ALTER TYPE "RepairOrderStatus" ADD VALUE 'DONE';
ALTER TYPE "RepairOrderStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "repair_orders" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(6),
ADD COLUMN     "completed_at" TIMESTAMPTZ(6),
ADD COLUMN     "started_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "stock_reservations" ADD COLUMN     "consumed_quantity" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "repair_order_parts" (
    "id" UUID NOT NULL,
    "repair_order_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_cost" DECIMAL(18,4) NOT NULL,
    "total_cost" DECIMAL(18,2) NOT NULL,
    "stock_movement_id" UUID NOT NULL,
    "note" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "repair_order_parts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "repair_order_parts_stock_movement_id_key" ON "repair_order_parts"("stock_movement_id");

-- CreateIndex
CREATE INDEX "repair_order_parts_repair_order_id_idx" ON "repair_order_parts"("repair_order_id");

-- CreateIndex
CREATE INDEX "repair_order_parts_reservation_id_idx" ON "repair_order_parts"("reservation_id");

-- CreateIndex
CREATE INDEX "repair_order_parts_part_id_created_at_idx" ON "repair_order_parts"("part_id", "created_at");

-- AddForeignKey
ALTER TABLE "repair_order_parts" ADD CONSTRAINT "repair_order_parts_repair_order_id_fkey" FOREIGN KEY ("repair_order_id") REFERENCES "repair_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_order_parts" ADD CONSTRAINT "repair_order_parts_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "stock_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_order_parts" ADD CONSTRAINT "repair_order_parts_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_order_parts" ADD CONSTRAINT "repair_order_parts_stock_movement_id_fkey" FOREIGN KEY ("stock_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_order_parts" ADD CONSTRAINT "repair_order_parts_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
