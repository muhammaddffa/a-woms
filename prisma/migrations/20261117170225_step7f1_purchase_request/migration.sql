-- CreateEnum
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PRICED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseRequestSource" AS ENUM ('WAITING_PART', 'LOW_STOCK', 'MANUAL');

-- AlterEnum
ALTER TYPE "ApprovalDocType" ADD VALUE 'PURCHASE_REQUEST';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApprovalStep" ADD VALUE 'SUBMIT';
ALTER TYPE "ApprovalStep" ADD VALUE 'PRICE';

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6),
    "priced_by" UUID,
    "priced_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_items" (
    "id" UUID NOT NULL,
    "purchase_request_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "part_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "source" "PurchaseRequestSource" NOT NULL DEFAULT 'MANUAL',
    "damage_report_id" UUID,
    "note" TEXT,
    "estimated_unit_cost" DECIMAL(18,4),
    "estimated_total" DECIMAL(18,2),

    CONSTRAINT "purchase_request_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_number_key" ON "purchase_requests"("number");

-- CreateIndex
CREATE INDEX "purchase_requests_status_created_at_idx" ON "purchase_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "purchase_requests_created_by_status_idx" ON "purchase_requests"("created_by", "status");

-- CreateIndex
CREATE INDEX "purchase_request_items_part_id_idx" ON "purchase_request_items"("part_id");

-- CreateIndex
CREATE INDEX "purchase_request_items_damage_report_id_idx" ON "purchase_request_items"("damage_report_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_request_items_purchase_request_id_line_no_key" ON "purchase_request_items"("purchase_request_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_request_items_purchase_request_id_part_id_key" ON "purchase_request_items"("purchase_request_id", "part_id");

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_priced_by_fkey" FOREIGN KEY ("priced_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_damage_report_id_fkey" FOREIGN KEY ("damage_report_id") REFERENCES "damage_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
