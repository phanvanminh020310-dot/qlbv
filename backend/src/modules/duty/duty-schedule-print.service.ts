import { Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { settings } from '../../db/schema';
import type { AccessContext } from '../../common/types/access-context';
import { StaffLearningService } from '../staff-learning/staff-learning.service';
import { DutyService } from './duty.service';
import { renderSchedulePrintPdf, type SchedulePrintInput } from './duty-schedule-print';
import { renderSchedulePrintDocx } from './duty-schedule-print-docx';

/** Giá trị dùng khi cấu hình đơn vị còn trống (sửa ở Quản trị → Cấu hình hệ thống). */
const HEADER_FALLBACK = {
  'hospital.parentName': 'CỤC HẬU CẦN - KỸ THUẬT QĐ34',
  'hospital.name': 'BỆNH VIỆN QUÂN Y 4',
  'hospital.place': 'Thành phố Hồ Chí Minh',
  'print.dutyScheduleDocNo': '/DS-BV4',
  'print.dutyScheduleTitle': 'Bác sĩ ngồi khám bệnh tại khu vực phòng khám',
  // Chức danh + họ tên người ký cuối văn bản. Để trống họ tên thì bản in chỉ ghi chức danh
  // và chừa chỗ ký tay (đúng khi chưa xác định người ký).
  'print.dutyScheduleSignerTitle': 'GIÁM ĐỐC',
  'print.dutyScheduleSignerName': '',
} as const;

/**
 * Bản in “Danh sách bác sĩ ngồi khám bệnh” của một kỳ lịch khám, kèm lịch học cán bộ nhân viên
 * cùng khoảng ngày. Dùng đúng phạm vi xem của màn hình: lịch khám như lưới đang xem, lịch học theo
 * quyền staff-learning.view (không có quyền → bỏ phần lịch học).
 */
@Injectable()
export class DutySchedulePrintService {
  constructor(
    private readonly db: DbService,
    private readonly duty: DutyService,
    private readonly learning: StaffLearningService,
  ) {}

  async headerSettings(): Promise<SchedulePrintInput['header']> {
    const keys = Object.keys(HEADER_FALLBACK) as Array<keyof typeof HEADER_FALLBACK>;
    const rows = await this.db.db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, keys));
    const value = (key: keyof typeof HEADER_FALLBACK) => {
      const raw = rows.find((row) => row.key === key)?.value;
      const text = typeof raw === 'string' ? raw.trim() : '';
      return text || HEADER_FALLBACK[key];
    };
    return {
      parentName: value('hospital.parentName'),
      hospitalName: value('hospital.name'),
      place: value('hospital.place'),
      docNo: value('print.dutyScheduleDocNo'),
      title: value('print.dutyScheduleTitle'),
      signerTitle: value('print.dutyScheduleSignerTitle'),
      signerName: value('print.dutyScheduleSignerName'),
    };
  }

  async input(user: AccessContext, periodId: number): Promise<SchedulePrintInput> {
    const g = await this.duty.grid(user, periodId);
    const [learning, header] = await Promise.all([
      this.learning.printRange(user, g.period.startDate, g.period.endDate),
      this.headerSettings(),
    ]);
    return {
      period: { startDate: g.period.startDate, endDate: g.period.endDate },
      rooms: g.rooms,
      days: g.days,
      slots: g.slots.map((slot) => ({ roomId: slot.roomId, dutyDate: slot.dutyDate, shiftId: slot.shiftId, shiftCode: slot.shiftCode, start: slot.start, assignments: slot.assignments })),
      learning,
      header,
    };
  }

  async render(user: AccessContext, periodId: number): Promise<{ buffer: Buffer; fileName: string }> {
    const input = await this.input(user, periodId);
    const buffer = await renderSchedulePrintPdf(input);
    return { buffer, fileName: `danh-sach-bac-si-kham-${input.period.startDate}_${input.period.endDate}.pdf` };
  }

  /**
   * Xuất Word — dùng CHUNG `input()` với bản PDF nên hai bản không thể lệch nội dung.
   * Phòng hành chính dùng bản này khi cần sửa trước khi trình ký.
   */
  async renderWord(user: AccessContext, periodId: number): Promise<{ buffer: Buffer; fileName: string }> {
    const input = await this.input(user, periodId);
    const buffer = await renderSchedulePrintDocx(input);
    return { buffer, fileName: `danh-sach-bac-si-kham-${input.period.startDate}_${input.period.endDate}.docx` };
  }
}
