ALTER TABLE cash_advances DROP CONSTRAINT IF EXISTS chk_cash_advances_work_order;
ALTER TABLE cash_advances
  ADD CONSTRAINT chk_cash_advances_work_order
  CHECK ((advance_type = 'PART_PURCHASE') = (work_order_id IS NULL));

ALTER TABLE cash_advance_items DROP CONSTRAINT IF EXISTS chk_cash_advance_items_ref;
ALTER TABLE cash_advance_items
  ADD CONSTRAINT chk_cash_advance_items_ref
  CHECK ((planned_cost_id IS NULL) <> (purchase_request_item_id IS NULL));
