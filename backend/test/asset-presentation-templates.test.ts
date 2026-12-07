import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetVoucherPresentationDocument, assetInventoryPresentationDocument, VOUCHER_PRESENTATION_CODE, INVENTORY_PRESENTATION_CODE } from '../src/modules/assets/asset-presentation-templates';
import { defaultAssetVoucherDocument, VOUCHER_TEMPLATE_CODE } from '../src/modules/assets/asset-voucher-template';
import { defaultInventoryDocument, INVENTORY_TEMPLATE_CODE } from '../src/modules/assets/asset-inventory-template';

test('mẫu trình ký mới độc lập, giữ mẫu cũ, có bảng và phần ký', () => {
  assert.notEqual(VOUCHER_PRESENTATION_CODE, VOUCHER_TEMPLATE_CODE);
  assert.notEqual(INVENTORY_PRESENTATION_CODE, INVENTORY_TEMPLATE_CODE);
  for (const [doc, old] of [[assetVoucherPresentationDocument(), defaultAssetVoucherDocument()], [assetInventoryPresentationDocument(), defaultInventoryDocument()]] as const) {
    assert.equal(doc.paperSize, 'A4');
    assert.equal(doc.orientation, old.orientation);
    assert.equal(doc.pageNumbering?.show, true);
    const es = doc.pages[0]!.elements;
    const table = es.find((e) => e.id === 'items')!;
    assert.equal(table.table?.repeatHeader, true);
    assert.ok(es.some((e) => e.id === 'attachments' && e.y >= table.y + table.h));
    assert.ok(es.some((e) => e.id.startsWith('sig-')));
    assert.ok(!old.pages[0]!.elements.some((e) => e.id === 'attachments'));
  }
});

test('mẫu trình ký tài sản và kiểm kê render PDF nhiều trang với dữ liệu mô phỏng', async () => {
  const { renderPrintDocument } = await import('../src/infra/rendering/pdf-renderer');
  const { PDFDocument } = await import('pdf-lib');
  const items = Array.from({ length: 80 }, (_, i) => ({ stt: String(i + 1), code: `TS-${i}`, nameText: `Thiết bị ${i}`, unit: 'cái', originalCost: 1000000, bookValue: 500000, bookQty: '1', realQty: '1' }));
  for (const [doc, landscape] of [[assetVoucherPresentationDocument(), false], [assetInventoryPresentationDocument(), true]] as const) {
    const { buffer } = await renderPrintDocument(doc, { data: { title: 'BIÊN BẢN', code: 'TEST', hospitalName: 'BỆNH VIỆN MẪU', items }, fileName: 'test.pdf' });
    const pdf = await PDFDocument.load(buffer);
    assert.ok(pdf.getPageCount() > 1);
    const { width, height } = pdf.getPage(0).getSize();
    assert.equal(width > height, landscape);
  }
});

test('cấp mẫu mới chạy lại an toàn và không thay mẫu hoặc mặc định cũ', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { seedAssetPresentationTemplates } = await import('../scripts/seed-asset-presentation');
  const schema = await import('../src/db/schema');
  const pg = await PGlite.create();
  try {
    await pg.exec(`CREATE TABLE print_templates (id serial primary key, code text unique not null, name text not null, description text not null default '', module text not null default 'GENERIC', doc_type text not null default '', paper_size text not null default 'A4', orientation text not null default 'portrait', document jsonb not null, thumbnail text not null default '', version integer not null default 1, is_default boolean not null default false, department_id integer, active boolean not null default true, created_by integer, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
      INSERT INTO print_templates(code,name,doc_type,document,is_default) VALUES ('BIEN_BAN_TAI_SAN','Mẫu cũ','BIEN_BAN_TAI_SAN','{"user":"keep"}',true), ('BIEN_BAN_TAI_SAN_TRINH_KY','Người dùng đã sửa','BIEN_BAN_TAI_SAN','{"custom":"keep"}',false);`);
    const db = drizzle(pg, { schema });
    const compatible = db as unknown as Parameters<typeof seedAssetPresentationTemplates>[0];
    await seedAssetPresentationTemplates(compatible);
    await seedAssetPresentationTemplates(compatible);
    const rows = await pg.query<{ code: string; name: string; is_default: boolean; document: { user?: string; custom?: string } }>('select code,name,is_default,document from print_templates order by code');
    assert.equal(rows.rows.length, 3);
    const old = rows.rows.find((r) => r.code === 'BIEN_BAN_TAI_SAN')!;
    assert.equal(old.is_default, true); assert.equal(old.document.user, 'keep');
    const edited = rows.rows.find((r) => r.code === 'BIEN_BAN_TAI_SAN_TRINH_KY')!;
    assert.equal(edited.name, 'Người dùng đã sửa'); assert.equal(edited.document.custom, 'keep');
    assert.equal(rows.rows.find((r) => r.code === 'BIEN_BAN_KIEM_KE_TRINH_KY')!.is_default, false);
  } finally { await pg.close(); }
});
