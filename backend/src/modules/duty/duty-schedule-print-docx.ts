/**
 * Xuất bản “Danh sách bác sĩ ngồi khám bệnh” ra **Word (.docx)** — GIỐNG bản in từ nút In.
 *
 * Không dựng bố cục riêng nữa: dịch thẳng ĐỊNH NGHĨA pdfmake của bản in (`buildSchedulePrintDoc`)
 * sang Word bằng `pdfmakeToDocx`. Vì vậy Word luôn cùng khổ A4 NGANG, cùng độ rộng cột, cùng ô gộp
 * (Phòng × ngày; STT/Đơn vị/Ghi chú gộp dọc ở lịch học), cùng phần Nơi nhận/chữ ký — sửa bố cục bản
 * in một nơi là Word theo luôn. Bản Word cho phép phòng hành chính chỉnh sửa trước khi trình ký.
 */
import { pdfmakeToDocx } from '../../infra/rendering/pdfmake-docx';
import { buildSchedulePrintDoc, type SchedulePrintInput } from './duty-schedule-print';

export async function renderSchedulePrintDocx(input: SchedulePrintInput): Promise<Buffer> {
  return pdfmakeToDocx(buildSchedulePrintDoc(input) as unknown as Record<string, unknown>, {
    fonts: { TimesNewRoman: 'Times New Roman' },
    creator: input.header.hospitalName,
  });
}
