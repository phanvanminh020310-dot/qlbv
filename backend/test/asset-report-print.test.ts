import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetReportDocument } from '../src/modules/assets/asset-report-print';

test('báo cáo tài sản: bố cục trình ký, cột động, khổ dọc và ngang', () => {
  for (const orientation of ['portrait', 'landscape'] as const) {
    const doc = assetReportDocument({ report: { title: 'BÁO CÁO TÀI SẢN', subtitle: 'Trong kỳ', orientation, columns: [{ key: 'name', title: 'Tài sản' }, { key: 'cost', title: 'Nguyên giá', type: 'money' }] }, hospitalName: 'Bệnh viện', parentOrgName: 'Cấp trên', place: 'Hà Nội', director: 'Thủ trưởng', creatorName: 'Người lập', date: '2026-12-07' });
    assert.equal(doc.orientation, orientation);
    const elements = doc.pages?.[0]?.elements ?? [];
    const get = (id: string) => elements.find((e) => e.id === id)!;
    assert.match(get('nation').text!, /CỘNG HÒA/);
    assert.match(get('date').text!, /07 tháng 12 năm 2026/);
    assert.match(get('s3hint').text!, /đóng dấu/);
    assert.equal(get('s3n').text, 'Thủ trưởng');
    assert.equal(get('table').table?.repeatHeader, true);
    assert.deepEqual(get('table').table?.columns.map((c) => c.binding?.path), ['name', 'cost']);
    assert.equal(get('table').table?.columns[1]?.align, 'right');
    assert.ok(get('s1').y > get('table').y + get('table').h);
  }
});

test('báo cáo nhiều dòng xuất PDF nhiều trang, giữ khổ giấy', async () => {
  const { renderPrintDocument } = await import('../src/infra/rendering/pdf-renderer');
  const { PDFDocument } = await import('pdf-lib');
  for (const orientation of ['portrait', 'landscape'] as const) {
    const doc = assetReportDocument({ report: { title: 'BÁO CÁO TÀI SẢN', subtitle: 'Trong kỳ', orientation, columns: [{ key: 'name', title: 'Tài sản' }, { key: 'cost', title: 'Nguyên giá', type: 'money' }] }, hospitalName: 'Bệnh viện', parentOrgName: 'Cấp trên', place: '', director: '', creatorName: '', date: '2026-12-07' });
    const rows = Array.from({ length: 80 }, (_, i) => ({ name: `Tài sản ${i + 1}`, cost: '1.000' }));
    const rendered = await renderPrintDocument(doc, { data: { rows }, fileName: 'test.pdf' });
    const pdf = await PDFDocument.load(rendered.buffer);
    assert.ok(pdf.getPageCount() > 1);
    const page = pdf.getPage(0).getSize();
    assert.equal(page.width > page.height, orientation === 'landscape');
  }
});
