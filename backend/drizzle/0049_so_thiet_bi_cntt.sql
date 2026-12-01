CREATE TABLE IF NOT EXISTS asset_register_columns (
  id serial PRIMARY KEY,
  path text NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS asset_register_rows (
  asset_id integer PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
  search_text text NOT NULL DEFAULT '',
  cells jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS asset_register_search_idx ON asset_register_rows
  USING gin (to_tsvector('simple', search_text));
