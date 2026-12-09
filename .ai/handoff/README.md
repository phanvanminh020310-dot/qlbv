# Bàn giao Arena ↔ Muse

**Arena** viết code. **Muse** build, test, deploy và báo kết quả. Hai bên trao đổi qua thư mục này trên GitHub.
Mỗi việc dùng **một tệp** `TASK-<số>.md` (đánh số tăng dần: 001, 002, …) và **một nhánh** `arena/<số>-<tên-ngắn>`.

## Vòng lặp

| Bước | Ai | Làm gì |
|---|---|---|
| 1 | Arena | Code trên nhánh `arena/…`, chỉ chạy kiểm tra nhanh (tsc + test liên quan). Tạo `TASK-xxx.md` từ mẫu bên dưới, `Trạng thái: CHO_MUSE`. Đẩy nhánh lên (**không** đẩy `main`). |
| 2 | Người dùng | Nói với Muse: **"Làm TASK-xxx"** |
| 3 | Muse | Checkout nhánh, chạy đủ mục "Lệnh kiểm tra", điền mục **Kết quả**, đổi trạng thái `DAT` hoặc `LOI`, commit vào **chính nhánh đó** rồi đẩy lên. |
| 3b | Muse | Nếu `DAT` **và** mục "Sau khi đạt" cho phép: gộp nhánh vào `main` (`git merge --no-ff`), đẩy `main`, deploy, ghi kết quả deploy. |
| 4 | Người dùng | Nói với Arena: **"Muse xong TASK-xxx"** |
| 5 | Arena | `git fetch` nhánh, đọc mục Kết quả. `LOI` → sửa code trên cùng nhánh, thêm "Lần N" vào tệp, đặt lại `CHO_MUSE` → quay về bước 2. `DAT` → báo người dùng. |

## Quy tắc cho Muse

- Chỉ chạy lệnh ghi trong TASK. Không sửa code của Arena. Nếu buộc phải sửa vặt (ví dụ lỗi định dạng), ghi rõ trong Kết quả.
- Kết quả phải **ngắn gọn**: đạt/lỗi từng bước, số test đạt/lỗi/bỏ qua, và **chỉ dán 20–40 dòng lỗi chính**
  (tên test hỏng, thông báo lỗi, tệp:dòng). Không dán log đầy đủ.
- Có ảnh chụp hoặc bản in cần xem → lưu vào `.ai/handoff/img/TASK-xxx-*.png` (≤ 300 KB mỗi ảnh) rồi ghi đường dẫn.
- **Không bao giờ** gộp vào `main` khi còn bước `LOI`. Không `push --force`.
- Commit với tên "QLBS Bot", thông điệp: `TASK-xxx: kết quả DAT|LOI`.

## Mẫu TASK-xxx.md

~~~markdown
# TASK-xxx — <tên việc>
Trạng thái: CHO_MUSE            <!-- CHO_MUSE | DAT | LOI | DA_DEPLOY -->
Nhánh: arena/xxx-ten-ngan
Lần: 1

## Yêu cầu của người dùng
<1–3 dòng>

## Arena đã sửa
- <tệp>: <thay đổi>

## Lệnh kiểm tra (Muse chạy lần lượt, dừng ở bước lỗi đầu tiên)
1. cd backend && npm ci && npx tsc --noEmit -p tsconfig.json
2. cd backend && npx nest build
3. cd backend && node --test --import tsx test/*.test.ts
4. cd frontend && npm ci && npx tsc --noEmit -p tsconfig.json && npx next build
5. <kiểm tra riêng: gọi API, in PDF, chụp màn hình…>

## Sau khi đạt
- [ ] Gộp vào main + deploy (`cd /opt/qlbs && sudo bash deploy/update.sh`)

## Kết quả (Muse điền)
| Bước | Kết quả | Ghi chú |
|---|---|---|
| 1 | | |

Lỗi chính (nếu có):
```
```
~~~
