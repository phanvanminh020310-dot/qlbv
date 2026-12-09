# TASK-001 — Ô chọn có tìm kiếm + vị trí ký không còn cố định
Trạng thái: DAT
Nhánh: arena/001-tim-kiem-vi-tri-ky
Lần: 1

## Yêu cầu của người dùng
1. Ô "Cán bộ ký" trong Hội đồng kiểm kê đang là danh sách chọn, nhân viên nhiều nên khó chọn → cần ô **tìm kiếm nhanh**. Các chỗ tương tự (danh sách dài) cũng sửa.
2. Vị trí ký trong mẫu Bảng tổng hợp kiểm kê đang **cố định 5 vị trí** trong code → sau này muốn thêm/bớt/đổi thì phải làm được.

## Arena đã sửa
- `frontend/src/components/ui/search-select.tsx` (MỚI):
  - `SearchSelect`: chọn một hoặc nhiều, gõ không dấu vẫn tìm được, dùng ↑ ↓ Enter Esc, danh sách nổi trên cả hộp thoại (portal).
  - `SearchableSelect`: thay trực tiếp cho `<Select>`, giữ nguyên các `<option>` và `onChange(e.target.value)`.
- `inventory-form.tsx`:
  - Cán bộ ký, Vị trí ký, Phân công quét (trước dùng `datalist` bị thiếu nên không gợi ý được), Khoa/Vị trí/Loại tài sản (trước là `select multiple`) → đều có tìm kiếm.
  - Sửa lỗi: trước đây sửa đợt kiểm kê bị **mất danh sách người quét** (`memberText` bị xoá trắng). Nay giữ `memberIds`.
- Danh sách dài ở các trang tài sản, công việc, mẫu in và `crud-table` (select và multi-select) → đổi sang ô tìm kiếm.
- Vị trí ký (backend):
  - Lấy **từ chính mẫu thiết kế**: phần tử có `meta.inventorySignatureTitleKey` bất kỳ (khoá `^[a-z][a-z0-9_]{0,39}$`), **hoặc** một ô chữ chứa `{signatureSlots.<khoá>.names}`. Thứ tự: trái → phải.
  - `cleanCommittee` chấp nhận mọi khoá hợp lệ và lưu `signTitle` = tên vị trí lúc lưu.
  - Bản in hệ thống dùng tên đó.
  - Mẫu dựng sẵn bỏ dòng "(Ký, ghi rõ họ tên)".
- `print-designer.tsx`: với loại chứng từ `BANG_TONG_HOP_KIEM_KE`, tab **Chèn** có nút **"+ Vị trí ký"**. Nút này tạo ô chức danh và ô tên, đặt bên phải vị trí cuối.
- Test: `backend/test/asset-inventory-summary.test.ts`. Thêm test "vị trí ký không cố định", cập nhật 2 test cũ (bỏ vị trí = xoá cả ô chức danh lẫn ô tên).
- Arena đã kiểm nhanh:
  - tsc của frontend và backend: sạch;
  - `test/asset-inventory-summary.test.ts`: 10/10 đạt.

## Lệnh kiểm tra (Muse chạy lần lượt, dừng ở bước lỗi đầu tiên)
1. `cd backend && npm ci && npx tsc --noEmit -p tsconfig.json && npx nest build`
2. `cd backend && node --test --import tsx test/*.test.ts` → ghi số tests/pass/fail/skipped
3. `cd frontend && npm ci && npx tsc --noEmit -p tsconfig.json && npx next build`
4. Kiểm tra giao diện (Playwright hoặc tay; chụp 3 ảnh, lưu vào `.ai/handoff/img/TASK-001-*.png`):
   a. Tài sản → Kiểm kê → Lập đợt mới → Hội đồng: bấm ô "Cán bộ ký", gõ một phần tên **không dấu** (vd. `nguyen`) → danh sách lọc đúng; Enter chọn được; hộp thoại **không** bị đóng khi bấm Esc trong ô tìm.
   b. Cùng form: chọn 2 khoa ở "Khoa/phòng", chọn 2 người ở "Phân công quét" → Lưu → mở Sửa lại: vẫn còn đủ.
   c. Quản trị → Mẫu in → mẫu "Bảng tổng hợp kiểm kê" → tab Chèn → "+ Vị trí ký" → sửa chữ thành `KẾ TOÁN` → Lưu. Quay lại form Hội đồng: ô "Vị trí ký" có `KẾ TOÁN`. Chọn 1 người vào vị trí đó → Lưu → In bảng tổng hợp (theo mẫu đó) → tên in dưới `KẾ TOÁN`.
5. `git diff --check origin/main...HEAD` sạch.

## Sau khi đạt
- [x] Gộp vào main + deploy (`cd /opt/qlbs && sudo bash deploy/update.sh`), không cần migration.

## Kết quả (Muse điền)
| Bước | Kết quả | Ghi chú |
|---|---|---|
| 1 | DAT | backend tsc + Nest build |
| 2 | DAT | 301 test: 292 pass, 0 fail, 9 skipped |
| 3 | DAT | frontend tsc + Next build |
| 4a | DAT | Playwright mock API; ảnh TASK-001-4a.png |
| 4b | DAT | 2 khoa + 2 người quét còn đủ khi Sửa; ảnh TASK-001-4b.png |
| 4c | DAT | thêm KẾ TOÁN, chọn người và lưu signTitle; ảnh TASK-001-4c.png |
| 5 | DAT | git diff --check sạch |
| Deploy | | |

Lỗi chính (nếu có, 20–40 dòng):
```
```
