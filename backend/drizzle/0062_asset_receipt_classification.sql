ALTER TABLE asset_purchase_order_lines
  ADD COLUMN IF NOT EXISTS classification text NOT NULL DEFAULT 'ASSET',
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'cái';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='asset_purchase_order_lines_classification_ck') THEN
    ALTER TABLE asset_purchase_order_lines ADD CONSTRAINT asset_purchase_order_lines_classification_ck
      CHECK (classification IN ('ASSET','CCDC','SPARE_PART','CONSUMABLE','LEASED','CIP'));
  END IF;
END $$;

ALTER TABLE asset_purchase_receipt_lines
  ADD COLUMN IF NOT EXISTS classification text NOT NULL DEFAULT 'ASSET',
  ADD COLUMN IF NOT EXISTS spare_part_id integer REFERENCES spare_parts(id) ON DELETE SET NULL;

ALTER TABLE spare_parts
  ADD COLUMN IF NOT EXISTS item_kind text NOT NULL DEFAULT 'SPARE_PART';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='spare_parts_item_kind_ck') THEN
    ALTER TABLE spare_parts ADD CONSTRAINT spare_parts_item_kind_ck
      CHECK (item_kind IN ('SPARE_PART','CONSUMABLE'));
  END IF;
END $$;

ALTER TABLE spare_part_movements
  ADD COLUMN IF NOT EXISTS purchase_order_id integer REFERENCES asset_purchase_orders(id),
  ADD COLUMN IF NOT EXISTS purchase_receipt_id integer REFERENCES asset_purchase_receipts(id),
  ADD COLUMN IF NOT EXISTS purchase_receipt_line_id integer REFERENCES asset_purchase_receipt_lines(id),
  ADD COLUMN IF NOT EXISTS warehouse_id integer REFERENCES warehouses(id),
  ADD COLUMN IF NOT EXISTS bin_id integer REFERENCES warehouse_bins(id);

CREATE INDEX IF NOT EXISTS spare_part_movements_purchase_receipt_idx
  ON spare_part_movements(purchase_order_id,purchase_receipt_id,purchase_receipt_line_id);
