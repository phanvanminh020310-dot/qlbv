import { ConflictException } from '@nestjs/common';

/** Trạng thái kết thúc không còn nhận nghiệp vụ thường. `MAT` chưa phải trạng thái kết thúc: vẫn cần xử lý ghi giảm/đóng hồ sơ. */
export const ASSET_TERMINAL_STATES = ['DA_THANH_LY'] as const;
export type AssetTerminalState = (typeof ASSET_TERMINAL_STATES)[number];

export interface AssetLifecycleSubject {
  code: string;
  status: string;
}

/**
 * Cổng bất biến tối thiểu cho mọi chứng từ làm thay đổi tài sản.
 * Không tự mở lại tài sản đã kết thúc vòng đời: trường hợp đảo sai chứng từ phải đi qua
 * quy trình huỷ/hoàn tác có kiểm soát, không được dùng một nghiệp vụ thường để hồi sinh.
 */
export function assertAssetCanReceiveLifecycleTransaction(asset: AssetLifecycleSubject, transactionCode: string): void {
  if ((ASSET_TERMINAL_STATES as readonly string[]).includes(asset.status)) {
    throw new ConflictException(
      `Tài sản ${asset.code} đã ở trạng thái kết thúc vòng đời (${asset.status}); không thể áp dụng chứng từ ${transactionCode}. Hãy xử lý bằng quy trình hoàn tác có kiểm soát nếu trạng thái kết thúc bị ghi nhận nhầm.`,
    );
  }
}
