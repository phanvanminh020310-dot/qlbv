CREATE TABLE IF NOT EXISTS asset_purchase_order_lines (
  id serial PRIMARY KEY,
  purchase_order_id integer NOT NULL REFERENCES asset_purchase_orders(id) ON DELETE CASCADE,
  line_number integer NOT NULL CHECK (line_number > 0),
  item_code text NOT NULL DEFAULT '',
  item_name text NOT NULL,
  description text NOT NULL DEFAULT '',
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_cost numeric(18,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  book_id integer REFERENCES asset_books(id) ON DELETE SET NULL,
  category_id integer REFERENCES asset_categories(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asset_purchase_order_lines_po_line_uq UNIQUE (purchase_order_id, line_number)
);

CREATE INDEX IF NOT EXISTS asset_purchase_order_lines_po_idx
  ON asset_purchase_order_lines(purchase_order_id, line_number);

INSERT INTO asset_purchase_order_lines
  (purchase_order_id, line_number, item_code, item_name, description, quantity, unit_cost, book_id, category_id)
SELECT
  po.id,
  item.ordinality::integer,
  COALESCE(item.value->>'code', ''),
  COALESCE(NULLIF(BTRIM(item.value->>'name'), ''), 'Tài sản'),
  COALESCE(item.value->>'description', ''),
  CASE WHEN COALESCE(item.value->>'quantity', '') ~ '^[0-9]+$'
       AND (item.value->>'quantity')::numeric BETWEEN 1 AND 2147483647
       THEN (item.value->>'quantity')::integer ELSE 1 END,
  CASE WHEN COALESCE(item.value->>'unitCost', '') ~ '^[0-9]+(\.[0-9]+)?$'
       AND (item.value->>'unitCost')::numeric >= 0
       THEN (item.value->>'unitCost')::numeric(18,2) ELSE 0 END,
  book.id,
  category.id
FROM asset_purchase_orders po
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(po.items) = 'array' THEN po.items ELSE '[]'::jsonb END
) WITH ORDINALITY AS item(value, ordinality)
LEFT JOIN asset_books book ON item.value->>'bookId' ~ '^[0-9]+$' AND book.id = (item.value->>'bookId')::integer
LEFT JOIN asset_categories category ON item.value->>'categoryId' ~ '^[0-9]+$' AND category.id = (item.value->>'categoryId')::integer
ON CONFLICT (purchase_order_id, line_number) DO NOTHING;
