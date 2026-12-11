CREATE TABLE IF NOT EXISTS asset_purchase_order_inspections (
  id serial PRIMARY KEY,
  purchase_order_id integer NOT NULL REFERENCES asset_purchase_orders(id),
  receipt_id integer NOT NULL REFERENCES asset_purchase_receipts(id),
  receipt_line_id integer NOT NULL REFERENCES asset_purchase_receipt_lines(id),
  asset_id integer NOT NULL REFERENCES assets(id),
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  outcome text NOT NULL DEFAULT 'PENDING' CHECK (outcome IN ('PENDING','ACCEPTED','REJECTED')),
  checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text NOT NULL DEFAULT '',
  inspected_by integer REFERENCES users(id),
  inspected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asset_purchase_order_inspections_asset_attempt_uq UNIQUE (asset_id, attempt_no)
);

CREATE INDEX IF NOT EXISTS asset_purchase_order_inspections_asset_latest_idx
  ON asset_purchase_order_inspections(asset_id, attempt_no DESC);
CREATE INDEX IF NOT EXISTS asset_purchase_order_inspections_queue_idx
  ON asset_purchase_order_inspections(outcome, created_at)
  WHERE outcome IN ('PENDING','REJECTED');
