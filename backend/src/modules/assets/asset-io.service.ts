/**
 * Nhập / xuất danh sách tài sản (Excel) — ghi tăng đầu kỳ theo SỔ QUẢN LÝ.
 *
 * Tệp mẫu chuẩn nhiều sheet: Hướng dẫn · Thiết bị (dữ liệu) · Danh mục loại · Mẫu máy · Khoa · Vị trí · DS (danh sách chọn).
 * Nhập: nhận diện cột theo tiêu đề (có dấu/không dấu, thứ tự tuỳ ý) + trường riêng của từng sổ (theo nhãn/alias),
 * tạo mới danh mục loại & mẫu máy khai báo ở sheet riêng, tự thêm vị trí chưa có (gắn khoa), tách dòng nhiều chiếc
 * thành từng tài sản (hoặc theo lô), chặn trùng mã/serial. Chạy thử trước; ghi thật là MỘT giao dịch (lỗi → không ghi gì).
 */
import { BadRequestException, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Request } from 'express';
import * as ExcelJS from 'exceljs';
import type { AccessContext } from '../../common/types/access-context';
import { DbService, type Executor } from '../../db/db.service';
import {
  assetBooks,
  assetCategories,
  assetFundingSources,
  assetLocations,
  assetModels,
  assets,
  assetSuppliers,
  departments,
  users,
  type AssetBookField,
} from '../../db/schema';
import { normalizeKey, readTabularSheet } from '../users/user-import.parser';
import { applyBookFieldValue } from './asset-books.service';
import { ASSET_CONDITION, ASSET_GROUP, ASSET_KIND, ASSET_STATUS, BOOK_COLUMN_FIELDS } from './asset-constants';
import { AssetsService, type AssetListQuery } from './assets.service';
import { METHOD_LABEL } from './depreciation';

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_ASSETS = 10_000;

type Col = { key: string; title: string; aliases: string[]; required?: boolean; example: string; width?: number; list?: string; hideWhen?: string };

/** Cột chuẩn của sheet "Thiết bị" — khoá nội bộ → các tiêu đề chấp nhận (so khớp sau normalizeKey) */
export const COLUMNS: Col[] = [
  { key: 'book', title: 'Sổ quản lý', aliases: ['so', 'soquanly', 'maso'], example: 'CNTT', width: 14, list: 'books' },
  { key: 'code', title: 'Mã tài sản', aliases: ['ma', 'mats', 'matai san', 'code', 'mataisanqlbv'], example: 'Bỏ trống = tự sinh', width: 18 },
  { key: 'modelCode', title: 'Mã mẫu máy', aliases: ['mamaumay', 'manhom', 'maloaimay', 'machungloai', 'mamau'], example: 'C001', width: 12, list: 'models' },
  { key: 'name', title: 'Tên tài sản', aliases: ['ten', 'tents', 'name', 'tenthietbi'], required: true, example: 'Máy tính để bàn Dell OptiPlex 3080', width: 34 },
  { key: 'category', title: 'Loại tài sản', aliases: ['loai', 'nhom', 'category', 'maloai', 'loaitaisan', 'loaimay'], example: 'CNTT-MT', width: 16, list: 'categories' },
  { key: 'model', title: 'Model', aliases: ['model', 'kieu', 'ky ma hieu', 'kymahieu'], example: 'OptiPlex 3080', width: 16 },
  { key: 'serialNumber', title: 'Số serial', aliases: ['serial', 'soserial', 'sn', 'so may', 'somay'], example: 'SN123456', width: 16 },
  { key: 'manufacturer', title: 'Hãng sản xuất', aliases: ['hang', 'hangsx', 'hangsanxuat', 'nhasanxuat'], example: 'Dell', width: 14 },
  { key: 'countryOfOrigin', title: 'Nước sản xuất', aliases: ['nuoc', 'nuocsx', 'xuatxu', 'nuocsanxuat'], example: 'Trung Quốc', width: 12 },
  { key: 'yearOfManufacture', title: 'Năm sản xuất', aliases: ['namsx', 'namsanxuat'], example: '2023', width: 10 },
  { key: 'supplier', title: 'Nhà cung cấp', aliases: ['ncc', 'nhacungcap'], example: 'Công ty ABC', width: 18 },
  { key: 'unit', title: 'Đơn vị tính', aliases: ['dvt', 'donvitinh'], example: 'Cái', width: 8 },
  { key: 'quantity', title: 'Số lượng', aliases: ['soluong', 'sl', 'slthucte', 'soluongthucte'], example: '1', width: 8 },
  { key: 'tracking', title: 'Cách theo dõi', aliases: ['cachtheodoi', 'theodoi'], example: 'Từng chiếc', width: 12, list: 'tracking' },
  { key: 'originalCost', title: 'Nguyên giá (1 chiếc)', aliases: ['nguyengia', 'gia', 'dongia', 'nguyengia1chiec', 'thanhtien'], example: '15000000', width: 14 },
  { key: 'fundingSource', title: 'Nguồn vốn', aliases: ['nguonvon', 'nguonkinhphi'], example: 'NSNN', width: 14, list: 'funding', hideWhen: 'funding' },
  { key: 'acquisitionDate', title: 'Ngày ghi tăng', aliases: ['ngayghitang', 'ngaymua', 'ngaytang', 'ngaynhap'], example: '15/03/2024', width: 12 },
  { key: 'inUseDate', title: 'Ngày đưa vào sử dụng', aliases: ['ngaysudung', 'ngayduavaosudung', 'ngaysd', 'ngaylapmay', 'ngaylap'], example: '20/03/2024', width: 12 },
  { key: 'department', title: 'Khoa/phòng sử dụng', aliases: ['khoa', 'phong', 'khoaphong', 'donvisudung', 'khoaphongsudung', 'makhoa'], example: 'KHTH', width: 14, list: 'departments' },
  { key: 'location', title: 'Vị trí', aliases: ['vitri', 'noidat', 'vitricuthe'], example: 'P. Kế hoạch tổng hợp', width: 22 },
  { key: 'custodian', title: 'Người giữ', aliases: ['nguoigiu', 'nguoiquanly', 'nguoisudung'], example: 'Nguyễn Văn A', width: 16 },
  { key: 'status', title: 'Trạng thái', aliases: ['trangthai'], example: 'Đang sử dụng', width: 14, list: 'statuses' },
  { key: 'condition', title: 'Tình trạng', aliases: ['tinhtrang', 'chatluong'], example: 'Tốt', width: 10, list: 'conditions' },
  { key: 'usefulLifeMonths', title: 'Thời gian sử dụng (tháng)', aliases: ['thoigiansudung', 'sothang', 'thoigiansudungthang'], example: '60', width: 10, hideWhen: 'depreciation' },
  { key: 'annualRate', title: 'Tỉ lệ hao mòn (%/năm)', aliases: ['tylehaomon', 'tilehaomon', 'tlhm', 'tylehaomonnam', 'tilehaomonnam'], example: '20', width: 10, hideWhen: 'depreciation' },
  { key: 'openingAccumulated', title: 'Hao mòn luỹ kế đầu kỳ', aliases: ['haomonluyke', 'luyke', 'haomonluykedauky', 'khauhaoluyke'], example: '6000000', width: 14, hideWhen: 'depreciation' },
  { key: 'openingDate', title: 'Ngày số dư đầu kỳ', aliases: ['ngaysodu', 'ngaysodudauky'], example: '31/12/2025', width: 12, hideWhen: 'depreciation' },
  { key: 'warrantyUntil', title: 'Bảo hành đến', aliases: ['baohanh', 'baohanhden', 'hanbaohanh'], example: '15/03/2027', width: 12 },
  { key: 'invoiceNo', title: 'Số hoá đơn', aliases: ['sohoadon', 'hoadon'], example: '', width: 12 },
  { key: 'contractNo', title: 'Số hợp đồng', aliases: ['sohopdong', 'hopdong'], example: '', width: 12 },
  { key: 'registrationNo', title: 'Số lưu hành', aliases: ['soluuhanh', 'sodangky'], example: '', width: 12, hideWhen: 'registrationNo' },
  { key: 'riskClass', title: 'Phân loại TBYT (A/B/C/D)', aliases: ['phanloaitbyt', 'loaitbyt', 'phanloaitbytabcd'], example: '', width: 10, hideWhen: 'riskClass' },
  { key: 'lastCalibrationDate', title: 'Ngày kiểm định gần nhất', aliases: ['ngaykiemdinh', 'kiemdinh', 'ngaykiemdinhgannhat'], example: '', width: 12, hideWhen: 'calibration' },
  { key: 'calibrationIntervalMonths', title: 'Chu kỳ kiểm định (tháng)', aliases: ['chukykiemdinh', 'chukykiemdinhthang'], example: '', width: 10, hideWhen: 'calibration' },
  { key: 'maintenanceIntervalMonths', title: 'Chu kỳ bảo dưỡng (tháng)', aliases: ['chukybaoduong', 'chukybaoduongthang'], example: '', width: 10, hideWhen: 'maintenance' },
  { key: 'barcode', title: 'Mã vạch riêng', aliases: ['mavach', 'barcode', 'mavachrieng', 'macu'], example: '', width: 14 },
  { key: 'specifications', title: 'Thông số kỹ thuật', aliases: ['thongso', 'thongsokythuat', 'cauhinh', 'thongsonhasanxuat', 'thongsonsx'], example: 'Core i5-10500, 8GB, SSD 256GB', width: 30 },
  { key: 'note', title: 'Ghi chú', aliases: ['ghichu', 'note'], example: '', width: 20 },
];
const BASE_ALIAS = new Map<string, string>();
for (const c of COLUMNS) for (const a of [c.title, ...c.aliases]) BASE_ALIAS.set(normalizeKey(a), c.key);

/** Cách theo dõi: từng chiếc (mỗi chiếc một mã, một tem QR) hoặc theo lô (một mã, số lượng N) */
const LOT_UNITS = new Set(['m', 'met', 'md', 'cuon', 'hop', 'goi', 'kg', 'lit', 'bo nho']);
const TRACKING = { EACH: 'Từng chiếc', LOT: 'Theo lô' };

/** Tình trạng biến động trong sổ cũ (cột "Tình Trạng" DSMay) → trạng thái hiện tại */
/** Nguồn vốn ghi theo sổ cũ → mã nguồn vốn trong danh mục (sheet Hướng dẫn của tệp nhập CNTT) */
const LEGACY_FUNDING: Record<string, { code: string; name: string }> = {
  trencap: { code: 'NSNN', name: 'Ngân sách nhà nước' },
  nsnn: { code: 'NSNN', name: 'Ngân sách nhà nước' },
  bvtucandoi: { code: 'QPTSN', name: 'Quỹ phát triển hoạt động sự nghiệp' },
  quyphattrienhoatdong: { code: 'QPTSN', name: 'Quỹ phát triển hoạt động sự nghiệp' },
  taitro: { code: 'VIEN_TRO', name: 'Viện trợ, tài trợ, biếu tặng' },
  vientro: { code: 'VIEN_TRO', name: 'Viện trợ, tài trợ, biếu tặng' },
};
/** Tên loại suy từ mã khai báo ở sheet DS / Mẫu máy khi danh mục chưa có (sau khi xoá loại cũ) */
const CATEGORY_NAMES: Record<string, string> = {
  cntt: 'Thiết bị công nghệ thông tin', cnttmaytinh: 'Máy tính', cnttmt: 'Máy tính', cnttmanhinh: 'Màn hình',
  cnttmayin: 'Máy in', vpin: 'Máy in văn phòng', cnttcamera: 'Camera, hệ thống camera giám sát',
  cnttcapketnoi: 'Cáp kết nối', cnttdaughi: 'Đầu ghi hình', cnttfirewall: 'Tường lửa (firewall)',
  cnttlaptop: 'Máy tính xách tay (laptop)', cnttmaychieu: 'Máy chiếu, màn hình trình chiếu',
  cnttmaytinhbang: 'Máy tính bảng', cnttmodem: 'Modem', cnttquetmavach: 'Máy quét mã vạch',
  cnttquetvantay: 'Máy quét vân tay', cnttserver: 'Máy chủ (server)', cnttthietbiap: 'Thiết bị phát sóng (access point)',
  cnttthietbikhac: 'Thiết bị CNTT khác', cnttkhac: 'Thiết bị CNTT khác', cnttthietbiluudien: 'Thiết bị lưu điện (UPS)',
  cnttnetwork: 'Thiết bị mạng', cnttmang: 'Thiết bị mạng', cntttivi: 'Tivi', cntttuketnoi: 'Tủ kết nối',
  cnttkios: 'Kiosk', vp: 'Văn phòng', cnttngoavivi: 'Thiết bị ngoại vi', cnttngoaivi: 'Thiết bị ngoại vi',
};
/** Phân cấp chất lượng 1–5 → tình trạng (quy ước chuyển đổi sổ cũ) */
const GRADE_CONDITION: Record<number, string> = { 1: 'TOT', 2: 'KHA', 3: 'TRUNG_BINH', 4: 'KEM', 5: 'HONG' };

const LEGACY_STATUS: Record<string, string> = {
  lapmoi: 'DANG_SU_DUNG', nangcap: 'DANG_SU_DUNG', thaythe: 'DANG_SU_DUNG', chuyenkhoa: 'DANG_SU_DUNG', nhapkhoa: 'DANG_SU_DUNG',
  dichuyen: 'DANG_SU_DUNG', dangdung: 'DANG_SU_DUNG', suachua: 'DANG_SUA_CHUA', thuhoi: 'TRONG_KHO', niemcat: 'NIEM_CAT',
  xinthanhly: 'CHO_THANH_LY', thanhly: 'CHO_THANH_LY',
};

function validDate(y: string, m: string, d: string): string {
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso) throw new Error(`ngày "${d}/${m}/${y}" không tồn tại`);
  return iso;
}
function parseDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validDate(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return validDate(m[3], m[2], m[1]);
  m = s.match(/^(\d{4})$/);
  if (m) return `${m[1]}-01-01`;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    // số seri ngày Excel
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime()) && /[a-z]/i.test(s)) return d.toISOString().slice(0, 10);
  throw new Error(`ngày "${s}" không hợp lệ (dùng dd/mm/yyyy)`);
}
const parseMoney = (v: string) => {
  const s = v.trim().replace(/\s|đ|vnd/gi, '');
  if (!s) return 0;
  // 1.250.000.000 hoặc 1,250,000,000 hoặc 1250000000.5
  const norm = /^\d{1,3}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s.replace(/,/g, '.');
  const n = Number(norm);
  if (!Number.isFinite(n) || n < 0) throw new Error(`số tiền "${v}" không hợp lệ`);
  return n;
};
/**
 * Dòng số lượng > 1: cột nguyên giá là TỔNG của cả dòng (sổ CNTT ghi thành tiền),
 * giá một chiếc = tổng / số lượng. Tiền lưu numeric(18,2): chiếc đầu tiên nhận
 * phần dư làm tròn để tổng các chiếc khớp tuyệt đối tổng dòng.
 */
const splitLineMoney = (total: number, qty: number) => {
  const unit = Math.round((total / qty) * 100) / 100;
  const first = Math.round((total - unit * (qty - 1)) * 100) / 100;
  return { unit, first };
};


/** Tìm dòng tiêu đề (trong 15 dòng đầu) và đọc các dòng dữ liệu thành bản ghi theo khoá */
function readKeyed(grid: string[][], alias: (h: string) => string | null, mustHave: string[], minCols = 2) {
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const map = (grid[i] ?? []).map((h) => alias(normalizeKey(String(h ?? '').replace(/\*/g, '').normalize('NFC'))));
    if (mustHave.some((k) => map.includes(k)) && map.filter(Boolean).length >= minCols) {
      const rows = grid
        .slice(i + 1)
        .map((cells, n) => {
          const raw: Record<string, string> = {};
          map.forEach((k, ci) => {
            if (k && raw[k] === undefined) raw[k] = String(cells?.[ci] ?? '').trim();
          });
          return { line: i + n + 2, raw };
        })
        .filter((r) => Object.values(r.raw).some(Boolean));
      return { headerIdx: i, map, rows };
    }
  }
  return null;
}
const simpleAlias = (m: Record<string, string[]>) => {
  const idx = new Map<string, string>();
  for (const [k, list] of Object.entries(m)) for (const a of list) idx.set(normalizeKey(a), k);
  return (h: string) => idx.get(h) ?? null;
};
const CATEGORY_SHEET = simpleAlias({
  code: ['Mã loại', 'ma', 'maloai', 'code'], name: ['Tên loại', 'ten', 'tenloai', 'name'], parent: ['Mã loại cha', 'maloaicha', 'loaicha', 'cha'],
  prefix: ['Tiền tố mã', 'tiento', 'tientoma'], book: ['Sổ quản lý', 'so', 'soquanly'], group: ['Nhóm', 'nhom', 'nhomtaisan'], kind: ['Phân loại', 'phanloai'],
  life: ['Thời gian sử dụng (tháng)', 'thoigiansudung', 'thoigiansudungthang'], rate: ['Tỉ lệ hao mòn (%/năm)', 'tylehaomon', 'tilehaomon', 'tilehaomonnam', 'tylehaomonnam'],
});
const MODEL_SHEET = simpleAlias({
  code: ['Mã mẫu máy', 'mamaumay', 'maloai', 'ma', 'code'], name: ['Tên mẫu máy', 'tenmaumay', 'tenmay', 'ten', 'name'], category: ['Mã loại tài sản', 'maloaitaisan', 'loaitaisan', 'loai'],
  group: ['Nhóm', 'nhom'], unit: ['Đơn vị tính', 'dvt', 'donvitinh'], price: ['Đơn giá', 'dongia', 'gia'], book: ['Sổ quản lý', 'so', 'soquanly'],
});

type Book = typeof assetBooks.$inferSelect;
type CatRef = { id: number; code: string; name: string; bookId: number | null; codePrefix: string; planned?: Record<string, unknown> };
type ModelRef = { id: number; code: string; name: string; categoryId: number | null; unit: string; unitPrice: number; bookId: number | null; planned?: Record<string, unknown> };
type LocRef = { id: number; code?: string; name: string; departmentId: number | null; planned?: Record<string, unknown> };

@Injectable()
export class AssetIoService {
  constructor(
    private readonly db: DbService,
    private readonly assetsService: AssetsService,
  ) {}

  async readUpload(req: Request): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new BadRequestException('Tệp quá lớn (tối đa 15 MB)');
      chunks.push(chunk);
    }
    if (!size) throw new BadRequestException('Chưa chọn tệp hoặc tệp rỗng');
    return Buffer.concat(chunks);
  }

  private styleHeader(row: ExcelJS.Row, color = 'FFCCFBF1') {
    row.font = { bold: true, color: { argb: 'FF0F172A' } };
    row.height = 32;
    row.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    });
  }

  private async loadBooks(executor: Executor = this.db.db): Promise<Book[]> {
    return executor.select().from(assetBooks).orderBy(asc(assetBooks.sortOrder), asc(assetBooks.id));
  }

  private findBook(books: Book[], ref: string): Book | undefined {
    const k = normalizeKey(ref);
    if (!k) return undefined;
    return books.find((b) => String(b.id) === ref.trim() || [b.code, b.name, b.shortName].some((x) => x && normalizeKey(x) === k));
  }

  /** Trường riêng của các sổ: tiêu đề/alias → trường (key trùng nhau giữa các sổ dùng chung một trường) */
  private fieldAliases(books: Book[]) {
    const byAlias = new Map<string, AssetBookField>();
    for (const b of books)
      for (const f of b.fields ?? [])
        for (const a of [f.label, f.key, ...(f.importAliases ?? [])]) {
          const k = normalizeKey(a);
          if (k && !BASE_ALIAS.has(k) && !byAlias.has(k)) byAlias.set(k, f);
        }
    return byAlias;
  }

  /* ------------------------------------------------------------ Xuất */
  async export(query: AssetListQuery, user: AccessContext) {
    const { items, summary } = await this.assetsService.list({ ...query, all: true }, user);
    const books = await this.loadBooks();
    const book = query.bookId ? books.find((b) => b.id === Number(query.bookId)) : undefined;
    // Trường riêng: của sổ đang lọc, hoặc mọi sổ (gộp theo key)
    const extraFields = [...new Map((book ? book.fields : books.flatMap((b) => b.fields ?? [])).map((f) => [f.key, f])).values()];
    const wb = new ExcelJS.Workbook();
    wb.creator = 'QLBS';
    const ws = wb.addWorksheet('Danh sách tài sản');
    ws.addRow([book ? `DANH SÁCH TÀI SẢN — ${book.name.toUpperCase()}` : 'DANH SÁCH TÀI SẢN']).font = { bold: true, size: 14 };
    ws.addRow([`Xuất lúc ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · ${items.length} tài sản`]).font = { italic: true, color: { argb: 'FF475569' } };
    ws.addRow([]);
    const cols: [string, number, (r: Record<string, unknown>) => unknown, string?][] = [
      ['STT', 6, () => ''],
      ['Sổ quản lý', 12, (r) => r.bookCode ?? ''],
      ['Mã tài sản', 18, (r) => r.code],
      ['Mã mẫu máy', 10, (r) => r.modelCode ?? ''],
      ['Tên tài sản', 36, (r) => r.name],
      ['Loại tài sản', 24, (r) => r.categoryName ?? ''],
      ...extraFields.map((f): [string, number, (r: Record<string, unknown>) => unknown] => [
        f.label,
        Math.max(10, Math.min(24, f.label.length + 2)),
        (r) => ((BOOK_COLUMN_FIELDS as readonly string[]).includes(f.key) ? r[f.key] : (r.attributes as Record<string, unknown> | null)?.[f.key]) ?? '',
      ]),
      ['Model', 16, (r) => r.model],
      ['Số serial', 16, (r) => r.serialNumber],
      ['Hãng SX', 18, (r) => r.manufacturerName ?? ''],
      ['Nước SX', 12, (r) => r.countryOfOrigin],
      ['Năm SX', 8, (r) => r.yearOfManufacture ?? ''],
      ['Nhà cung cấp', 22, (r) => r.supplierName ?? ''],
      ['ĐVT', 8, (r) => r.unit],
      ['Nguồn vốn', 18, (r) => r.fundingSourceName ?? ''],
      ['Ngày ghi tăng', 12, (r) => r.acquisitionDate ? new Date(String(r.acquisitionDate)) : '', 'dd/mm/yyyy'],
      ['Ngày sử dụng', 12, (r) => r.inUseDate ? new Date(String(r.inUseDate)) : '', 'dd/mm/yyyy'],
      ['Khoa/phòng sử dụng', 24, (r) => r.departmentName ?? ''],
      ['Vị trí', 16, (r) => r.locationName ?? ''],
      ['Người giữ', 18, (r) => r.custodianName],
      ['Trạng thái', 14, (r) => ASSET_STATUS[String(r.status)]?.label ?? r.status],
      ['Tình trạng', 11, (r) => ASSET_CONDITION[String(r.condition)] ?? r.condition],
      ['Phương pháp', 22, (r) => METHOD_LABEL[String(r.depreciationMethod)] ?? r.depreciationMethod],
      ['Tỉ lệ %/năm', 9, (r) => Number(r.annualRate ?? 0), '0.###'],
      ['Nguyên giá', 16, (r) => Number(r.originalCost ?? 0), '#,##0'],
      ['Hao mòn luỹ kế hiện tại', 16, (r) => Number(r.accumulatedDepreciation ?? 0), '#,##0'],
      ['Giá trị còn lại', 16, (r) => Number(r.bookValue ?? 0), '#,##0'],
      ['Kỳ KH gần nhất', 10, (r) => r.lastDepreciationPeriod],
      ['Bảo hành đến', 12, (r) => r.warrantyUntil ? new Date(String(r.warrantyUntil)) : '', 'dd/mm/yyyy'],
      ['Hạn kiểm định', 12, (r) => r.nextCalibrationDate ? new Date(String(r.nextCalibrationDate)) : '', 'dd/mm/yyyy'],
      ['Hạn bảo dưỡng', 12, (r) => r.nextMaintenanceDate ? new Date(String(r.nextMaintenanceDate)) : '', 'dd/mm/yyyy'],
    ];
    this.styleHeader(ws.addRow(cols.map((c) => c[0])));
    (items as Record<string, unknown>[]).forEach((r, i) => {
      const row = ws.addRow(cols.map((c, ci) => (ci === 0 ? i + 1 : c[2](r))));
      row.eachCell((cell) => (cell.border = { bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } } }));
    });
    const tr = ws.addRow(cols.map((c) => (c[0] === 'Tên tài sản' ? 'TỔNG CỘNG' : c[0] === 'Nguyên giá' ? summary.cost : c[0] === 'Hao mòn luỹ kế hiện tại' ? summary.accumulated : c[0] === 'Giá trị còn lại' ? summary.bookValue : '')));
    tr.font = { bold: true };
    cols.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c[1];
      if (c[3]) col.numFmt = c[3];
    });
    ws.views = [{ state: 'frozen', ySplit: 4, xSplit: 5 }];
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + items.length, column: cols.length } };
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), fileName: `danh-sach-tai-san-${new Date().toISOString().slice(0, 10)}.xlsx` };
  }

  /* ------------------------------------------------------------ Tệp mẫu chuẩn */
  /** Cột của sheet "Thiết bị" theo sổ: cột chuẩn (bỏ cột sổ ẩn) + trường riêng của sổ chèn sau "Loại tài sản" */
  templateColumns(book: Book | undefined): Col[] {
    const hidden = new Set(book?.hiddenFields ?? []);
    const base = COLUMNS.filter((c) => !c.hideWhen || !hidden.has(c.hideWhen));
    const extra: Col[] = (book?.fields ?? []).map((f) => ({
      key: `field:${f.key}`,
      title: f.label,
      aliases: f.importAliases ?? [],
      required: f.required,
      example: f.type === 'select' ? (f.options?.[0] ?? '') : '',
      width: Math.max(12, Math.min(26, f.label.length + 2)),
      list: f.type === 'select' && f.options?.length ? `field:${f.key}` : undefined,
    }));
    const at = base.findIndex((c) => c.key === 'category') + 1;
    return [...base.slice(0, at), ...extra, ...base.slice(at)];
  }

  async template(bookRef?: string) {
    const books = await this.loadBooks();
    const book = bookRef ? this.findBook(books, bookRef) : undefined;
    if (bookRef && !book) throw new BadRequestException(`Không có sổ quản lý "${bookRef}"`);
    const bookCond = (col: typeof assetCategories.bookId | typeof assetModels.bookId) => (book ? sql`(${col} = ${book.id} or ${col} is null)` : sql`true`);
    const [cats, models, funds, depts, locs] = await Promise.all([
      this.db.db
        .select({ id: assetCategories.id, code: assetCategories.code, name: assetCategories.name, parentId: assetCategories.parentId, codePrefix: assetCategories.codePrefix, bookId: assetCategories.bookId, group: assetCategories.group, kind: assetCategories.kind, life: assetCategories.usefulLifeMonths, rate: assetCategories.annualRate })
        .from(assetCategories)
        .where(and(eq(assetCategories.active, true), bookCond(assetCategories.bookId)))
        .orderBy(assetCategories.path),
      this.db.db
        .select({ code: assetModels.code, name: assetModels.name, categoryId: assetModels.categoryId, groupName: assetModels.groupName, unit: assetModels.unit, unitPrice: assetModels.unitPrice, bookId: assetModels.bookId })
        .from(assetModels)
        .where(and(eq(assetModels.active, true), bookCond(assetModels.bookId)))
        .orderBy(asc(assetModels.sortOrder), asc(assetModels.code)),
      this.db.db.select({ code: assetFundingSources.code, name: assetFundingSources.name }).from(assetFundingSources).where(eq(assetFundingSources.active, true)),
      this.db.db.select({ id: departments.id, code: departments.code, name: departments.name, shortName: departments.shortName }).from(departments).where(isNull(departments.deletedAt)).orderBy(asc(departments.sortOrder), asc(departments.name)),
      this.db.db.select({ name: assetLocations.name, departmentId: assetLocations.departmentId }).from(assetLocations).where(eq(assetLocations.active, true)).orderBy(asc(assetLocations.path)),
    ]);
    const catCode = new Map(cats.map((c) => [c.id, c.code]));
    const bookCode = new Map(books.map((b) => [b.id, b.code]));
    const deptCode = new Map(depts.map((d) => [d.id, d.code]));
    const cols = this.templateColumns(book);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'QLBS';
    const guide = wb.addWorksheet('Hướng dẫn', { properties: { tabColor: { argb: 'FF0D9488' } } });
    const data = wb.addWorksheet('Thiết bị', { properties: { tabColor: { argb: 'FF2563EB' } } });
    const catWs = wb.addWorksheet('Danh mục loại');
    const modelWs = wb.addWorksheet('Mẫu máy');
    const deptWs = wb.addWorksheet('Khoa');
    const locWs = wb.addWorksheet('Vị trí');
    const ds = wb.addWorksheet('DS', { state: 'hidden' });

    // ---- Danh sách chọn (sheet DS ẩn)
    const lists: Record<string, string[]> = {
      books: books.filter((b) => b.active).map((b) => b.code),
      statuses: Object.values(ASSET_STATUS).map((s) => s.label).filter((l) => !['Đã thanh lý', 'Mất'].includes(l)),
      conditions: Object.values(ASSET_CONDITION),
      tracking: [TRACKING.EACH, TRACKING.LOT],
      departments: depts.map((d) => d.code),
      categories: cats.map((c) => c.code),
      models: models.map((m) => m.code),
      funding: funds.map((f) => f.code),
      groups: Object.values(ASSET_GROUP),
      kinds: Object.values(ASSET_KIND),
    };
    for (const f of book?.fields ?? []) if (f.type === 'select' && f.options?.length) lists[`field:${f.key}`] = f.options;
    const listRef = new Map<string, string>();
    Object.entries(lists).forEach(([k, values], i) => {
      const col = ds.getColumn(i + 1);
      ds.getCell(1, i + 1).value = k;
      values.forEach((v, r) => (ds.getCell(r + 2, i + 1).value = v));
      const letter = col.letter;
      listRef.set(k, `DS!$${letter}$2:$${letter}$${Math.max(2, values.length + 1)}`);
    });
    const validate = (ws: ExcelJS.Worksheet, colIdx: number, list: string, rows = 3000) => {
      const ref = listRef.get(list);
      if (!ref || !lists[list]?.length) return;
      const letter = ws.getColumn(colIdx).letter;
      (ws as unknown as { dataValidations: { add(address: string, v: ExcelJS.DataValidation): void } }).dataValidations.add(`${letter}2:${letter}${rows}`, {
        type: 'list',
        allowBlank: true,
        formulae: [ref],
        showErrorMessage: list !== 'categories' && list !== 'models',
        errorStyle: 'warning',
        errorTitle: 'Giá trị ngoài danh sách',
        error: 'Giá trị này chưa có trong danh mục — kiểm tra lại hoặc khai báo ở sheet danh mục.',
      });
    };

    // ---- Thiết bị
    this.styleHeader(data.addRow(cols.map((c) => (c.required ? `${c.title} *` : c.title))), 'FFDBEAFE');
    const example = data.addRow(cols.map((c) => (c.key === 'book' ? (book?.code ?? c.example) : c.example)));
    example.font = { italic: true, color: { argb: 'FF94A3B8' } };
    cols.forEach((c, i) => {
      data.getColumn(i + 1).width = c.width ?? Math.max(12, c.title.length + 2);
      if (c.list) validate(data, i + 1, c.list);
      if (c.required) data.getCell(1, i + 1).font = { bold: true, color: { argb: 'FFB91C1C' } };
    });
    data.views = [{ state: 'frozen', ySplit: 1, xSplit: cols.findIndex((c) => c.key === 'name') + 1 }];
    data.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };

    // ---- Danh mục loại (đã có: nền xám — chỉ thêm dòng mới bên dưới)
    const catCols = ['Mã loại *', 'Tên loại *', 'Mã loại cha', 'Tiền tố mã', 'Sổ quản lý', 'Nhóm', 'Phân loại', 'Thời gian sử dụng (tháng)', 'Tỉ lệ hao mòn (%/năm)', 'Ghi chú'];
    this.styleHeader(catWs.addRow(catCols));
    for (const c of cats) {
      const r = catWs.addRow([c.code, c.name, c.parentId ? (catCode.get(c.parentId) ?? '') : '', c.codePrefix, c.bookId ? (bookCode.get(c.bookId) ?? '') : '', ASSET_GROUP[c.group] ?? c.group, ASSET_KIND[c.kind] ?? c.kind, c.life, Number(c.rate), 'Đã có trong hệ thống']);
      r.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }));
    }
    [14, 34, 14, 10, 12, 22, 18, 12, 12, 22].forEach((w, i) => (catWs.getColumn(i + 1).width = w));
    validate(catWs, 5, 'books');
    validate(catWs, 6, 'groups');
    validate(catWs, 7, 'kinds');
    catWs.views = [{ state: 'frozen', ySplit: 1 }];

    // ---- Mẫu máy / chủng loại (DMMay)
    this.styleHeader(modelWs.addRow(['Mã mẫu máy *', 'Tên mẫu máy *', 'Mã loại tài sản', 'Nhóm', 'Đơn vị tính', 'Đơn giá', 'Sổ quản lý', 'Ghi chú']));
    for (const m of models) {
      const r = modelWs.addRow([m.code, m.name, m.categoryId ? (catCode.get(m.categoryId) ?? '') : '', m.groupName, m.unit, Number(m.unitPrice), m.bookId ? (bookCode.get(m.bookId) ?? '') : '', 'Đã có trong hệ thống']);
      r.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }));
    }
    [12, 40, 14, 18, 8, 14, 12, 22].forEach((w, i) => (modelWs.getColumn(i + 1).width = w));
    modelWs.getColumn(6).numFmt = '#,##0';
    validate(modelWs, 3, 'categories');
    validate(modelWs, 7, 'books');
    modelWs.views = [{ state: 'frozen', ySplit: 1 }];

    // ---- Khoa (tra cứu — lấy từ hệ thống, không nhập ở đây)
    this.styleHeader(deptWs.addRow(['Mã khoa', 'Tên khoa/phòng', 'Tên viết tắt']), 'FFFEF3C7');
    for (const d of depts) deptWs.addRow([d.code, d.name, d.shortName ?? '']);
    [12, 40, 16].forEach((w, i) => (deptWs.getColumn(i + 1).width = w));

    // ---- Vị trí đã có
    this.styleHeader(locWs.addRow(['Vị trí', 'Mã khoa']), 'FFFEF3C7');
    for (const l of locs) locWs.addRow([l.name, l.departmentId ? (deptCode.get(l.departmentId) ?? '') : '']);
    [36, 12].forEach((w, i) => (locWs.getColumn(i + 1).width = w));

    // ---- Hướng dẫn
    guide.getColumn(1).width = 120;
    const title = guide.addRow([`MẪU CHUẨN GHI TĂNG ĐẦU KỲ — ${book ? book.name.toUpperCase() : 'TÀI SẢN'}`]);
    title.font = { bold: true, size: 14, color: { argb: 'FF0F766E' } };
    for (const line of [
      'Dùng để đưa nhanh tài sản ĐANG SỬ DỤNG vào phần mềm (số dư đầu kỳ). Mỗi dòng sheet "Thiết bị" = một tài sản (hoặc một lô cùng loại).',
      '',
      'QUY TẮC CHUNG',
      '• Giữ nguyên dòng tiêu đề; thứ tự cột tuỳ ý, cột không dùng có thể xoá. Cột có dấu * là bắt buộc. Dòng 2 (chữ xám) là ví dụ — xoá trước khi nhập.',
      '• Mã tài sản: để trống → hệ thống tự sinh mã duy nhất, không bao giờ đổi (vd CNTT-MT-000123) và in lên tem QR. Không tự đặt mã trùng.',
      '• "Tên máy BV" (hostname, vd A1_01) là trường riêng, có thể đổi khi máy chuyển khoa — KHÔNG dùng làm mã tài sản.',
      '• Sổ quản lý: mã sổ (CNTT, DUOC_TB, CHUNG…). Để trống → lấy sổ chọn lúc nhập, hoặc sổ của loại tài sản.',
      '• Mã mẫu máy (chủng loại/DMMay, vd C001): điền thì có thể bỏ trống Tên tài sản, Loại tài sản, Nguyên giá — lấy theo mẫu máy.',
      '• Loại tài sản / Khoa / Nguồn vốn: nhập MÃ (hoặc tên đúng như danh mục). Khoa lấy từ hệ thống (sheet Khoa) — phần mềm KHÔNG tạo khoa mới.',
      '• Vị trí: ghi tự do (vd "P. Hành chính"); vị trí chưa có sẽ được thêm và gắn với khoa của dòng đó.',
      '• Số lượng + Cách theo dõi: "Từng chiếc" (mặc định) → tách thành N tài sản, mỗi chiếc một mã/tem; "Theo lô" → một mã, số lượng N (cáp mạng tính mét, vật tư…). Dòng có serial chỉ được 1 chiếc.',
      '• Nguyên giá là giá MỘT chiếc. Ngày: dd/mm/yyyy. Số tiền: 15000000 hoặc 15.000.000.',
      '• Trạng thái: Đang sử dụng | Trong kho | Đang sửa chữa | Hỏng | Chờ thanh lý | Niêm cất. Chấp nhận cả cách ghi cũ: Lắp mới/Thay thế/Nâng cấp/Chuyển khoa → Đang sử dụng; Thu hồi → Trong kho; Sửa chữa → Đang sửa chữa.',
      '• Tài sản đã dùng nhiều năm: nhập "Hao mòn luỹ kế đầu kỳ" + "Ngày số dư đầu kỳ" (vd 31/12/2025) → hệ thống tính hao mòn tiếp từ kỳ sau.',
      '',
      'DANH MỤC',
      '• Sheet "Danh mục loại" và "Mẫu máy": dòng nền xám là danh mục ĐÃ CÓ (không sửa ở đây). Thêm loại/mẫu máy MỚI ở các dòng bên dưới — khi nhập, hệ thống tạo trước rồi mới ghi thiết bị. Cột "Sổ quản lý" để trống = dùng chung mọi sổ.',
      '• Thiết bị không có serial: hệ thống nhận ra máy đã có theo "Tên máy BV" (nếu tên đó là duy nhất trong sổ) để tránh nhập trùng.',
      '• Sheet "Khoa", "Vị trí" chỉ để tra cứu.',
      '',
      'CÁCH NHẬP',
      '• Tài sản → Danh sách tài sản → Nhập Excel → chọn sổ → chọn tệp. Hệ thống chạy thử, liệt kê lỗi từng dòng; sửa tệp và chọn lại cho đến khi hết lỗi rồi bấm Ghi.',
      '• Ghi là một lần trọn vẹn: có lỗi giữa chừng thì không ghi gì. Trùng serial/mã với tài sản đã có sẽ báo lỗi — bật "Cập nhật tài sản đã có" nếu muốn cập nhật.',
      '• Sau khi nhập: in tem QR (Tài sản → In tem), dán lên thiết bị; mọi biến động về sau (cấp phát, điều chuyển, thu hồi, sửa chữa, nâng cấp, thanh lý) lập bằng chứng từ để có lịch sử và biên bản in.',
    ])
      guide.addRow([line]).font = /^[A-ZĐ ]+$/.test(line) && line ? { bold: true, color: { argb: 'FF1E3A8A' } } : {};
    guide.addRow([]);
    guide.addRow([`Trường riêng của sổ${book ? ` "${book.name}"` : ''}:`]).font = { bold: true };
    for (const f of book?.fields ?? []) guide.addRow([`• ${f.label}${f.type === 'select' && f.options?.length ? ` — chọn: ${f.options.join(' | ')}` : f.type === 'date' ? ' — ngày dd/mm/yyyy' : f.type === 'number' ? ' — số' : ''}`]);
    if (!book) guide.addRow(['• Tải mẫu theo từng sổ (CNTT, Dược – TBYT…) để có đủ cột riêng của sổ.']);
    guide.eachRow((r) => (r.alignment = { wrapText: true, vertical: 'top' }));

    wb.views = [{ activeTab: 1, x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, visibility: 'visible' }];
    const suffix = book ? `-${book.code.toLowerCase()}` : '';
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), fileName: `mau-ghi-tang-dau-ky${suffix}.xlsx` };
  }

  /* ------------------------------------------------------------ Nhập */
  async import(buf: Buffer, fileName: string, opts: { dryRun: boolean; updateExisting: boolean; book?: string }, user: AccessContext) {
    const { grid, sheet, extra } = await readTabularSheet(buf, fileName || 'tai-san.xlsx', 'Thiết bị', ['Danh mục loại', 'Mẫu máy', 'DS']);
    const books = await this.loadBooks();
    const defaultBook = opts.book ? this.findBook(books, opts.book) : undefined;
    if (opts.book && !defaultBook) throw new BadRequestException(`Không có sổ quản lý "${opts.book}"`);
    const fieldByAlias = this.fieldAliases(books);
    const alias = (h: string): string | null => {
      if (!h) return null;
      const base = BASE_ALIAS.get(h);
      if (base) return base;
      const f = fieldByAlias.get(h);
      return f ? `field:${f.key}` : null;
    };
    const fieldDef = new Map<string, AssetBookField>();
    for (const f of fieldByAlias.values()) fieldDef.set(f.key, f);

    const parsed = readKeyed(grid, alias, ['name', 'modelCode']);
    if (!parsed) throw new BadRequestException('Không tìm thấy dòng tiêu đề — sheet "Thiết bị" cần cột "Tên tài sản" (hoặc "Mã mẫu máy") và ít nhất một cột khác. Hãy tải tệp mẫu chuẩn.');
    const body = parsed.rows;
    if (!body.length) throw new BadRequestException('Tệp không có dòng dữ liệu');
    if (body.length > 5000) throw new BadRequestException('Tối đa 5000 dòng mỗi lần nhập');

    // ---- Danh mục hiện có
    const [cats, models, locs, sups, funds, depts, people, existing] = await Promise.all([
      this.db.db.select({ id: assetCategories.id, code: assetCategories.code, name: assetCategories.name, bookId: assetCategories.bookId, codePrefix: assetCategories.codePrefix, level: assetCategories.level, path: assetCategories.path, kind: assetCategories.kind, group: assetCategories.group, depreciationMethod: assetCategories.depreciationMethod, usefulLifeMonths: assetCategories.usefulLifeMonths, annualRate: assetCategories.annualRate }).from(assetCategories),
      this.db.db.select().from(assetModels),
      this.db.db.select({ id: assetLocations.id, code: assetLocations.code, name: assetLocations.name, departmentId: assetLocations.departmentId }).from(assetLocations),
      this.db.db.select().from(assetSuppliers),
      this.db.db.select().from(assetFundingSources),
      this.db.db.select({ id: departments.id, code: departments.code, name: departments.name, shortName: departments.shortName }).from(departments).where(isNull(departments.deletedAt)),
      this.db.db.select({ id: users.id, fullName: users.fullName, username: users.username }).from(users).where(isNull(users.deletedAt)),
      this.db.db.select({ id: assets.id, code: assets.code, serialNumber: assets.serialNumber, hostname: assets.hostname, bookId: assets.bookId }).from(assets).where(isNull(assets.deletedAt)),
    ]);
    const index = <T>(list: T[], keys: (t: T) => (string | null | undefined)[]) => {
      const m = new Map<string, T>();
      for (const t of list) for (const k of keys(t)) if (k && normalizeKey(k) && !m.has(normalizeKey(k))) m.set(normalizeKey(k), t);
      return m;
    };
    const catMap = index<CatRef>(cats, (c) => [c.code, c.name]);
    const modelMap = index<ModelRef>(models, (m) => [m.code]);
    const findSup = index(sups, (c) => [c.code, c.name]);
    const findFund = index(funds, (c) => [c.code, c.name]);
    const findDept = index(depts, (c) => [c.code, c.name, c.shortName]);
    const findUser = index(people, (c) => [c.username, c.fullName]);
    const locByDept = new Map<string, LocRef>();
    for (const l of locs) {
      const k = `${l.departmentId ?? 0}|${normalizeKey(l.name)}`;
      if (!locByDept.has(k)) locByDept.set(k, l);
    }
    const locAny = index<LocRef>(locs, (l) => [l.code, l.name]);
    const codeIds = new Map(existing.map((a) => [a.code.toLowerCase(), a.id]));
    const serialIds = new Map<string, { id: number; code: string }>();
    for (const a of existing) if (a.serialNumber.trim()) serialIds.set(normalizeKey(a.serialNumber), { id: a.id, code: a.code });
    // Tên máy BV: chỉ dùng để nhận ra tài sản đã có khi tên là duy nhất trong sổ (dữ liệu cũ có thể trùng)
    const hostIds = new Map<string, { id: number; code: string } | null>();
    for (const a of existing) {
      if (!a.hostname.trim()) continue;
      const k = `${a.bookId ?? 0}|${a.hostname.trim().toLowerCase()}`;
      hostIds.set(k, hostIds.has(k) ? null : { id: a.id, code: a.code });
    }
    const seenHosts = new Map<string, number>();

    const statusByLabel = new Map<string, string>(Object.entries(ASSET_STATUS).flatMap(([k, v]) => [[normalizeKey(k), k], [normalizeKey(v.label), k]]));
    for (const [k, v] of Object.entries(LEGACY_STATUS)) if (!statusByLabel.has(k)) statusByLabel.set(k, v);
    const condByLabel = new Map(Object.entries(ASSET_CONDITION).flatMap(([k, v]) => [[normalizeKey(k), k], [normalizeKey(v), k]]));
    const groupByLabel = new Map(Object.entries(ASSET_GROUP).flatMap(([k, v]) => [[normalizeKey(k), k], [normalizeKey(v), k]]));
    const kindByLabel = new Map(Object.entries(ASSET_KIND).flatMap(([k, v]) => [[normalizeKey(k), k], [normalizeKey(v), k]]));

    // ---- Sheet "Danh mục loại": loại mới (đã có thì bỏ qua, không ghi đè)
    const catErrors: string[] = [];
    let planned = 0;
    const newCats: CatRef[] = [];
    const newFunds: { id: number; code: string; name: string }[] = [];
    /** Tạo kế hoạch loại còn thiếu từ mã khai báo (sheet DS / loại cha / Mẫu máy) — ghi cùng transaction nhập.
     *  Cần thiết khi danh mục loại cũ đã bị xoá: tệp nhập tự khai báo lại toàn bộ loại của sổ. */
    const ensureCategory = (codeRaw: string, bookHint?: Book): CatRef => {
      const hit = catMap.get(normalizeKey(codeRaw));
      if (hit) return hit;
      const code = codeRaw.trim().toUpperCase().replace(/\s+/g, ' ');
      const dash = code.indexOf('-');
      const parentCode = dash > 0 ? code.slice(0, dash) : '';
      const parent = parentCode && parentCode !== code ? ensureCategory(parentCode, bookHint) : undefined;
      const suffix = dash > 0 ? code.slice(dash + 1) : code;
      const words = suffix.split(/[\s-]+/).filter(Boolean);
      const prefix = (words.length > 1 ? words.map((w) => w[0]).join('') : suffix.slice(0, 3)).replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const ref: CatRef = {
        id: -++planned, code,
        name: CATEGORY_NAMES[normalizeKey(code)] ?? suffix.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
        bookId: bookHint?.id ?? parent?.bookId ?? null,
        codePrefix: prefix === (bookHint?.codePrefix || bookHint?.code || '') ? '' : prefix,
        planned: { parent, group: bookHint?.code === 'CNTT' || parentCode === 'CNTT' ? 'CNTT' : undefined },
      };
      catMap.set(normalizeKey(code), ref);
      if (!catMap.has(normalizeKey(ref.name))) catMap.set(normalizeKey(ref.name), ref);
      newCats.push(ref);
      return ref;
    };
    // Sheet "DS" khai báo danh sách loại hợp lệ của tệp → tạo trước các loại còn thiếu
    const dsSheet = extra?.['DS'] ? readKeyed(extra['DS'], simpleAlias({ loai: ['loai', 'loaitaisan', 'maloai'] }), ['loai'], 1) : null;
    for (const r of dsSheet?.rows ?? []) if (r.raw.loai) ensureCategory(r.raw.loai, defaultBook);
    const catSheet = extra?.['Danh mục loại'] ? readKeyed(extra['Danh mục loại'], CATEGORY_SHEET, ['code']) : null;
    for (const r of catSheet?.rows ?? []) {
      const { code, name } = r.raw;
      if (!code || catMap.has(normalizeKey(code))) continue;
      if (!name) {
        catErrors.push(`Danh mục loại dòng ${r.line}: thiếu tên loại`);
        continue;
      }
      const book = r.raw.book ? this.findBook(books, r.raw.book) : undefined; // trống = loại dùng chung mọi sổ
      const parent = r.raw.parent ? (catMap.get(normalizeKey(r.raw.parent)) ?? ensureCategory(r.raw.parent, book ?? defaultBook)) : undefined;
      if (r.raw.book && !book) catErrors.push(`Danh mục loại dòng ${r.line}: không có sổ "${r.raw.book}"`);
      const ref: CatRef = {
        id: -++planned, code: code.toUpperCase().replace(/\s+/g, '_'), name, bookId: book?.id ?? parent?.bookId ?? null, codePrefix: (r.raw.prefix || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
        planned: { parent, group: groupByLabel.get(normalizeKey(r.raw.group ?? '')), kind: kindByLabel.get(normalizeKey(r.raw.kind ?? '')), life: Number(r.raw.life) || undefined, rate: r.raw.rate ? Number(r.raw.rate.replace(',', '.')) : undefined },
      };
      catMap.set(normalizeKey(code), ref);
      catMap.set(normalizeKey(ref.code), ref);
      if (!catMap.has(normalizeKey(name))) catMap.set(normalizeKey(name), ref);
      newCats.push(ref);
    }

    // ---- Sheet "Mẫu máy": mẫu máy mới
    const newModels: ModelRef[] = [];
    const modelSheet = extra?.['Mẫu máy'] ? readKeyed(extra['Mẫu máy'], MODEL_SHEET, ['code']) : null;
    for (const r of modelSheet?.rows ?? []) {
      const { code, name } = r.raw;
      if (!code || modelMap.has(normalizeKey(code))) continue;
      if (!name) {
        catErrors.push(`Mẫu máy dòng ${r.line}: thiếu tên mẫu máy`);
        continue;
      }
      const book = r.raw.book ? this.findBook(books, r.raw.book) : undefined;
      const cat = r.raw.category ? (catMap.get(normalizeKey(r.raw.category)) ?? ensureCategory(r.raw.category, book ?? defaultBook)) : undefined;
      let price = 0;
      try {
        price = r.raw.price ? parseMoney(r.raw.price) : 0;
      } catch (e) {
        catErrors.push(`Mẫu máy dòng ${r.line}: ${(e as Error).message}`);
      }
      const ref: ModelRef = { id: -++planned, code: code.trim(), name, categoryId: cat?.id ?? null, unit: r.raw.unit || 'Cái', unitPrice: price, bookId: book?.id ?? cat?.bookId ?? null, planned: { groupName: r.raw.group ?? '' } };
      modelMap.set(normalizeKey(code), ref);
      newModels.push(ref);
    }

    // ---- Dòng thiết bị
    const newSuppliers = new Map<string, string>();
    const newLocs: LocRef[] = [];
    const results: { line: number; code: string; name: string; action: 'create' | 'update' | 'error'; errors: string[]; warnings: string[]; copies: number; data?: Record<string, unknown> }[] = [];
    const seenCodes = new Set<string>();
    const seenSerials = new Map<string, number>();
    const scopeIds = this.assetsService.canSeeAll(user) ? null : this.assetsService.scopeDeptIds(user);
    let totalAssets = 0;

    for (const r of body) {
      const raw = r.raw;
      const errors: string[] = [];
      const warnings: string[] = [];
      const d: Record<string, unknown> = {};
      const attrs: Record<string, unknown> = {};
      const set = (k: string, label: string, fn: () => unknown) => {
        try {
          const v = fn();
          if (v !== undefined) d[k] = v;
        } catch (e) {
          errors.push(`${label}: ${(e as Error).message}`);
        }
      };
      // Sổ
      let book: Book | undefined = defaultBook;
      if (raw.book) {
        book = this.findBook(books, raw.book);
        if (!book) errors.push(`Không có sổ quản lý "${raw.book}"`);
      }
      // Mẫu máy → tên, loại, đơn giá, ĐVT mặc định
      let model: ModelRef | undefined;
      if (raw.modelCode) {
        model = modelMap.get(normalizeKey(raw.modelCode));
        if (!model) errors.push(`Mã mẫu máy "${raw.modelCode}" chưa có (khai báo ở sheet "Mẫu máy")`);
        else d.modelId = model.id;
      }
      d.name = raw.name || model?.name || '';
      if (!d.name) errors.push('Thiếu tên tài sản (hoặc mã mẫu máy)');
      // Loại
      let cat: CatRef | undefined;
      if (raw.category) {
        cat = catMap.get(normalizeKey(raw.category));
        if (!cat) errors.push(`Loại "${raw.category}" không có trong danh mục (thêm ở sheet "Danh mục loại")`);
      } else if (model?.categoryId) cat = [...catMap.values()].find((c) => c.id === model!.categoryId);
      if (cat) d.categoryId = cat.id;
      book ??= books.find((b) => b.id === (cat?.bookId ?? model?.bookId));
      if (book) {
        d.bookId = book.id;
        if (!book.active) errors.push(`Sổ "${book.name}" đã ngừng sử dụng`);
        if (cat?.bookId && cat.bookId !== book.id) errors.push(`Loại "${cat.name}" thuộc sổ khác, không dùng được trong "${book.name}"`);
      }
      if (raw.code) {
        d.code = raw.code.toUpperCase();
        const lc = raw.code.toLowerCase();
        if (seenCodes.has(lc)) errors.push(`Mã ${raw.code} bị trùng trong tệp`);
        seenCodes.add(lc);
      }
      for (const k of ['model', 'serialNumber', 'countryOfOrigin', 'unit', 'invoiceNo', 'contractNo', 'registrationNo', 'barcode', 'specifications', 'note']) if (raw[k]) d[k] = raw[k];
      if (!d.unit && model?.unit) d.unit = model.unit;
      if (raw.riskClass) {
        if (!/^[ABCD]$/i.test(raw.riskClass)) errors.push('Phân loại TBYT phải là A, B, C hoặc D');
        else d.riskClass = raw.riskClass.toUpperCase();
      }
      if (raw.yearOfManufacture)
        set('yearOfManufacture', 'Năm sản xuất', () => {
          const y = Number(raw.yearOfManufacture);
          if (!(y > 1900 && y < 2100)) throw new Error('năm không hợp lệ');
          return y;
        });
      for (const k of ['acquisitionDate', 'inUseDate', 'openingDate', 'warrantyUntil', 'lastCalibrationDate']) if (raw[k]) set(k, COLUMNS.find((c) => c.key === k)!.title, () => parseDate(raw[k]));
      for (const k of ['originalCost', 'openingAccumulated']) if (raw[k]) set(k, COLUMNS.find((c) => c.key === k)!.title, () => parseMoney(raw[k]));
      if (!raw.originalCost && model?.unitPrice) {
        d.originalCost = model.unitPrice;
        warnings.push(`Nguyên giá lấy theo đơn giá mẫu máy ${model.code}`);
      }
      for (const k of ['usefulLifeMonths', 'calibrationIntervalMonths', 'maintenanceIntervalMonths']) if (raw[k]) set(k, k, () => Math.max(0, Math.trunc(Number(raw[k])) || 0));
      if (d.calibrationIntervalMonths) d.requiresCalibration = true;
      if (raw.annualRate)
        set('annualRate', 'Tỉ lệ hao mòn', () => {
          const n = Number(raw.annualRate.replace('%', '').replace(',', '.'));
          if (!(n >= 0 && n <= 100)) throw new Error('phải từ 0 đến 100');
          return n;
        });
      if (raw.fundingSource) {
        const legacy = LEGACY_FUNDING[normalizeKey(raw.fundingSource)];
        const c = findFund.get(normalizeKey(raw.fundingSource)) ?? (legacy ? findFund.get(normalizeKey(legacy.code)) : undefined);
        if (c) d.fundingSourceId = c.id;
        else if (legacy) {
          let plannedFund = newFunds.find((f) => f.code === legacy.code);
          if (!plannedFund) { plannedFund = { id: -++planned, ...legacy }; newFunds.push(plannedFund); }
          d.fundingSourceId = plannedFund.id;
        } else errors.push(`Nguồn vốn "${raw.fundingSource}" không có trong danh mục`);
      }
      if (raw.department) {
        const c = findDept.get(normalizeKey(raw.department));
        if (c) d.departmentId = c.id;
        else errors.push(`Khoa/phòng "${raw.department}" không có trong hệ thống (xem sheet Khoa)`);
      }
      if (raw.location) {
        const dept = Number(d.departmentId ?? 0);
        const k = `${dept}|${normalizeKey(raw.location)}`;
        let loc = locByDept.get(k) ?? (dept ? undefined : locAny.get(normalizeKey(raw.location)));
        if (!loc) {
          loc = { id: -++planned, name: raw.location.trim(), departmentId: dept || null, planned: {} };
          locByDept.set(k, loc);
          newLocs.push(loc);
        }
        d.locationId = loc.id;
      }
      for (const [k, role] of [['manufacturer', 'HSX'], ['supplier', 'NCC']] as const) {
        if (!raw[k]) continue;
        const c = findSup.get(normalizeKey(raw[k]));
        if (c) d[`${k}Id`] = c.id;
        else {
          newSuppliers.set(raw[k], role);
          d[`_${k}`] = raw[k];
        }
      }
      if (raw.custodian) {
        const u = findUser.get(normalizeKey(raw.custodian));
        if (u) d.custodianId = u.id;
        d.custodianName = u?.fullName ?? raw.custodian;
      }
      if (raw.status) {
        const st = statusByLabel.get(normalizeKey(raw.status));
        if (st) d.status = st;
        else errors.push(`Trạng thái "${raw.status}" không hợp lệ`);
      }
      if (raw.condition) {
        const st = condByLabel.get(normalizeKey(raw.condition));
        if (st) d.condition = st;
        else errors.push(`Tình trạng "${raw.condition}" không hợp lệ`);
      }
      // Trường riêng của sổ (cột thật hoặc attributes)
      for (const [key, value] of Object.entries(raw)) {
        if (!key.startsWith('field:') || !value) continue;
        const f = fieldDef.get(key.slice(6))!;
        try {
          const v = applyBookFieldValue(f, f.type === 'date' ? parseDate(value) : value);
          if ((BOOK_COLUMN_FIELDS as readonly string[]).includes(f.key)) d[f.key] = v;
          else attrs[f.key] = v;
          if (book && !(book.fields ?? []).some((x) => x.key === f.key)) warnings.push(`"${f.label}" không thuộc sổ ${book.code} — vẫn lưu vào hồ sơ`);
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
      for (const f of book?.fields ?? []) if (f.required && !raw[`field:${f.key}`]) errors.push(`Thiếu "${f.label}" (bắt buộc trong sổ ${book!.code})`);
      // Phân cấp chất lượng suy tình trạng khi cột Tình trạng trống; cấp 5 → trạng thái Hỏng khi trống
      const grade = Number(d.qualityGrade ?? 0);
      if (grade >= 1 && grade <= 5) {
        if (!d.condition) d.condition = GRADE_CONDITION[grade];
        if (grade === 5 && !d.status) d.status = 'HONG';
      }
      if (Object.keys(attrs).length) d.attributes = attrs;
      // Số lượng / cách theo dõi
      let qty = 1;
      if (raw.quantity) {
        qty = Math.trunc(Number(raw.quantity.replace(',', '.')));
        if (!(qty >= 1)) {
          errors.push(`Số lượng "${raw.quantity}" không hợp lệ`);
          qty = 1;
        }
      }
      const lot = raw.tracking ? normalizeKey(raw.tracking).includes('lo') : LOT_UNITS.has(normalizeKey(String(d.unit ?? '')).replace(/\d/g, ''));
      let copies = 1;
      if (qty > 1 && lot) d.quantity = qty;
      else if (qty > 1) {
        copies = qty;
        if (qty > 500) errors.push('Tối đa 500 chiếc mỗi dòng (theo dõi từng chiếc) — chia nhỏ dòng hoặc chọn "Theo lô"');
        if (raw.serialNumber) warnings.push('Dòng nhiều chiếc có 1 serial — serial giữ ở chiếc đầu tiên, các chiếc còn lại để trống');
        if (raw.code) errors.push('Dòng nhiều chiếc không được tự đặt mã — để trống cột Mã tài sản');
      }
      // Số lượng > 1: nguyên giá (và hao mòn luỹ kế) trong tệp là tổng cả dòng → chia cho số lượng.
      // Đơn giá mẫu máy (khi cột nguyên giá trống) đã là giá một chiếc nên không chia.
      if (qty > 1 && raw.originalCost && Number(d.originalCost) > 0) {
        const total = Number(d.originalCost);
        const { unit, first } = splitLineMoney(total, qty);
        d.originalCost = unit;
        if (copies > 1 && first !== unit) d.firstOriginalCost = first;
        warnings.push(`Số lượng ${qty}: nguyên giá ${total.toLocaleString('vi-VN')} là tổng cả dòng → giá một chiếc ${unit.toLocaleString('vi-VN')}`);
      }
      if (qty > 1 && raw.openingAccumulated && Number(d.openingAccumulated) > 0) {
        const { unit, first } = splitLineMoney(Number(d.openingAccumulated), qty);
        d.openingAccumulated = unit;
        if (copies > 1 && first !== unit) d.firstOpeningAccumulated = first;
      }
      if (Number(d.openingAccumulated ?? 0) > Number(d.originalCost ?? 0)) errors.push('Hao mòn luỹ kế lớn hơn nguyên giá');
      if (scopeIds && (!d.departmentId || !scopeIds.includes(Number(d.departmentId)))) errors.push('Khoa/phòng ngoài phạm vi của bạn');
      // Trùng mã / serial
      let existingId = d.code ? codeIds.get(String(d.code).toLowerCase()) : undefined;
      if (raw.serialNumber) {
        const sk = normalizeKey(raw.serialNumber);
        const prevLine = seenSerials.get(sk);
        if (prevLine) warnings.push(`Serial ${raw.serialNumber} trùng với dòng ${prevLine} trong sổ cũ — vẫn nhập, kiểm tra lại sau`);
        seenSerials.set(sk, r.line);
        const hit = serialIds.get(sk);
        if (hit && existingId && hit.id !== existingId) errors.push(`Serial ${raw.serialNumber} đang thuộc tài sản ${hit.code}`);
        if (hit && !existingId) existingId = hit.id;
      }
      let byHost = false;
      const host = String(d.hostname ?? '').trim().toLowerCase();
      if (host && copies === 1) {
        const hk = `${Number(d.bookId ?? 0)}|${host}`;
        const prev = seenHosts.get(hk);
        if (prev) warnings.push(`Tên máy BV ${String(d.hostname)} trùng với dòng ${prev} — kiểm tra lại`);
        seenHosts.set(hk, r.line);
        const hit = hostIds.get(hk);
        if (!existingId && !raw.serialNumber && !raw.code && hit) {
          existingId = hit.id;
          byHost = true;
        }
      }
      let action: 'create' | 'update' | 'error' = existingId ? 'update' : 'create';
      if (existingId && !opts.updateExisting)
        errors.push(
          d.code && codeIds.get(String(d.code).toLowerCase())
            ? `Mã ${String(d.code)} đã tồn tại (bật "Cập nhật tài sản đã có" để cập nhật)`
            : byHost
              ? `Tên máy BV ${String(d.hostname)} đã có trong sổ (bật "Cập nhật tài sản đã có" để cập nhật thay vì tạo trùng)`
              : `Serial ${raw.serialNumber} đã có trong phần mềm (bật "Cập nhật tài sản đã có" để cập nhật)`,
        );
      if (errors.length) action = 'error';
      else totalAssets += action === 'create' ? copies : 1;
      results.push({ line: r.line, code: String(d.code ?? ''), name: String(d.name ?? ''), action, errors, warnings, copies, data: { ...d, _id: existingId } });
    }
    if (totalAssets > MAX_ASSETS) catErrors.push(`Tối đa ${MAX_ASSETS} tài sản mỗi lần nhập (tệp đang tạo ${totalAssets})`);

    const summary = {
      sheet,
      total: results.length,
      create: results.filter((r) => r.action === 'create').length,
      update: results.filter((r) => r.action === 'update').length,
      error: results.filter((r) => r.action === 'error').length + catErrors.length,
      assets: totalAssets,
      newSuppliers: [...newSuppliers.keys()],
      newCategories: newCats.map((c) => `${c.code} — ${c.name}`),
      newModels: newModels.map((m) => `${m.code} — ${m.name}`),
      newLocations: newLocs.length,
      newFundingSources: newFunds.map((f) => `${f.code} — ${f.name}`),
      catalogErrors: catErrors,
      columns: parsed.map.filter((k): k is string => !!k).map((k) => (k.startsWith('field:') ? (fieldDef.get(k.slice(6))?.label ?? k) : (COLUMNS.find((c) => c.key === k)?.title ?? k))),
      book: defaultBook ? { id: defaultBook.id, code: defaultBook.code, name: defaultBook.name } : null,
    };
    const rowsOut = results.map(({ data: _d, ...r }) => r);
    if (opts.dryRun || summary.error > 0) return { dryRun: true, blocked: !opts.dryRun && summary.error > 0, summary, rows: rowsOut };

    // ---- Ghi thật: một giao dịch — danh mục mới → vị trí → hãng/NCC → tài sản
    let created = 0;
    let updated = 0;
    await this.db.db.transaction(async (tx) => {
      const idOf = new Map<number, number>(); // id tạm (âm) → id thật
      for (const c of newCats) {
        const p = c.planned as { parent?: CatRef & { level?: number; path?: string }; group?: string; kind?: string; life?: number; rate?: number };
        const parentId = p.parent ? (p.parent.id < 0 ? idOf.get(p.parent.id)! : p.parent.id) : null;
        const [parentRow] = parentId ? await tx.select().from(assetCategories).where(eq(assetCategories.id, parentId)) : [];
        const [row] = await tx
          .insert(assetCategories)
          .values({
            code: c.code, name: c.name, parentId, level: parentRow ? parentRow.level + 1 : 1, bookId: c.bookId,
            codePrefix: c.codePrefix, kind: p.kind ?? parentRow?.kind ?? 'TSCD_HUU_HINH', group: p.group ?? parentRow?.group ?? (books.find((b) => b.id === c.bookId)?.code === 'CNTT' ? 'CNTT' : 'KHAC'),
            depreciationMethod: parentRow?.depreciationMethod ?? 'STRAIGHT_LINE_YEARLY', usefulLifeMonths: p.life ?? parentRow?.usefulLifeMonths ?? 60, annualRate: p.rate ?? parentRow?.annualRate ?? 20,
            sortOrder: 100, note: 'Tạo khi nhập Excel ghi tăng đầu kỳ',
          })
          .returning({ id: assetCategories.id });
        await tx.update(assetCategories).set({ path: sql`${parentRow ? parentRow.path : '/'} || ${row.id}::text || '/'` }).where(eq(assetCategories.id, row.id));
        idOf.set(c.id, row.id);
      }
      for (const m of newModels) {
        const [row] = await tx
          .insert(assetModels)
          .values({ code: m.code, name: m.name, groupName: String(m.planned?.groupName ?? ''), unit: m.unit, unitPrice: m.unitPrice, categoryId: m.categoryId && m.categoryId < 0 ? idOf.get(m.categoryId)! : m.categoryId, bookId: m.bookId, note: 'Tạo khi nhập Excel' })
          .returning({ id: assetModels.id });
        idOf.set(m.id, row.id);
      }
      if (newLocs.length) {
        const [{ n } = { n: 0 }] = (await tx.execute<{ n: number }>(sql`select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::bigint), 0) as n from ${assetLocations} where code ~ '^VT[0-9]+$'`)).rows;
        let seq = Number(n);
        for (const l of newLocs) {
          const [row] = await tx.insert(assetLocations).values({ code: `VT${String(++seq).padStart(5, '0')}`, name: l.name, departmentId: l.departmentId, kind: 'PHONG', note: 'Tạo khi nhập Excel' }).returning({ id: assetLocations.id });
          await tx.update(assetLocations).set({ path: sql`'/' || ${row.id}::text || '/'` }).where(eq(assetLocations.id, row.id));
          idOf.set(l.id, row.id);
        }
      }
      for (const f of newFunds) {
        const [row] = await tx.insert(assetFundingSources).values({ code: f.code, name: f.name, sortOrder: 100 }).returning({ id: assetFundingSources.id });
        idOf.set(f.id, row.id);
      }
      const supIds = new Map<string, number>();
      for (const [name, role] of newSuppliers) {
        const code = normalizeKey(name).toUpperCase().slice(0, 20) || `NCC${Date.now()}`;
        const [dup] = await tx.select({ id: assetSuppliers.id }).from(assetSuppliers).where(sql`lower(${assetSuppliers.code}) = lower(${code})`);
        const id = dup?.id ?? (await tx.insert(assetSuppliers).values({ code, name, roles: [role] }).returning({ id: assetSuppliers.id }))[0].id;
        supIds.set(name, id);
      }
      for (const r of results) {
        const d = { ...r.data! };
        const id = d._id as number | undefined;
        for (const k of ['categoryId', 'modelId', 'locationId', 'fundingSourceId']) if (typeof d[k] === 'number' && (d[k] as number) < 0) d[k] = idOf.get(d[k] as number);
        for (const k of ['manufacturer', 'supplier']) if (d[`_${k}`]) d[`${k}Id`] = supIds.get(String(d[`_${k}`]));
        for (const k of Object.keys(d)) if (k.startsWith('_')) delete d[k];
        try {
          if (id) {
            if (d.attributes) {
              const [cur] = await tx.select({ attributes: assets.attributes }).from(assets).where(eq(assets.id, id));
              d.attributes = { ...(cur?.attributes ?? {}), ...(d.attributes as object) };
            }
            await this.assetsService.updateRecord(tx, id, d, user);
            updated++;
          } else {
            const ids = await this.assetsService.createRecords(tx, { ...d, copies: r.copies }, user, false, { eventTitle: 'Ghi tăng đầu kỳ (nhập Excel)' });
            created += ids.length;
          }
        } catch (e) {
          throw new BadRequestException(`Dòng ${r.line} (${String(d.name ?? '')}): ${(e as Error).message} — chưa ghi dữ liệu nào, hãy sửa tệp rồi nhập lại`);
        }
      }
    });
    this.assetsService.pingChanged('asset.created-batch', { count: created + updated });
    return { dryRun: false, summary: { ...summary, created, updated, failed: 0 }, failures: [] as { line: number; error: string }[] };
  }
}
