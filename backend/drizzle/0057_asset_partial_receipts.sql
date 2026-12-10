CREATE TABLE IF NOT EXISTS asset_purchase_receipts (
  id serial PRIMARY KEY,
  purchase_order_id int NOT NULL REFERENCES asset_purchase_orders(id) ON DELETE RESTRICT,
  receipt_code text NOT NULL,
  request_key text NOT NULL,
  status text NOT NULL DEFAULT 'RECEIVED',
  received_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT '',
  created_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asset_purchase_receipts_status_ck CHECK (status IN ('RECEIVED','RECEIVED_WITH_REJECTS'))
);
CREATE UNIQUE INDEX IF NOT EXISTS asset_purchase_receipts_code_uq ON asset_purchase_receipts(receipt_code);
CREATE UNIQUE INDEX IF NOT EXISTS asset_purchase_receipts_idempotency_uq ON asset_purchase_receipts(purchase_order_id,request_key);
CREATE INDEX IF NOT EXISTS asset_purchase_receipts_po_idx ON asset_purchase_receipts(purchase_order_id,created_at);

CREATE TABLE IF NOT EXISTS asset_purchase_receipt_lines (
  id serial PRIMARY KEY,
  receipt_id int NOT NULL REFERENCES asset_purchase_receipts(id) ON DELETE CASCADE,
  line_index int NOT NULL,
  item_name text NOT NULL,
  accepted_qty int NOT NULL DEFAULT 0,
  rejected_qty int NOT NULL DEFAULT 0,
  unit_cost numeric(18,2) NOT NULL DEFAULT 0,
  rejection_note text NOT NULL DEFAULT '',
  asset_ids jsonb NOT NULL DEFAULT '[]',
  CONSTRAINT asset_purchase_receipt_lines_qty_ck CHECK (accepted_qty >= 0 AND rejected_qty >= 0 AND accepted_qty + rejected_qty > 0),
  CONSTRAINT asset_purchase_receipt_lines_cost_ck CHECK (unit_cost >= 0),
  CONSTRAINT asset_purchase_receipt_lines_index_ck CHECK (line_index >= 0),
  CONSTRAINT asset_purchase_receipt_line_uq UNIQUE(receipt_id,line_index)
);
CREATE INDEX IF NOT EXISTS asset_purchase_receipt_line_index_idx ON asset_purchase_receipt_lines(line_index);

