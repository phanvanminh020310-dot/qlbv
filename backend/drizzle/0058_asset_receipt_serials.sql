ALTER TABLE asset_purchase_receipt_lines
  ADD COLUMN IF NOT EXISTS serial_numbers jsonb NOT NULL DEFAULT '[]';

UPDATE asset_purchase_receipt_lines
SET serial_numbers = '[]'::jsonb
WHERE serial_numbers IS NULL;
