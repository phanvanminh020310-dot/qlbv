import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('migration 0057: tạo schema nhận từng phần, chạy lại an toàn và chặn số lượng sai', async (t) => {
  const db = new PGlite();
  t.after(async () => db.close());
  await db.exec('CREATE TABLE users(id serial primary key); CREATE TABLE asset_purchase_orders(id serial primary key);');
  const migration = readFileSync(resolve(__dirname, '../drizzle/0057_asset_partial_receipts.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  const serialMigration = readFileSync(resolve(__dirname, '../drizzle/0058_asset_receipt_serials.sql'), 'utf8');
  await db.exec(serialMigration);
  await db.exec(serialMigration);
  const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('asset_purchase_receipts','asset_purchase_receipt_lines')");
  assert.equal(rows[0]?.n, 2);
  const { rows: serialColumns } = await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='asset_purchase_receipt_lines' AND column_name='serial_numbers'");
  assert.equal(serialColumns.length, 1);
  await db.exec("INSERT INTO asset_purchase_orders DEFAULT VALUES; INSERT INTO asset_purchase_receipts(purchase_order_id,receipt_code,request_key) VALUES(1,'NR-1','key-1');");
  await assert.rejects(() => db.exec("INSERT INTO asset_purchase_receipt_lines(receipt_id,line_index,item_name,accepted_qty,rejected_qty) VALUES(1,0,'Máy',0,0)"), /check constraint/i);
  await db.exec("INSERT INTO asset_purchase_receipt_lines(receipt_id,line_index,item_name,accepted_qty,rejected_qty) VALUES(1,0,'Máy',1,0)");
  await assert.rejects(() => db.exec("INSERT INTO asset_purchase_receipts(purchase_order_id,receipt_code,request_key) VALUES(1,'NR-2','key-1')"), /unique constraint/i);
});
