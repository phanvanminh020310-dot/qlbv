ALTER TABLE assets
  ADD COLUMN IF NOT EXISTS warehouse_id int REFERENCES warehouses(id),
  ADD COLUMN IF NOT EXISTS warehouse_bin_id int REFERENCES warehouse_bins(id);

ALTER TABLE asset_purchase_receipt_lines
  ADD COLUMN IF NOT EXISTS warehouse_id int REFERENCES warehouses(id),
  ADD COLUMN IF NOT EXISTS bin_id int REFERENCES warehouse_bins(id);

CREATE INDEX IF NOT EXISTS assets_warehouse_bin_idx ON assets(warehouse_id,warehouse_bin_id) WHERE warehouse_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS asset_purchase_receipt_lines_warehouse_idx ON asset_purchase_receipt_lines(warehouse_id,bin_id);
