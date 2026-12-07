/*
  Warnings:

  - A unique constraint covering the columns `[user_id]` on the table `drivers` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "AssetType" AS ENUM ('TRUCK_HEAD', 'TRAILER', 'CHASSIS', 'OTHER');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('IN', 'OUT', 'ADJUST');

-- CreateEnum
CREATE TYPE "StockSourceType" AS ENUM ('OPENING_BALANCE', 'PURCHASE_RECEIPT', 'REPAIR_ORDER', 'STOCK_OPNAME', 'MANUAL_ADJUSTMENT');

-- AlterTable
ALTER TABLE "drivers" ADD COLUMN     "user_id" UUID;

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "asset_type" "AssetType" NOT NULL DEFAULT 'TRUCK_HEAD';

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_components" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "vehicle_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "component_id" UUID,
    "min_stock" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "part_alternatives" (
    "part_id" UUID NOT NULL,
    "alternative_part_id" UUID NOT NULL,
    "note" TEXT,

    CONSTRAINT "part_alternatives_pkey" PRIMARY KEY ("part_id","alternative_part_id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "on_hand" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "reserved" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "avg_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "quantity_delta" DECIMAL(18,4) NOT NULL,
    "unit_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "on_hand_after" DECIMAL(18,4) NOT NULL,
    "avg_cost_after" DECIMAL(18,4) NOT NULL,
    "source_type" "StockSourceType" NOT NULL,
    "source_id" UUID,
    "note" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_period_snapshots" (
    "id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "opening_qty" DECIMAL(18,4) NOT NULL,
    "in_qty" DECIMAL(18,4) NOT NULL,
    "out_qty" DECIMAL(18,4) NOT NULL,
    "adjust_qty" DECIMAL(18,4) NOT NULL,
    "closing_qty" DECIMAL(18,4) NOT NULL,
    "closing_avg_cost" DECIMAL(18,4) NOT NULL,
    "closing_value" DECIMAL(18,2) NOT NULL,
    "closed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_period_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_components_code_key" ON "vehicle_components"("code");

-- CreateIndex
CREATE UNIQUE INDEX "parts_code_key" ON "parts"("code");

-- CreateIndex
CREATE INDEX "parts_component_id_idx" ON "parts"("component_id");

-- CreateIndex
CREATE INDEX "part_alternatives_alternative_part_id_idx" ON "part_alternatives"("alternative_part_id");

-- CreateIndex
CREATE INDEX "stock_balances_warehouse_id_idx" ON "stock_balances"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_balances_part_id_warehouse_id_key" ON "stock_balances"("part_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_movements_part_id_warehouse_id_created_at_idx" ON "stock_movements"("part_id", "warehouse_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_source_type_source_id_idx" ON "stock_movements"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "stock_movements_created_at_idx" ON "stock_movements"("created_at");

-- CreateIndex
CREATE INDEX "stock_period_snapshots_year_month_idx" ON "stock_period_snapshots"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "stock_period_snapshots_part_id_warehouse_id_year_month_key" ON "stock_period_snapshots"("part_id", "warehouse_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "drivers_user_id_key" ON "drivers"("user_id");

-- CreateIndex
CREATE INDEX "vehicles_asset_type_idx" ON "vehicles"("asset_type");

-- AddForeignKey
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parts" ADD CONSTRAINT "parts_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "vehicle_components"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_alternatives" ADD CONSTRAINT "part_alternatives_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_alternatives" ADD CONSTRAINT "part_alternatives_alternative_part_id_fkey" FOREIGN KEY ("alternative_part_id") REFERENCES "parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_period_snapshots" ADD CONSTRAINT "stock_period_snapshots_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_period_snapshots" ADD CONSTRAINT "stock_period_snapshots_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_balances"
  ADD CONSTRAINT "chk_stock_balances_on_hand_nonneg" CHECK ("on_hand" >= 0),
  ADD CONSTRAINT "chk_stock_balances_reserved_nonneg" CHECK ("reserved" >= 0),
  ADD CONSTRAINT "chk_stock_balances_reserved_le_on_hand" CHECK ("reserved" <= "on_hand");
 
-- 2. Konsistensi arah movement terhadap tipe.
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_nonzero" CHECK ("quantity_delta" <> 0),
  ADD CONSTRAINT "chk_stock_movements_in_positive" CHECK ("type" <> 'IN' OR "quantity_delta" > 0),
  ADD CONSTRAINT "chk_stock_movements_out_negative" CHECK ("type" <> 'OUT' OR "quantity_delta" < 0),
  ADD CONSTRAINT "chk_stock_movements_on_hand_after_nonneg" CHECK ("on_hand_after" >= 0);
 
-- 3. Buku stok append-only: UPDATE dan DELETE ditolak oleh database.
CREATE OR REPLACE FUNCTION stock_movements_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements bersifat append-only (% ditolak)', TG_OP;
END;
$$ LANGUAGE plpgsql;
 
CREATE TRIGGER trg_stock_movements_append_only
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION stock_movements_block_mutation();
 
-- 4. Snapshot periode valid.
ALTER TABLE "stock_period_snapshots"
  ADD CONSTRAINT "chk_stock_period_snapshots_month" CHECK ("month" BETWEEN 1 AND 12);