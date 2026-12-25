import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import {
  buildInventorySummaryDoc,
  gradeOf,
  renderInventorySummaryPdf,
  roman,
  summarizeInventory,
  summarySignatures,
  type InventorySummaryPrintInput,
  type SummaryItemInput,
} from '../src/modules/assets/asset-inventory-summary';
import {
  buildInventorySummaryTemplateData,
  defaultInventorySummaryDocument,
  inventorySummarySignaturePositions,
} from '../src/modules/assets/asset-inventory-summary-template';
import { vnMoneyWords, vnNumberWords } from '../src/common/utils/vn-number-words';
import { AssetBooksService } from '../src/modules/assets/asset-books.service';
import { AssetInventoryService } from '../src/modules/assets/asset-inventory.service';
import { AssetsService } from '../src/modules/assets/assets.service';

const item = (o: Partial<SummaryItemInput>): SummaryItemInput => ({
  modelId: 1, modelCode: 'L001', modelName: 'Laptop Dell', modelGroup: 'Laptop', modelPrice: 8_800_000, categoryCode: 'CNTT-MT', categoryName: 'Máy tính',
  name: 'Laptop Dell', unit: 'Cái', qty: 1, cost: 8_800_000, expected: true, found: true, result: 'KHOP', increased: false,
  actualCondition: '', bookCondition: 'TOT', qualityGrade: null, bookStatus: 'DANG_SU_DUNG', resolution: '', ...o,
});

test('tổng hợp kiểm kê: nhóm theo danh mục → mẫu máy, đầu năm = sổ sách − tăng + giảm, chênh lệch, phân cấp, phân bố', () => {
  const { sections, total } = summarizeInventory(
    [
      item({}),
      item({ increased: true, qualityGrade: 3, bookCondition: 'KHA' }),
      item({ found: false, result: 'THIEU', cost: 8_800_000 }),
      item({ actualCondition: 'HONG', result: 'SAI_TINH_TRANG', bookStatus: 'CHO_THANH_LY' }),
      item({ expected: false, result: 'THUA', bookStatus: 'TRONG_KHO' }),
      item({ modelId: 2, modelCode: 'L010', modelName: 'Laptop HP', cost: 8_800_000, modelPrice: 0, result: 'SAI_VI_TRI', resolution: 'DIEU_CHUYEN', bookStatus: 'DANG_SUA_CHUA' }),
      item({ modelId: 3, modelCode: 'C002', modelName: 'Máy tính bàn i3', modelGroup: 'Máy tính bàn', modelPrice: 7_000_000, cost: 7_000_000, qty: 3 }),
      item({ modelId: null, modelCode: '', modelName: '', modelGroup: '', categoryName: 'Thiết bị khác', categoryCode: 'CNTT-KHAC', name: 'Bộ lưu điện', cost: 2_000_000 }),
      item({ modelId: null, modelCode: '', modelName: '', modelGroup: '', categoryName: '', categoryCode: '', name: '', expected: false, result: 'KHONG_RO', cost: 0 }),
    ],
    [{ modelId: 1, modelCode: 'L001', modelName: 'Laptop Dell', modelGroup: 'Laptop', modelPrice: 0, categoryCode: 'CNTT-MT', categoryName: 'Máy tính', name: 'Laptop Dell', unit: 'Cái', qty: 1 }],
  );
  // Nhóm sắp theo mã loại rồi tên nhóm; "chưa có hồ sơ" luôn cuối
  assert.deepEqual(sections.map((s) => s.name), ['Thiết bị khác', 'Laptop', 'Máy tính bàn', 'Tài sản chưa có hồ sơ']);
  const laptop = sections[1]!;
  assert.deepEqual(laptop.rows.map((r) => r.code), ['L001', 'L010']);
  const l001 = laptop.rows[0]!;
  assert.equal(l001.book, 4); // 4 dòng trong sổ (1 thừa không tính)
  assert.equal(l001.increase, 1);
  assert.equal(l001.decrease, 1);
  assert.equal(l001.opening, 4 - 1 + 1);
  assert.equal(l001.real, 4); // 3 thấy trong sổ + 1 thừa
  assert.equal(l001.realCost, 4 * 8_800_000);
  assert.equal(l001.surplus, 1);
  assert.equal(l001.shortage, 1);
  assert.equal(l001.g1, 2); // tình trạng sổ Tốt (gồm dòng thừa)
  assert.equal(l001.g3, 1); // cấp chất lượng trong hồ sơ ưu tiên hơn tình trạng sổ
  assert.equal(l001.g5, 1); // tình trạng thực tế khi kiểm kê ưu tiên nhất
  assert.equal(l001.storeUnit, 1);
  assert.equal(l001.dispose, 1);
  assert.match(l001.note, /Khác tình trạng 1/);
  const l010 = laptop.rows[1]!;
  assert.equal(l010.factory, 1);
  assert.equal(l010.transfer, 1);
  assert.match(l010.note, /Sai vị trí 1/);
  assert.equal(l010.unitPrice, 8_800_000); // mẫu máy không có đơn giá → nguyên giá bình quân
  const pc = sections[2]!.rows[0]!;
  assert.equal(pc.book, 3);
  assert.equal(pc.real, 3);
  assert.equal(sections[0]!.rows[0]!.name, 'Bộ lưu điện');
  assert.equal(sections[3]!.surplus, 1);
  // Dòng cộng nhóm và tổng cộng khớp tổng các dòng
  assert.equal(laptop.real, 5);
  assert.equal(total.real, sections.reduce((s, x) => s + x.real, 0));
  assert.equal(total.realCost, 4 * 8_800_000 + 8_800_000 + 7_000_000 + 2_000_000);
});

test('phân cấp chất lượng, số La Mã và khối chữ ký Hội đồng', () => {
  assert.equal(gradeOf({ actualCondition: 'KEM', qualityGrade: 1, bookCondition: 'TOT' }), 4);
  assert.equal(gradeOf({ actualCondition: '', qualityGrade: 2, bookCondition: 'HONG' }), 2);
  assert.equal(gradeOf({ actualCondition: '', qualityGrade: null, bookCondition: 'TRUNG_BINH' }), 3);
  assert.equal(gradeOf({ actualCondition: '', qualityGrade: null, bookCondition: '' }), null);
  assert.deepEqual([1, 4, 9, 12].map(roman), ['I', 'IV', 'IX', 'XII']);
  const sigs = summarySignatures(
    [{ name: 'Phạm Văn Đoan', role: 'Chủ tịch HĐKK' }, { name: 'Lê Quang Tuấn', role: 'Phụ trách CNTT' }, { name: 'Ngô Văn Thủy', role: 'Thư ký tổ kiểm kê' }, { name: 'Trịnh Văn Viên', role: 'Tổ kiểm kê' }, { name: 'Nguyễn A', role: 'tổ kiểm kê' }],
    { creatorName: 'X', approverName: 'Y' },
  );
  assert.deepEqual(sigs.map((s) => s.title), ['Phụ trách CNTT', 'Thư ký tổ kiểm kê', 'Tổ kiểm kê', 'Chủ tịch HĐKK']);
  assert.deepEqual(sigs[2]!.names, ['Trịnh Văn Viên', 'Nguyễn A']);
  assert.deepEqual(summarySignatures([], { creatorName: 'Người A', approverName: 'Giám đốc B' }).map((s) => s.names[0]), ['Người A', 'Giám đốc B']);
});

test('mẫu tổng hợp chỉnh sửa: chức danh lấy từ thiết kế, thành viên mới và dữ liệu Hội đồng cũ đều ánh xạ được', () => {
  const document = defaultInventorySummaryDocument();
  const chairTitle = document.pages![0]!.elements.find((element) => element.id === 'signature-title-chair')!;
  chairTitle.text = 'CHỦ TỊCH HỘI ĐỒNG THEO THIẾT KẾ';
  const positions = inventorySummarySignaturePositions(document);
  assert.equal(positions.find((position) => position.key === 'chair')?.title, 'CHỦ TỊCH HỘI ĐỒNG THEO THIẾT KẾ');

  const { sections, total } = summarizeInventory([item({})]);
  const input: InventorySummaryPrintInput = {
    parentOrgName: 'Cục', hospitalName: 'Bệnh viện', title: 'Bảng tổng hợp', subtitle: 'Đợt kiểm kê', scopeText: 'Toàn viện',
    snapshotDate: '2026-12-08', placeDateText: 'TP. Hồ Chí Minh', draft: false, sections, total, signatures: [],
  };
  const prepared = buildInventorySummaryTemplateData(input, [
    { userId: 8, positionKey: 'chair', name: 'Nguyễn Văn A', rank: 'T1', role: 'Chức vụ hồ sơ không thay chức danh ký' },
    { name: 'Trần Văn B', role: 'Phụ trách CNTT' }, // dữ liệu cũ không có userId / positionKey
  ], document);
  assert.equal(prepared.canRender, true);
  const signatures = prepared.data.signatureSlots as Record<string, { names: string }>;
  assert.equal(signatures.chair?.names, 'T1 Nguyễn Văn A');
  assert.equal(signatures.it?.names, 'Trần Văn B');

  const incompatible = defaultInventorySummaryDocument();
  incompatible.pages![0]!.elements = incompatible.pages![0]!.elements.filter((element) => element.id !== 'signature-title-chair' && element.id !== 'signature-names-chair');
  const legacyChair = buildInventorySummaryTemplateData(input, [{ name: 'Nguyễn Văn A', role: 'Chủ tịch HĐKK' }], incompatible);
  assert.equal(legacyChair.canRender, false, 'thiết kế thiếu vị trí ký phải quay về PDF hệ thống');
});

test('committee mới lưu snapshot cán bộ, khoá vị trí + tên vị trí lúc lưu; committee cũ giữ nguyên chức danh ký', () => {
  const service = Object.create(AssetInventoryService.prototype) as unknown as {
    cleanCommittee: (value: unknown) => Array<Record<string, unknown>>;
  };
  const cleaned = service.cleanCommittee([
    { userId: 17, name: '  Nguyễn  Văn A ', position: 'Bác sĩ · Trưởng khoa', positionKey: 'chair', role: 'Vai trò gửi từ giao diện sai', rank: 'T1', signTitle: 'CHỦ TỊCH HĐKK' },
    { userId: 18, name: 'Lê C', positionKey: 'slot_6', signTitle: 'KẾ TOÁN' },
    { userId: 19, name: 'Phạm D', positionKey: 'Khoá Sai!', role: 'Uỷ viên' },
    { name: 'Trần Văn B', position: 'Kế toán', role: 'Uỷ viên', rank: 'U4', signTitle: 'Ban Tài chính' },
  ]);
  assert.deepEqual(cleaned, [
    { name: 'Nguyễn Văn A', position: 'Bác sĩ · Trưởng khoa', role: 'Chủ tịch hội đồng', userId: 17, positionKey: 'chair', rank: 'T1', signTitle: 'CHỦ TỊCH HĐKK' },
    { name: 'Lê C', position: '', role: 'Uỷ viên', userId: 18, positionKey: 'slot_6', signTitle: 'KẾ TOÁN' },
    { name: 'Phạm D', position: '', role: 'Uỷ viên', userId: 19 },
    { name: 'Trần Văn B', position: 'Kế toán', role: 'Uỷ viên', rank: 'U4', signTitle: 'Ban Tài chính' },
  ]);
});

test('vị trí ký không cố định: thêm / đổi tên / bỏ ngay trong mẫu, form và bản in theo mẫu', () => {
  const document = defaultInventorySummaryDocument();
  const els = document.pages![0]!.elements;
  // bỏ vị trí "Ban Tài chính"
  document.pages![0]!.elements = els.filter((e) => e.meta?.['inventorySignatureTitleKey'] !== 'finance' && e.meta?.['inventorySignatureNameKey'] !== 'finance');
  const chair = document.pages![0]!.elements.find((e) => e.meta?.['inventorySignatureTitleKey'] === 'chair')!;
  // thêm vị trí mới bằng nút "+ Vị trí ký" (ô chức danh có khoá) — đặt bên phải Chủ tịch
  document.pages![0]!.elements.push(
    { id: 'kt-title', type: 'text', x: chair.x + chair.w + 2, y: chair.y, w: 40, h: 6, text: 'KẾ TOÁN', meta: { inventorySignatureTitleKey: 'slot_6' } },
    { id: 'kt-names', type: 'text', x: chair.x + chair.w + 3, y: chair.y + 20, w: 38, h: 9, text: '{signatureSlots.slot_6.names}' },
    // vị trí tự thêm chỉ bằng biến tên — chức danh lấy từ ô chữ phía trên cùng cột
    { id: 'tb-title', type: 'text', x: 10, y: 120, w: 40, h: 6, text: 'TRƯỞNG BAN KIỂM KÊ' },
    { id: 'tb-names', type: 'text', x: 10, y: 140, w: 40, h: 9, text: '{signatureSlots.truong_ban.names}' },
  );
  const positions = inventorySummarySignaturePositions(document);
  const keys = positions.map((p) => p.key);
  assert.ok(!keys.includes('finance'), 'vị trí đã xoá khỏi mẫu không còn trong danh sách');
  assert.ok(keys.includes('slot_6') && keys.includes('truong_ban'));
  assert.equal(positions.find((p) => p.key === 'slot_6')!.title, 'KẾ TOÁN');
  assert.deepEqual(positions.find((p) => p.key === 'truong_ban'), { key: 'truong_ban', title: 'TRƯỞNG BAN KIỂM KÊ', role: 'Chủ tịch hội đồng', chair: true });
  assert.ok(keys.indexOf('chair') < keys.indexOf('slot_6'), 'thứ tự theo vị trí trái → phải trong mẫu');

  const { sections, total } = summarizeInventory([item({})]);
  const input: InventorySummaryPrintInput = { parentOrgName: '', hospitalName: '', title: 'T', subtitle: '', scopeText: '', snapshotDate: '2026-12-08', placeDateText: '', draft: false, sections, total, signatures: [] };
  const prepared = buildInventorySummaryTemplateData(input, [{ userId: 3, name: 'Lê C', rank: 'U4', positionKey: 'slot_6', signTitle: 'KẾ TOÁN' }], document);
  assert.equal(prepared.canRender, true);
  assert.equal((prepared.data.signatureSlots as Record<string, { names: string }>).slot_6?.names, 'U4 Lê C');

  // bản in hệ thống: vị trí mới in theo tên đã chụp lúc lưu, Chủ tịch vẫn cuối
  const sigs = summarySignatures([
    { name: 'Phạm Văn Đoan', positionKey: 'chair', signTitle: 'CHỦ TỊCH HĐKK' },
    { name: 'Lê C', rank: 'U4', positionKey: 'slot_6', signTitle: 'KẾ TOÁN' },
    { name: 'Ngô D', positionKey: 'slot_7', signTitle: 'KẾ TOÁN' },
  ], { creatorName: '', approverName: '' });
  assert.deepEqual(sigs.map((x) => x.title), ['KẾ TOÁN', 'KẾ TOÁN', 'CHỦ TỊCH HĐKK']);
  assert.deepEqual(sigs[0]!.names, ['U4 Lê C']);
});

test('bố cục bản in: A4 ngang, tiêu đề 3 tầng + dòng đánh số lặp mỗi trang, 24 cột, chữ dọc', () => {
  const { sections, total } = summarizeInventory([item({}), item({ modelId: 3, modelCode: 'C002', modelGroup: 'Máy tính bàn' })]);
  const doc = buildInventorySummaryDoc({ parentOrgName: 'Cục Hậu cần', hospitalName: 'Bệnh viện', title: 'BẢNG TỔNG HỢP KIỂM KÊ TRANG BỊ CNTT', subtitle: 'Đợt 1', scopeText: '', snapshotDate: '2026-08-28', placeDateText: 'Ngày 28 tháng 08 năm 2026', draft: false, sections, total, signatures: [{ title: 'Chủ tịch HĐKK', names: ['A'] }] });
  assert.equal(doc.pageOrientation, 'landscape');
  const table = (doc.content as Array<{ table?: { headerRows: number; widths: unknown[]; body: unknown[][] } }>).find((c) => c.table)!.table!;
  assert.equal(table.headerRows, 4);
  assert.equal(table.widths.length, 24);
  for (const row of table.body) assert.equal(row.length, 24);
  const flat = JSON.stringify(table.body.slice(0, 4));
  assert.match(flat, /Số lượng KK 0h\\nngày 28\.08\.2026/);
  assert.match(flat, /01\.01\.2026/);
  assert.match(flat, /rotate\(-90\)/);
  // 2 nhóm (I, II) + 2 dòng + tổng cộng
  assert.equal(table.body.length, 4 + 2 + 2 + 1);
  assert.match(JSON.stringify(table.body.at(-1)), /TỔNG CỘNG/);
});

test('đọc số tiền bằng chữ tiếng Việt (linh, mốt, tư, lăm, không trăm, tỷ)', () => {
  assert.equal(vnNumberWords(0), 'không');
  assert.equal(vnNumberWords(15), 'mười lăm');
  assert.equal(vnNumberWords(21), 'hai mươi mốt');
  assert.equal(vnNumberWords(24), 'hai mươi tư');
  assert.equal(vnNumberWords(105), 'một trăm linh năm');
  assert.equal(vnNumberWords(1050), 'một nghìn không trăm năm mươi');
  assert.equal(vnNumberWords(1_001_000), 'một triệu không trăm linh một nghìn');
  assert.equal(vnNumberWords(2_000_000_005), 'hai tỷ không trăm linh năm');
  assert.equal(vnNumberWords(1_000_000_000_000), 'một nghìn tỷ');
  assert.equal(vnMoneyWords(8_579_592_573), 'Tám tỷ năm trăm bảy mươi chín triệu năm trăm chín mươi hai nghìn năm trăm bảy mươi ba đồng');
  assert.equal(vnMoneyWords(398_418_150), 'Ba trăm chín mươi tám triệu bốn trăm mười tám nghìn một trăm năm mươi đồng');
});

test('Thành tiền: đợt chưa quét → tạm tính theo sổ sách; đã quét → theo tài sản thấy; dòng Bằng chữ; khối ký kiểu mẫu Excel', () => {
  const unscanned = [item({ found: false, result: '' }), item({ found: false, result: '', cost: 1_200_000 })];
  assert.equal(summarizeInventory(unscanned).total.realCost, 0);
  const byBook = summarizeInventory(unscanned, [], { valueByBook: true });
  assert.equal(byBook.total.realCost, 10_000_000);
  assert.equal(byBook.total.real, 0, 'SL thực tế vẫn để trống khi chưa kiểm');
  // tài sản không có đơn giá mẫu → đơn giá suy từ nguyên giá sổ sách
  const noPrice = summarizeInventory([item({ modelPrice: 0, found: false, result: '', cost: 3_000_000 })], [], { valueByBook: true });
  assert.equal(noPrice.sections[0]!.rows[0]!.unitPrice, 3_000_000);
  const scanned = summarizeInventory([item({}), item({ found: false, result: 'THIEU' })]);
  assert.equal(scanned.total.realCost, 8_800_000);

  const sigs = summarySignatures(
    [
      { name: 'Phạm Văn Đoan', rank: 'T4', role: 'Chủ tịch hội đồng', signTitle: 'Chủ tịch HĐKK' },
      { name: 'Lê Quang Tuấn', rank: 'T1', role: 'Uỷ viên', signTitle: 'Phụ trách CNTT' },
      { name: 'Ngô Văn Thủy', rank: 'T1', role: 'Thư ký', signTitle: 'Thư ký tổ kiểm kê' },
      { name: 'Trịnh Văn Viên', rank: 'T2', role: 'Uỷ viên', signTitle: 'Tổ kiểm kê' },
      { name: 'Lê Thị Hồng Phúc', rank: 'U4', role: 'Uỷ viên', signTitle: 'Ban Tài chính' },
    ],
    { creatorName: '', approverName: '' },
  );
  assert.deepEqual(sigs.map((s) => s.title), ['Phụ trách CNTT', 'Thư ký tổ kiểm kê', 'Tổ kiểm kê', 'Ban Tài chính', 'Chủ tịch HĐKK']);
  assert.deepEqual(sigs.map((s) => s.names[0]), ['T1 Lê Quang Tuấn', 'T1 Ngô Văn Thủy', 'T2 Trịnh Văn Viên', 'U4 Lê Thị Hồng Phúc', 'T4 Phạm Văn Đoan']);
  // dữ liệu cũ {name, role, position} vẫn in được
  assert.deepEqual(summarySignatures([{ name: 'pvminh', role: 'ủy viên', position: 'nhanvien' }], { creatorName: '', approverName: '' }), [{ title: 'ủy viên', names: ['pvminh'] }]);

  const doc = buildInventorySummaryDoc({ parentOrgName: 'Cục', hospitalName: 'BV', title: 'T', subtitle: '', scopeText: '', snapshotDate: '2026-12-08', placeDateText: 'Ngày 08 tháng 12 năm 2026', draft: true, valueByBook: true, ...byBook, signatures: sigs });
  const flat = JSON.stringify(doc.content);
  assert.match(flat, /Thành tiền:/);
  assert.match(flat, /10\.000\.000 đồng \(tạm tính theo sổ sách/);
  assert.match(flat, /Bằng chữ:.*Mười triệu đồng\./);
  assert.doesNotMatch(flat, /Ký, ghi rõ họ tên/);
  assert.match(flat, /PHỤ TRÁCH CNTT.*THƯ KÝ TỔ KIỂM KÊ.*TỔ KIỂM KÊ.*BAN TÀI CHÍNH.*CHỦ TỊCH HĐKK/);
  // 5 người chung một hàng chức danh
  const sigBlock = (doc.content as Array<{ stack?: Array<{ columns?: unknown[] }> }>).at(-1)!.stack!;
  assert.equal(sigBlock.filter((x) => x.columns).length, 1);
  assert.equal(sigBlock[1]!.columns!.length, 5);
  // ô "-" của Thành tiền canh giữa, không dạt mép phải
  const table = (doc.content as Array<{ table?: { body: Array<Array<{ text?: string; alignment?: string }>> } }>).find((c) => c.table)!.table!;
  const realCostCol = 5 + 5;
  const row = table.body[5]!;
  assert.equal(row[realCostCol]!.alignment, 'right');
  const empty = buildInventorySummaryDoc({ parentOrgName: '', hospitalName: '', title: 'T', subtitle: '', scopeText: '', snapshotDate: '2026-12-08', placeDateText: '', draft: true, ...summarizeInventory(unscanned), signatures: sigs });
  const cell = (empty.content as Array<{ table?: { body: Array<Array<{ text?: string; alignment?: string }>> } }>).find((c) => c.table)!.table!.body[5]![realCostCol]!;
  assert.deepEqual([cell.text, cell.alignment], ['-', 'center']);
});

test('render PDF nhiều trang (chữ dọc SVG dùng font Times tiếng Việt)', async () => {
  const many = Array.from({ length: 120 }, (_, i) => item({ modelId: i + 1, modelCode: `C${String(i + 1).padStart(3, '0')}`, modelName: `Máy tính bàn Core i${i % 9} thế hệ ${i}`, modelGroup: i % 2 ? 'Máy tính bàn' : 'Laptop' }));
  const { sections, total } = summarizeInventory(many);
  const buf = await renderInventorySummaryPdf({ parentOrgName: 'CỤC HẬU CẦN - KỸ THUẬT QĐ34', hospitalName: 'BỆNH VIỆN QUÂN Y 4', title: 'BẢNG TỔNG HỢP KIỂM KÊ TRANG BỊ CNTT', subtitle: 'Kiểm kê 2026', scopeText: 'Sổ CNTT', snapshotDate: '2026-08-28', placeDateText: 'Ngày 28 tháng 08 năm 2026', draft: true, sections, total, signatures: summarySignatures([{ name: 'Phạm Văn Đoan', rank: 'T4', role: 'Chủ tịch', signTitle: 'Chủ tịch HĐKK' }, { name: 'Lê Quang Tuấn', rank: 'T1', signTitle: 'Phụ trách CNTT' }, { name: 'Ngô Văn Thủy', rank: 'T1', role: 'Thư ký', signTitle: 'Thư ký tổ kiểm kê' }, { name: 'Trịnh Văn Viên', rank: 'T2', signTitle: 'Tổ kiểm kê' }, { name: 'Lê Thị Hồng Phúc', rank: 'U4', signTitle: 'Ban Tài chính' }], { creatorName: '', approverName: '' }) });
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(buf);
  assert.ok(pdf.getPageCount() > 1);
  const { width, height } = pdf.getPage(0).getSize();
  assert.ok(width > height);
});

test('đợt kiểm kê thật trên CSDL (PGlite): đọc dữ liệu đợt, không ghi gì, in được PDF', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const run = async (file: string) => {
    for (const part of readFileSync(resolve(__dirname, '../drizzle', file), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  };
  for (const m of ['0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0007_kiem_ke_tai_san.sql', '0049_so_thiet_bi_cntt.sql', '0050_so_thiet_bi_lien_ket.sql', '0051_so_quan_ly_tai_san.sql', '0053_tang_cuong_toan_ven_tai_san.sql', '0054_bo_rang_buoc_xoa_mem_tai_san.sql', '0074_dong_bo_kiem_ke_tai_san.sql']) await run(m);
  await pg.exec(`
    INSERT INTO departments (id, code, name) VALUES (901, '15', 'A1 - Khoa Nội tổng hợp');
    INSERT INTO asset_models (id, code, name, group_name, unit, unit_price, book_id) VALUES (1, 'L001', 'Laptop Dell Vostro', 'Laptop', 'Cái', 8800000, (select id from asset_books where code='CNTT'));
    INSERT INTO assets (id, code, name, department_id, book_id, model_id, original_cost, acquisition_date, condition, quality_grade, status) VALUES
      (1, 'CNTT-MT-000001', 'Laptop Dell Vostro', 901, (select id from asset_books where code='CNTT'), 1, 8800000, '2024-03-01', 'TOT', 1, 'DANG_SU_DUNG'),
      (2, 'CNTT-MT-000002', 'Laptop Dell Vostro', 901, (select id from asset_books where code='CNTT'), 1, 8800000, '2026-05-01', 'TOT', 3, 'DANG_SU_DUNG'),
      (3, 'CNTT-MT-000003', 'Laptop Dell Vostro', 901, (select id from asset_books where code='CNTT'), 1, 8800000, '2023-01-01', 'TOT', 1, 'DA_THANH_LY');
    INSERT INTO asset_inventories (id, code, name, status, scope, snapshot_at, committee, created_by_name)
      VALUES (1, 'KK-2026-01', 'Kiểm kê CNTT 2026', 'HOAN_TAT', jsonb_build_object('bookIds', jsonb_build_array((select id from asset_books where code='CNTT'))), '2026-08-27T17:00:00Z',
        '[{"name":"Phạm Văn Đoan","role":"Chủ tịch HĐKK"},{"name":"Lê Quang Tuấn","role":"Phụ trách CNTT"}]', 'Quản trị');
    INSERT INTO asset_inventory_items (inventory_id, asset_id, expected, book_department_id, book_status, book_condition, book_cost, check_state, result)
      VALUES (1, 1, true, 901, 'DANG_SU_DUNG', 'TOT', 8800000, 'CO', 'KHOP'), (1, 2, true, 901, 'DANG_SU_DUNG', 'TOT', 8800000, 'KHONG_THAY', 'THIEU');
    INSERT INTO asset_transactions (id, code, type, tx_date, status, approved_at) VALUES (1, 'TL-1', 'THANH_LY', '2026-04-01', 'DA_DUYET', now());
    INSERT INTO asset_transaction_items (transaction_id, asset_id) VALUES (1, 3);
  `);
  const before = (await pg.query<{ c: string }>(`select md5(string_agg(t::text, '|' order by t::text)) c from (select * from asset_inventory_items) t`)).rows[0]!.c;
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const books = new AssetBooksService(dbs);
  const assets = new AssetsService(dbs, { publish() {} } as never, books);
  const settings = { get: async (k: string, d: unknown) => ({ 'hospital.name': 'Bệnh viện Quân y 4', 'hospital.parentName': 'Cục Hậu cần - Kỹ thuật QĐ34', 'hospital.place': 'TP. Hồ Chí Minh' })[k] ?? d } as never;
  const svc = new AssetInventoryService(dbs, assets, {} as never, settings, { publish() {} } as never);
  const admin = { id: 1, fullName: 'Quản trị', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  const r = await svc.renderSummary(1, admin);
  assert.equal(r.fileName, 'tong-hop-kiem-ke-KK-2026-01.pdf');
  assert.ok(r.buffer.subarray(0, 5).toString() === '%PDF-');

  const customDocument = defaultInventorySummaryDocument();
  customDocument.orientation = 'portrait';
  const incompatibleDocument = defaultInventorySummaryDocument();
  incompatibleDocument.orientation = 'portrait';
  incompatibleDocument.pages![0]!.elements = incompatibleDocument.pages![0]!.elements.filter((element) => element.id !== 'signature-title-chair' && element.id !== 'signature-names-chair');
  for (const [id, code, name, document] of [
    [9101, 'KK_SUMMARY_CUSTOM', 'Mẫu tổng hợp tuỳ chỉnh', customDocument],
    [9102, 'KK_SUMMARY_INCOMPATIBLE', 'Mẫu thiếu vị trí ký', incompatibleDocument],
  ] as const) {
    await pg.query(
      `INSERT INTO print_templates (id, code, name, module, doc_type, paper_size, orientation, document, is_default, active)
       VALUES ($1, $2, $3, 'ASSET', 'BANG_TONG_HOP_KIEM_KE', 'A4', 'portrait', $4::jsonb, false, true)`,
      [id, code, name, JSON.stringify(document)],
    );
  }
  const landscapeDocument = defaultInventorySummaryDocument();
  await pg.query(
    `INSERT INTO print_templates (id, code, name, module, doc_type, paper_size, orientation, document, is_default, active)
     VALUES (9103, 'KK_SUMMARY_DEFAULT', 'Mẫu tổng hợp mặc định', 'ASSET', 'BANG_TONG_HOP_KIEM_KE', 'A4', 'landscape', $1::jsonb, false, true)`,
    [JSON.stringify(landscapeDocument)],
  );

  const { PDFDocument } = await import('pdf-lib');
  const chosenTemplate = await svc.renderSummary(1, admin, { templateId: 9101 });
  assert.ok(chosenTemplate.buffer.subarray(0, 5).toString() === '%PDF-');
  const customPdf = await PDFDocument.load(chosenTemplate.buffer);
  assert.ok(customPdf.getPage(0).getWidth() < customPdf.getPage(0).getHeight(), 'templateId phải kết xuất đúng mẫu thiết kế A4 dọc');

  const designedTemplate = await svc.renderSummary(1, admin, { templateId: 9103 });
  const designedPdf = await PDFDocument.load(designedTemplate.buffer);
  assert.equal(designedPdf.getPageCount(), 1, 'bảng ít dòng, tổng tiền và chữ ký phải vừa cùng một trang A4 ngang');
  const loadPdfJs = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<{
    getDocument: (input: { data: Uint8Array }) => { promise: Promise<{
      getPage: (page: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string }> }> }>;
      destroy: () => Promise<void>;
    }> };
  }>;
  const { getDocument } = await loadPdfJs('pdfjs-dist/legacy/build/pdf.mjs');
  const parsedTemplate = await getDocument({ data: new Uint8Array(designedTemplate.buffer) }).promise;
  const designedPage = await parsedTemplate.getPage(1);
  const pageText = (await designedPage.getTextContent()).items.map((item) => item.str ?? '').join(' ');
  assert.match(pageText, /Thành tiền/);
  assert.match(pageText, /Phạm Văn Đoan/);
  await parsedTemplate.destroy();

  const staleTemplate = await svc.renderSummary(1, admin, { templateId: 9999 });
  const stalePdf = await PDFDocument.load(staleTemplate.buffer);
  assert.ok(stalePdf.getPage(0).getWidth() > stalePdf.getPage(0).getHeight(), 'mẫu đã xoá/ngừng phải quay về PDF hệ thống A4 ngang');

  const incompatible = await svc.renderSummary(1, admin, { templateId: 9102 });
  const fallbackPdf = await PDFDocument.load(incompatible.buffer);
  assert.ok(fallbackPdf.getPage(0).getWidth() > fallbackPdf.getPage(0).getHeight(), 'mẫu thiếu chữ ký tương thích phải quay về PDF hệ thống');

  const after = (await pg.query<{ c: string }>(`select md5(string_agg(t::text, '|' order by t::text)) c from (select * from asset_inventory_items) t`)).rows[0]!.c;
  assert.equal(after, before, 'in PDF hệ thống/mẫu thiết kế không được thay đổi dữ liệu kiểm kê cũ');
});
