/*
  Warnings:

  - A unique constraint covering the columns `[cash_advance_id,purchase_request_item_id]` on the table `cash_advance_items` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterEnum
ALTER TYPE "CashAdvanceType" ADD VALUE 'PART_PURCHASE';

-- DropForeignKey
ALTER TABLE "cash_advance_items" DROP CONSTRAINT "cash_advance_items_planned_cost_id_fkey";

-- DropForeignKey
ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_work_order_id_fkey";

-- AlterTable
ALTER TABLE "cash_advance_items" ADD COLUMN     "purchase_request_item_id" UUID,
ALTER COLUMN "planned_cost_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "cash_advances" ALTER COLUMN "work_order_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "cash_advance_items_purchase_request_item_id_idx" ON "cash_advance_items"("purchase_request_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_items_cash_advance_id_purchase_request_item_id_key" ON "cash_advance_items"("cash_advance_id", "purchase_request_item_id");

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_items" ADD CONSTRAINT "cash_advance_items_planned_cost_id_fkey" FOREIGN KEY ("planned_cost_id") REFERENCES "planned_costs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_items" ADD CONSTRAINT "cash_advance_items_purchase_request_item_id_fkey" FOREIGN KEY ("purchase_request_item_id") REFERENCES "purchase_request_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
