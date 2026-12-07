ALTER TABLE stock_reservations DROP CONSTRAINT IF EXISTS chk_stock_reservations_consumed;
ALTER TABLE stock_reservations
  ADD CONSTRAINT chk_stock_reservations_consumed
  CHECK (consumed_quantity >= 0 AND consumed_quantity <= quantity);

ALTER TABLE repair_order_parts DROP CONSTRAINT IF EXISTS chk_repair_order_parts_qty;
ALTER TABLE repair_order_parts
  ADD CONSTRAINT chk_repair_order_parts_qty CHECK (quantity > 0 AND unit_cost >= 0);
