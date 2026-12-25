import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { PDFDocument } from 'pdf-lib';
import { PERMISSIONS_KEY } from '../src/common/decorators';
import type { AccessContext } from '../src/common/types/access-context';
import { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import type { AuditService } from '../src/modules/audit/audit.service';
import { applyCopies, parseCopies } from '../src/modules/printing/pdf-copies';
import { PRINT_MODULE_CATALOG } from '../src/modules/printing/print-modules';
import { PRINT_POINTS, printPointFieldGroups } from '../src/modules/printing/print-points';
import { PrintSqlService } from '../src/modules/printing/print-sql-source';
import { PrintingController } from '../src/modules/printing/printing.controller';
import { PrintingService } from '../src/modules/printing/printing.service';
import { parseTemplateId, pickTemplate } from '../src/modules/printing/template-pick';

const dir = resolve(__dirname, '..', 'drizzle');
const frontendSrc = resolve(__dirname, '..', '..', 'frontend', 'src');
const ctx = (id: number, departmentId: number | null, permissions: string[], dataScope: 'OWN' | 'DEPT' | 'ALL' = 'DEPT'): AccessContext =>
  ({ id, username: `u${id}`, fullName: `User ${id}`, title: '', departmentId, departmentName: '', roles: [], permissions, dataScope,
    departmentIds: departmentId ? [departmentId] : [], isSuperAdmin: false, sessionId: `t-${id}` }) as AccessContext;

const doc = (title: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ paperSize: 'A4', orientation: 'portrait', margins: { top: 10, right: 10, bottom: 10, left: 10 }, pages: [{ id: 'p1', elements: [{ id: 't', type: 'text', x: 0, y: 0, w: 50, h: 6, text: title }] }], ...extra }).replace(/'/g, "''");

test('in nhiều bản: ghép theo bộ, giới hạn 1..50, giá trị lạ = 1', async () => {
  assert.equal(parseCopies(undefined), 1);
  assert.equal(parseCopies('abc'), 1);
  assert.equal(parseCopies('0'), 1);
  assert.equal(parseCopies('3'), 3);
  assert.equal(parseCopies(2.7), 2);
  assert.equal(parseCopies(999), 50);
  const src = await PDFDocument.create();
  src.addPage([200, 300]);
  src.addPage([300, 200]);
  const buf = Buffer.from(await src.save());
  assert.equal(await applyCopies(buf, 1), buf, '1 bản → giữ nguyên tệp');
  const out = await PDFDocument.load(await applyCopies(buf, 3));
  assert.equal(out.getPageCount(), 6);
  // Theo bộ: trang 1, 2, 1, 2, 1, 2
  assert.deepEqual(out.getPages().map((p) => Math.round(p.getWidth())), [200, 300, 200, 300, 200, 300]);
});

test('điểm in: loại chứng từ duy nhất, phân hệ có trong danh mục, nhóm trường cho trình thiết kế', () => {
  const types = PRINT_POINTS.map((p) => p.docType);
  assert.equal(new Set(types).size, types.length, 'mỗi loại chứng từ chỉ khai báo một lần');
  const modules = new Set(PRINT_MODULE_CATALOG.map((m) => m.code));
  for (const p of PRINT_POINTS) {
    assert.match(p.docType, /^[A-Z][A-Z0-9_]+$/);
    assert.ok(modules.has(p.module), `${p.docType}: phân hệ ${p.module} chưa có trong danh mục`);
    assert.ok(p.label && p.screen, `${p.docType}: thiếu nhãn/màn hình`);
  }
  const voucher = printPointFieldGroups('BIEN_BAN_TAI_SAN');
  assert.ok(voucher.some((g) => g.kind === 'record' && g.fields.some((f) => f.key === 'hospitalName')));
  const items = voucher.find((g) => g.kind === 'list')!;
  assert.equal(items.dataSource, 'items');
  assert.ok(items.fields.some((f) => f.key === 'nameText'));
  const slip = printPointFieldGroups('CV_PHIEU_GIAO_VIEC');
  assert.deepEqual(slip.map((g) => g.kind), ['params']);
  assert.equal(slip[0]!.fields[0]!.key, 'params.cong_viec_id');
  assert.deepEqual(printPointFieldGroups('KHONG_CO'), []);
});

test('chọn mẫu tại nút In: đúng loại chứng từ, theo phạm vi khoa, mẫu đề xuất, mẫu đã chọn phải đang ban hành; trường theo điểm in', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await pg.exec(readFileSync(join(dir, f), 'utf8'));
  await pg.exec(`
    INSERT INTO departments (id, code, name, short_name, sort_order, active) VALUES (10, 'A1', 'Khoa A1', 'A1', 10, true), (11, 'B1', 'Khoa B1', 'B1', 20, true);
    INSERT INTO print_templates (id, code, name, module, doc_type, document, is_default, department_id, active) VALUES
      (901, 'BB_TOAN_VIEN', 'Biên bản toàn viện', 'ASSET', 'BIEN_BAN_TAI_SAN', '${doc('A')}'::jsonb, true, null, true),
      (902, 'BB_KHOA_A1', 'Biên bản khoa A1', 'ASSET', 'BIEN_BAN_TAI_SAN', '${doc('B')}'::jsonb, false, 10, true),
      (903, 'BB_KHOA_B1', 'Biên bản khoa B1', 'ASSET', 'BIEN_BAN_TAI_SAN', '${doc('C')}'::jsonb, false, 11, true),
      (904, 'BB_NGUNG', 'Biên bản ngừng dùng', 'ASSET', 'BIEN_BAN_TAI_SAN', '${doc('D')}'::jsonb, false, null, false),
      (905, 'KK_SQL', 'Kiểm kê có SQL', 'ASSET', 'BIEN_BAN_KIEM_KE', '${doc('E', { sqlSource: { queries: [{ key: 'x', sql: 'SELECT 1 AS mot' }], params: [{ name: 'dot', type: 'number', required: true }] } })}'::jsonb, false, null, true),
      (906, 'KK_SUMMARY', 'Bảng tổng hợp kiểm kê', 'ASSET', 'BANG_TONG_HOP_KIEM_KE', '${doc('F')}'::jsonb, true, null, true);
  `);
  const before = (await pg.query<{ n: number }>(`select count(*)::int as n from print_templates`)).rows[0]!.n;
  const db = drizzle(pg, { schema });
  const dbs = {
    db,
    transaction: db.transaction.bind(db),
    withClient: (fn: (client: unknown) => Promise<unknown>) => fn({ query: (text: string, values?: unknown[]) => pg.query(text, values as never) }),
  } as unknown as DbService;
  const audit = { log: async () => undefined } as unknown as AuditService;
  const printing = new PrintingService(dbs, new PrintSqlService(dbs, audit));

  // Người khoa A1 (phạm vi khoa): thấy mẫu toàn viện + mẫu khoa mình, không thấy khoa B1 / mẫu ngừng
  const a1 = ctx(1, 10, ['print.render.view']);
  const r1 = await printing.choices(a1, ['BIEN_BAN_TAI_SAN', 'BIEN_BAN_KIEM_KE', 'BANG_TONG_HOP_KIEM_KE']);
  assert.deepEqual(r1.items.filter((x) => x.docType === 'BIEN_BAN_TAI_SAN').map((x) => x.id).sort(), [901, 902]);
  assert.equal(r1.recommended.BIEN_BAN_TAI_SAN, 902, 'mẫu riêng của khoa được đề xuất trước');
  assert.equal(r1.items.find((x) => x.id === 902)!.departmentName, 'Khoa A1');
  assert.deepEqual(r1.items.filter((x) => x.docType === 'BANG_TONG_HOP_KIEM_KE').map((x) => x.id), [906], 'API trả nhiều loại chứng từ trong cùng một yêu cầu');
  assert.equal(r1.recommended.BANG_TONG_HOP_KIEM_KE, 906);
  assert.ok(r1.points.some((point) => point.docType === 'BANG_TONG_HOP_KIEM_KE'));
  const kk = r1.items.find((x) => x.id === 905)!;
  assert.equal(kk.hasSql, true);
  assert.equal(kk.params[0]!.name, 'dot');
  assert.equal(r1.items.find((x) => x.id === 901)!.hasSql, false);
  assert.equal(r1.points.find((p) => p.docType === 'BIEN_BAN_TAI_SAN')!.builtin, true);
  // Toàn viện, không thuộc khoa → mẫu mặc định toàn viện
  const admin = ctx(2, null, ['print.render.view'], 'ALL');
  const r2 = await printing.choices(admin, ['BIEN_BAN_TAI_SAN']);
  assert.deepEqual(r2.items.map((x) => x.id).sort(), [901, 902, 903]);
  assert.equal(r2.recommended.BIEN_BAN_TAI_SAN, 901);
  assert.equal((await printing.choices(admin, ['BIEN_BAN_TAI_SAN'], 11)).recommended.BIEN_BAN_TAI_SAN, 903, 'đề xuất theo khoa của chứng từ');
  await assert.rejects(() => printing.choices(admin, []), /docType/);

  // Màn hình tự gửi dữ liệu: mẫu đã chọn phải cùng loại chứng từ và đang ban hành
  assert.equal((await pickTemplate(dbs, 'BIEN_BAN_TAI_SAN', { templateId: 902 }))!.code, 'BB_KHOA_A1');
  await assert.rejects(() => pickTemplate(dbs, 'BIEN_BAN_TAI_SAN', { templateId: 905 }), /loại chứng từ/);
  await assert.rejects(() => pickTemplate(dbs, 'BIEN_BAN_TAI_SAN', { templateId: 904 }), /ngừng ban hành/);
  assert.equal((await pickTemplate(dbs, 'BIEN_BAN_TAI_SAN'))!.id, 901, 'không chọn → mẫu mặc định');
  assert.equal((await pickTemplate(dbs, 'BIEN_BAN_TAI_SAN', { departmentId: 11 }))!.id, 903);
  const builtin = await pickTemplate(dbs, 'BAO_CAO_TAI_SAN', { fallback: () => ({ pages: [] }) as never });
  assert.equal(builtin!.id, null, 'chưa có mẫu → bố cục dựng sẵn');
  assert.equal(await pickTemplate(dbs, 'BAO_CAO_TAI_SAN'), null);
  assert.equal(parseTemplateId(''), null);
  assert.equal(parseTemplateId('12'), 12);
  assert.throws(() => parseTemplateId('abc'), /không hợp lệ/);

  // Trình thiết kế: mẫu không có SQL vẫn có trường do màn hình gửi (theo loại chứng từ)
  const designer = ctx(3, 10, ['print.template.view', 'print.template.update']);
  const f1 = await printing.fields(designer, { templateId: 901 });
  assert.ok(f1.groups.some((g) => g.kind === 'list' && g.dataSource === 'items'));
  const f2 = await printing.fields(designer, { sqlSource: null, docType: 'BIEN_BAN_KIEM_KE' });
  assert.ok(f2.groups.some((g) => g.fields.some((x) => x.key === 'summaryText')));
  assert.equal(f2.hasSql, false);
  const summarySeed = printing.defaultDocument('BANG_TONG_HOP_KIEM_KE');
  assert.equal(summarySeed.document.orientation, 'landscape');
  assert.ok(summarySeed.document.pages?.[0]?.elements.some((element) => element.id === 'signature-title-chair'));

  // Danh mục phân hệ gợi ý sẵn loại chứng từ của các điểm in
  const mods = await printing.modules();
  assert.ok(mods.find((m) => m.code === 'DUTY_ATTENDANCE')!.docTypes.includes('BANG_CHAM_CONG'));

  // Không đổi dữ liệu cũ
  assert.equal((await pg.query<{ n: number }>(`select count(*)::int as n from print_templates`)).rows[0]!.n, before);
});

test('quyền: danh sách mẫu ở nút In cần print.render.view', () => {
  assert.deepEqual(Reflect.getMetadata(PERMISSIONS_KEY, PrintingController.prototype.choices), ['print.render.view']);
});

/* ----------------------------------------------- Quy ước giao diện: in tại từng màn hình */

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((name) => {
    const p = join(d, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?)$/.test(name) ? [p] : [];
  });

test('giao diện: không còn trang “In ấn” tập trung; nút In dùng PrintButton và loại chứng từ đã khai báo', { skip: !existsSync(frontendSrc) }, () => {
  const files = walk(frontendSrc);
  const rel = (p: string) => relative(frontendSrc, p).replace(/\\/g, '/');
  assert.ok(!existsSync(join(frontendSrc, 'app', '(app)', 'in-an')), 'đã bỏ trang /in-an');
  const nav = readFileSync(join(frontendSrc, 'components', 'layout', 'nav.ts'), 'utf8');
  assert.ok(!nav.includes("'/in-an'"), 'menu không còn mục In ấn & báo cáo');
  const known = new Set(PRINT_POINTS.map((p) => p.docType));
  const used = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    // Chỉ PrintButton được gọi trực tiếp hộp thoại in của trình duyệt
    if (!rel(f).startsWith('components/printing/')) assert.ok(!/window\.print\(\)/.test(src), `${rel(f)}: dùng <PrintButton> thay cho window.print()`);
    for (const m of src.matchAll(/<PrintButton[\s\S]*?docType=["']([A-Z0-9_]+)["']/g)) used.add(m[1]!);
  }
  for (const d of used) assert.ok(known.has(d), `docType ${d} chưa khai báo trong print-points.ts`);
  for (const d of ['CV_PHIEU_GIAO_VIEC', 'CV_BAO_CAO_TINH_HINH', 'CV_HIEU_SUAT_NHAN_VIEN', 'PHIEU_SUA_HSBA', 'BIEN_BAN_TAI_SAN', 'BANG_TONG_HOP_KIEM_KE', 'BAO_CAO_TAI_SAN', 'BAO_CAO_KHOA', 'BANG_CHAM_CONG', 'LICH_KHAM']) {
    assert.ok(used.has(d), `màn hình in ${d} chưa dùng PrintButton`);
  }

  const inventoryDetail = readFileSync(join(frontendSrc, 'app', '(app)', 'tai-san', 'kiem-ke', '[id]', 'page.tsx'), 'utf8');
  const printButton = readFileSync(join(frontendSrc, 'components', 'printing', 'print-button.tsx'), 'utf8');
  assert.match(inventoryDetail, /docType=\"BANG_TONG_HOP_KIEM_KE\"/);
  assert.match(inventoryDetail, /summary-print\$\{qs \? `\?\$\{qs\}`/);
  assert.match(inventoryDetail, /templateId/, 'đường dẫn in vẫn nhận mẫu do đơn vị chọn');
  assert.match(printButton, /target\.renderPath\(target\.t\.id\)/, 'mẫu thuộc lựa chọn thứ ba phải gọi đúng đường dẫn in riêng');
  assert.match(printButton, /Luôn giữ lựa chọn hệ thống/, 'PDF hệ thống cũ luôn còn trong danh sách');
});
