/**
 * ĐIỂM IN — danh mục các nút “In” trên màn hình nghiệp vụ.
 *
 * Mỗi điểm in gắn với một LOẠI CHỨNG TỪ (`docType`). Nút In ở màn hình liệt kê mọi mẫu in đang ban
 * hành cùng loại chứng từ (GET /print/choices) để người dùng chọn, xem trước, in nhiều bản và mở
 * Trình thiết kế ngay tại chỗ — không có trang “In ấn” tập trung.
 *
 * Danh mục này chỉ MÔ TẢ hợp đồng dữ liệu để trình thiết kế gợi ý trường:
 *   - `fields` / `lists`: dữ liệu màn hình tự gửi sang mẫu (mẫu không cần nguồn SQL);
 *   - `params`: tham số màn hình truyền sẵn cho nguồn SQL của mẫu (dùng `:ten` trong câu lệnh).
 * Thêm điểm in mới: khai báo một dòng ở đây + đặt <PrintButton docType="..."/> ở màn hình.
 * Loại chứng từ chưa khai báo vẫn in được (mẫu tự lấy dữ liệu bằng SQL) — chỉ thiếu gợi ý trường.
 */

export interface PrintPointField {
  key: string;
  label: string;
  type?: string;
}

export interface PrintPoint {
  docType: string;
  module: string;
  label: string;
  /** Màn hình đặt nút In (hiển thị cho người thiết kế) */
  screen: string;
  /** Có bố cục dựng sẵn khi chưa có mẫu nào */
  builtin?: boolean;
  fields?: PrintPointField[];
  lists?: Array<{ dataSource: string; label: string; fields: PrintPointField[] }>;
  params?: Array<PrintPointField & { type: 'text' | 'number' | 'date' }>;
}

const HOSPITAL: PrintPointField[] = [
  { key: 'hospitalName', label: 'Tên bệnh viện' },
  { key: 'parentOrgName', label: 'Cơ quan chủ quản' },
  { key: 'placeDateText', label: 'Địa danh, ngày … tháng … năm …' },
];

export const PRINT_POINTS: PrintPoint[] = [
  {
    docType: 'PHIEU_SUA_HSBA',
    module: 'HSBA',
    label: 'Phiếu đề nghị sửa hồ sơ bệnh án',
    screen: 'Hồ sơ bệnh án → chi tiết phiếu → In phiếu',
  },
  {
    docType: 'BIEN_BAN_TAI_SAN',
    module: 'ASSET',
    label: 'Biên bản chứng từ tài sản (giao nhận, điều chuyển, thu hồi…)',
    screen: 'Tài sản → Nghiệp vụ → chi tiết chứng từ → In biên bản',
    builtin: true,
    fields: [
      ...HOSPITAL,
      { key: 'code', label: 'Số chứng từ' },
      { key: 'title', label: 'Tiêu đề biên bản' },
      { key: 'typeLabel', label: 'Loại nghiệp vụ' },
      { key: 'decisionText', label: 'Số quyết định' },
      { key: 'fromText', label: 'Bên giao' },
      { key: 'toText', label: 'Bên nhận' },
      { key: 'reason', label: 'Lý do' },
      { key: 'itemCount', label: 'Số tài sản', type: 'integer' },
      { key: 'totalCostText', label: 'Tổng nguyên giá (chữ số)' },
      { key: 'amountTotalText', label: 'Tổng số tiền (kèm nhãn)' },
      { key: 'approvalText', label: 'Thông tin duyệt' },
      { key: 'delivererName', label: 'Người giao' },
      { key: 'receiverName', label: 'Người nhận' },
      { key: 'creatorName', label: 'Người lập' },
      { key: 'approverName', label: 'Người duyệt / thủ trưởng' },
    ],
    lists: [
      {
        dataSource: 'items',
        label: 'Danh sách tài sản của chứng từ',
        fields: [
          { key: 'code', label: 'Mã tài sản' },
          { key: 'name', label: 'Tên tài sản' },
          { key: 'nameText', label: 'Tên, model, S/N' },
          { key: 'unit', label: 'Đơn vị tính' },
          { key: 'originalCost', label: 'Nguyên giá', type: 'currency' },
          { key: 'bookValue', label: 'Giá trị còn lại', type: 'currency' },
          { key: 'amountText', label: 'Số tiền' },
          { key: 'conditionText', label: 'Tình trạng / ghi chú' },
        ],
      },
    ],
  },
  {
    docType: 'BIEN_BAN_KIEM_KE',
    module: 'ASSET',
    label: 'Biên bản kiểm kê tài sản',
    screen: 'Tài sản → Kiểm kê → chi tiết đợt → In biên bản',
    builtin: true,
    fields: [
      ...HOSPITAL,
      { key: 'code', label: 'Mã đợt kiểm kê' },
      { key: 'title', label: 'Tiêu đề' },
      { key: 'inventoryName', label: 'Tên đợt kiểm kê' },
      { key: 'snapshotText', label: 'Thời điểm kiểm kê' },
      { key: 'decisionText', label: 'Số quyết định' },
      { key: 'scopeText', label: 'Phạm vi kiểm kê' },
      { key: 'committeeText', label: 'Thành phần hội đồng' },
      { key: 'summaryText', label: 'Tổng hợp kết quả' },
      { key: 'detailNote', label: 'Ghi chú bảng chi tiết' },
      { key: 'conclusion', label: 'Kết luận' },
      { key: 'creatorName', label: 'Người lập' },
      { key: 'chairName', label: 'Chủ tịch hội đồng' },
      { key: 'approverName', label: 'Người duyệt / thủ trưởng' },
    ],
    lists: [
      {
        dataSource: 'items',
        label: 'Chi tiết kết quả kiểm kê',
        fields: [
          { key: 'stt', label: 'STT' },
          { key: 'code', label: 'Mã tài sản' },
          { key: 'nameText', label: 'Tên tài sản, S/N' },
          { key: 'placeText', label: 'Vị trí theo sổ' },
          { key: 'bookQty', label: 'SL sổ sách' },
          { key: 'bookCost', label: 'Nguyên giá sổ sách' },
          { key: 'realQty', label: 'SL thực tế' },
          { key: 'realCost', label: 'Nguyên giá thực tế' },
          { key: 'diffQty', label: 'Chênh lệch SL' },
          { key: 'diffCost', label: 'Chênh lệch nguyên giá' },
          { key: 'resultText', label: 'Kết quả / ghi chú' },
        ],
      },
    ],
  },
  {
    docType: 'BANG_TONG_HOP_KIEM_KE',
    module: 'ASSET',
    label: 'Bảng tổng hợp kiểm kê theo danh mục / mẫu máy',
    screen: 'Tài sản → Kiểm kê → chi tiết đợt → Bảng tổng hợp kiểm kê',
    builtin: true,
    fields: [
      ...HOSPITAL,
      { key: 'title', label: 'Tiêu đề bảng tổng hợp' },
      { key: 'subtitle', label: 'Tên và mã đợt kiểm kê' },
      { key: 'scopeText', label: 'Phạm vi kiểm kê' },
      { key: 'snapshotDate', label: 'Ngày chốt sổ', type: 'date' },
      { key: 'draftText', label: 'Cảnh báo đợt chưa hoàn tất' },
      { key: 'placeDateText', label: 'Địa danh, ngày … tháng … năm …' },
      { key: 'totalCostText', label: 'Tổng thành tiền' },
      { key: 'totalCostWords', label: 'Tổng tiền bằng chữ' },
      { key: 'total.book', label: 'Tổng số lượng theo sổ', type: 'integer' },
      { key: 'total.real', label: 'Tổng số lượng thực tế', type: 'integer' },
      { key: 'total.realCost', label: 'Tổng thành tiền', type: 'integer' },
      { key: 'signatureSlots.secretary.names', label: 'Người ký — Thư ký tổ kiểm kê' },
      { key: 'signatureSlots.team.names', label: 'Người ký — Tổ kiểm kê' },
      { key: 'signatureSlots.finance.names', label: 'Người ký — Ban Tài chính' },
      { key: 'signatureSlots.it.names', label: 'Người ký — Phụ trách CNTT' },
      { key: 'signatureSlots.chair.names', label: 'Người ký — Chủ tịch HĐKK' },
    ],
    lists: [
      {
        dataSource: 'rows',
        label: 'Các dòng tổng hợp kiểm kê (dòng nhóm, chi tiết, tổng cộng)',
        fields: [
          { key: 'stt', label: 'TT' },
          { key: 'code', label: 'Mã số' },
          { key: 'name', label: 'Danh mục' },
          { key: 'unit', label: 'Đơn vị tính' },
          { key: 'unitPrice', label: 'Đơn giá', type: 'integer' },
          { key: 'opening', label: 'Số lượng đầu năm', type: 'integer' },
          { key: 'increase', label: 'Tăng', type: 'integer' },
          { key: 'decrease', label: 'Giảm', type: 'integer' },
          { key: 'book', label: 'Số lượng sổ sách', type: 'integer' },
          { key: 'real', label: 'Số lượng thực tế', type: 'integer' },
          { key: 'realCost', label: 'Thành tiền', type: 'integer' },
          { key: 'surplus', label: 'Thừa', type: 'integer' },
          { key: 'shortage', label: 'Thiếu', type: 'integer' },
          ...[1, 2, 3, 4, 5].map((grade) => ({ key: `g${grade}`, label: `Chất lượng ${grade}`, type: 'integer' })),
          { key: 'storeTop', label: 'Kho cấp bộ', type: 'integer' },
          { key: 'storeUnit', label: 'Kho đơn vị', type: 'integer' },
          { key: 'factory', label: 'Cơ sở sản xuất', type: 'integer' },
          { key: 'transfer', label: 'Đề nghị điều đi', type: 'integer' },
          { key: 'dispose', label: 'Xin thanh lý', type: 'integer' },
          { key: 'note', label: 'Ghi chú' },
        ],
      },
    ],
  },
  {
    docType: 'BAO_CAO_TAI_SAN',
    module: 'ASSET',
    label: 'Báo cáo tài sản (sổ tài sản, tăng giảm, chi phí…)',
    screen: 'Tài sản → Báo cáo → In PDF',
    builtin: true,
    fields: [
      ...HOSPITAL,
      { key: 'reportKey', label: 'Mã báo cáo (so-tai-san, tang-giam…)' },
      { key: 'title', label: 'Tên báo cáo' },
      { key: 'subtitle', label: 'Điều kiện lọc / kỳ báo cáo' },
      { key: 'creatorName', label: 'Người lập biểu' },
      { key: 'director', label: 'Thủ trưởng đơn vị' },
    ],
    lists: [{ dataSource: 'rows', label: 'Dòng báo cáo (mã cột theo báo cáo đang xem)', fields: [] }],
  },
  {
    docType: 'BAO_CAO_KHOA',
    module: 'REPORT',
    label: 'Báo cáo số liệu khoa / tổng hợp toàn viện',
    screen: 'Báo cáo → In / PDF; Báo cáo → Tổng hợp toàn viện',
    builtin: true,
    fields: [
      { key: 'report.name', label: 'Tên mẫu báo cáo' },
      { key: 'report.periodLabel', label: 'Kỳ báo cáo' },
      { key: 'report.periodFrom', label: 'Từ ngày' },
      { key: 'report.periodTo', label: 'Đến ngày' },
    ],
    lists: [{ dataSource: 'rows', label: 'Dòng báo cáo (label + mã cột)', fields: [{ key: 'label', label: 'Chỉ tiêu' }] }],
    params: [
      { key: 'tu_ngay', label: 'Từ ngày của kỳ đang xem', type: 'date' },
      { key: 'den_ngay', label: 'Đến ngày của kỳ đang xem', type: 'date' },
      { key: 'khoa', label: 'ID khoa đang xem', type: 'number' },
    ],
  },
  {
    docType: 'BANG_CHAM_CONG',
    module: 'DUTY_ATTENDANCE',
    label: 'Bảng chấm công trực',
    screen: 'Chấm công trực → In',
    builtin: true,
    params: [
      { key: 'thang', label: 'Tháng đang xem (YYYY-MM)', type: 'text' },
      { key: 'tu_ngay', label: 'Ngày đầu tháng', type: 'date' },
      { key: 'den_ngay', label: 'Ngày cuối tháng', type: 'date' },
      { key: 'khoa', label: 'ID khoa đang xem (khoa đầu tiên nếu chọn nhiều)', type: 'number' },
    ],
  },
  {
    docType: 'LICH_KHAM',
    module: 'DUTY',
    label: 'Lịch khám bệnh / lịch trực',
    screen: 'Lịch khám bệnh → In',
    builtin: true,
    params: [
      { key: 'ky_id', label: 'ID kỳ lịch đang xem', type: 'number' },
      { key: 'tu_ngay', label: 'Ngày bắt đầu kỳ', type: 'date' },
      { key: 'den_ngay', label: 'Ngày kết thúc kỳ', type: 'date' },
    ],
  },
  {
    docType: 'CV_PHIEU_GIAO_VIEC',
    module: 'TASK',
    label: 'Phiếu giao việc',
    screen: 'Công việc → chi tiết → In phiếu',
    params: [{ key: 'cong_viec_id', label: 'ID công việc đang xem', type: 'number' }],
  },
  {
    docType: 'CV_BAO_CAO_TINH_HINH',
    module: 'TASK',
    label: 'Báo cáo tình hình thực hiện công việc',
    screen: 'Công việc → Báo cáo → In tình hình',
    params: [
      { key: 'tu_ngay', label: 'Từ ngày đang lọc', type: 'date' },
      { key: 'den_ngay', label: 'Đến ngày đang lọc', type: 'date' },
      { key: 'khoa', label: 'ID khoa đang lọc', type: 'number' },
    ],
  },
  {
    docType: 'CV_HIEU_SUAT_NHAN_VIEN',
    module: 'TASK',
    label: 'Báo cáo hiệu suất nhân viên',
    screen: 'Công việc → Báo cáo → In hiệu suất',
    params: [
      { key: 'tu_ngay', label: 'Từ ngày đang lọc', type: 'date' },
      { key: 'den_ngay', label: 'Đến ngày đang lọc', type: 'date' },
      { key: 'khoa', label: 'ID khoa đang lọc', type: 'number' },
    ],
  },
  {
    docType: 'TEM_TAI_SAN',
    module: 'ASSET',
    label: 'Tem tài sản (QR + mã vạch)',
    screen: 'Tài sản → In tem',
    builtin: true,
  },
];

export function printPoint(docType: string | null | undefined): PrintPoint | null {
  if (!docType) return null;
  return PRINT_POINTS.find((p) => p.docType === docType) ?? null;
}

/** Nhóm trường cho trình thiết kế từ hợp đồng dữ liệu của điểm in */
export function printPointFieldGroups(docType: string | null | undefined): Array<{
  id: string;
  kind: 'record' | 'list' | 'params';
  label: string;
  dataSource?: string;
  fields: Array<{ key: string; label: string; type: string }>;
}> {
  const p = printPoint(docType);
  if (!p) return [];
  const out: ReturnType<typeof printPointFieldGroups> = [];
  if (p.fields?.length) {
    out.push({ id: `screen.${p.docType}`, kind: 'record', label: `Dữ liệu màn hình gửi — ${p.label}`, fields: p.fields.map((f) => ({ key: f.key, label: f.label, type: f.type ?? 'text' })) });
  }
  for (const l of p.lists ?? []) {
    out.push({ id: `screen.${p.docType}.${l.dataSource}`, kind: 'list', label: `${l.label} (màn hình gửi)`, dataSource: l.dataSource, fields: l.fields.map((f) => ({ key: f.key, label: f.label, type: f.type ?? 'text' })) });
  }
  if (p.params?.length) {
    out.push({ id: `screen.${p.docType}.params`, kind: 'params', label: 'Tham số màn hình truyền sẵn (dùng :ten trong SQL)', fields: p.params.map((f) => ({ key: `params.${f.key}`, label: f.label, type: f.type })) });
  }
  return out;
}
