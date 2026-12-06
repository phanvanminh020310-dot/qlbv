import { Injectable, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
// KHÔNG dùng `import type`: Nest cần DbService lúc chạy để tiêm phụ thuộc (import type → API sập khi khởi động).
import { DbService, type Tx } from '../../db/db.service';
import type { AccessContext } from '../../common/types/access-context';

/**
 * Ghi bằng chứng kiểm toán cho phân hệ tài sản vào bảng DÙNG CHUNG `audit_logs`.
 *
 * VÌ SAO KHÔNG TẠO BẢNG RIÊNG:
 *   Hệ thống đã có `audit_logs` + `AuditInterceptor` ghi mọi thao tác có @Audit trên toàn hệ thống.
 *   Tạo thêm bảng cho tài sản sẽ thành hai nguồn sự thật, dữ liệu trùng và lệch nhau.
 *
 * LỖ HỔNG ĐƯỢC VÁ Ở ĐÂY:
 *   Interceptor hiện chỉ ghi `after_data = {status:'ok', ms}` và KHÔNG BAO GIỜ ghi `before_data`.
 *   Nghĩa là khi có sai lệch tài sản, không ai biết giá trị TRƯỚC khi sửa là gì. Lớp này bổ sung
 *   đúng phần đó: giá trị trước/sau + danh sách trường thay đổi, cho riêng nghiệp vụ tài sản.
 *
 * BẢO VỆ Ở TẦNG CSDL:
 *   Migration 0053 gắn trigger chặn UPDATE/DELETE trên `audit_logs`, nên kể cả script sửa tay
 *   cũng không xoá được dấu vết.
 *
 * NGUYÊN TẮC: ghi nhật ký KHÔNG được làm hỏng nghiệp vụ. Lỗi ghi nhật ký được ghi ra log máy chủ
 * và không ném ra ngoài.
 */

export type AuditEntity = 'ASSET' | 'TRANSACTION' | 'DEPRECIATION' | 'INVENTORY';
export type AuditAction = 'CREATE' | 'UPDATE' | 'APPROVE' | 'REJECT' | 'DELETE' | 'CANCEL' | 'RESTORE';

export interface AuditEntry {
  entity: AuditEntity;
  entityId: number;
  action: AuditAction;
  before?: unknown;
  after?: unknown;
  /** Khoá chống trùng lệnh (nếu yêu cầu có gửi) */
  requestKey?: string | null;
  /** IP người thao tác — lấy từ request, có thể trống */
  ip?: string | null;
}

/** Các trường KHÔNG nên ghi vào nhật ký (nhiễu, thay đổi mỗi lần lưu) */
const IGNORED_KEYS = new Set(['updatedAt', 'updated_at', 'searchText', 'search_text', 'rowVersion', 'row_version']);

/**
 * So sánh hai bản ghi và trả về danh sách trường thực sự thay đổi.
 * Bỏ qua các trường hệ thống để nhật ký chỉ chứa thay đổi có ý nghĩa.
 */
export function diffKeys(before: unknown, after: unknown): string[] {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return [];
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const changed: string[] = [];
  for (const k of keys) {
    if (IGNORED_KEYS.has(k)) continue;
    const va = JSON.stringify(a[k] ?? null);
    const vb = JSON.stringify(b[k] ?? null);
    if (va !== vb) changed.push(k);
  }
  return changed.sort();
}

/**
 * Kiểm tra phiên bản dòng (khoá lạc hậu).
 *
 * Cách dùng: client đọc tài sản → nhận `rowVersion` → khi lưu gửi lại `rowVersion`.
 * Nếu lệch, nghĩa là có người khác đã sửa trong lúc client đang mở form.
 * Trả về ConflictException (409) để giao diện hiện thông báo rõ cho người dùng,
 * thay vì âm thầm ghi đè mất thay đổi của người khác.
 *
 * `expected` không được gửi (undefined/null) → giữ tương thích với máy khách cũ, không chặn.
 */
export function assertRowVersion(expected: number | null | undefined, actual: number, label = 'dữ liệu'): void {
  if (expected === undefined || expected === null) return;
  if (Number(expected) === Number(actual)) return;
  throw new ConflictException(
    `Không lưu được vì ${label} đã bị người khác thay đổi trong lúc bạn đang mở. ` +
      'Hãy tải lại trang để xem bản mới nhất rồi nhập lại thay đổi của bạn.',
  );
}

@Injectable()
export class AssetAuditService {
  constructor(private readonly dbs: DbService) {}

  /**
   * Ghi một dòng nhật ký kiểm toán.
   * Không bao giờ ném lỗi ra ngoài — nhật ký lỗi không được làm hỏng nghiệp vụ.
   */
  async write(entry: AuditEntry, user?: Pick<AccessContext, 'id' | 'fullName'> | null, tx?: Tx): Promise<void> {
    const changed = entry.before !== undefined && entry.after !== undefined
      ? diffKeys(entry.before, entry.after)
      : [];
    const statement = sql`
        insert into audit_logs
          (user_id, username, full_name, action, module, entity, entity_id, description, before_data, after_data, ip)
        values (
          ${user?.id ?? null}, ${(user as { username?: string } | undefined)?.username ?? ''},
          ${user?.fullName ?? 'Hệ thống'}, ${entry.action}, 'ASSET', ${entry.entity},
          ${String(entry.entityId)},
          ${entry.action + ' ' + entry.entity.toLowerCase() + (changed.length ? ': ' + changed.join(', ') : '')},
          ${entry.before === undefined ? null : JSON.stringify(entry.before)}::jsonb,
          ${entry.after === undefined ? null : JSON.stringify(entry.after)}::jsonb,
          ${entry.ip ?? ''}
        )`;
    try {
      if (tx) {
        // Đang trong giao dịch nghiệp vụ: ghi CÙNG giao dịch (rollback thì nhật ký cũng rollback, không chiếm thêm
        // kết nối thứ hai — trước đây dùng kết nối riêng nên nhập Excel hàng loạt có thể cạn pool/treo).
        // Bọc SAVEPOINT để lỗi ghi nhật ký không làm hỏng (abort) giao dịch nghiệp vụ.
        await tx.transaction(async (sp) => { await sp.execute(statement); });
      } else {
        await this.dbs.db.execute(statement);
      }
    } catch (err) {
      // Ghi log máy chủ để còn dấu vết, nhưng không chặn nghiệp vụ.
      console.warn('[asset-audit] không ghi được nhật ký kiểm toán:', (err as Error).message);
    }
  }

  /** Lịch sử kiểm toán của một đối tượng, mới nhất trước (dùng cho màn hình "Lịch sử kiểm toán") */
  async history(entity: AuditEntity, entityId: number, limit = 200) {
    const res = await this.dbs.db.execute<{
      id: number;
      action: string;
      full_name: string;
      ip: string;
      before_data: unknown;
      after_data: unknown;
      created_at: string;
    }>(sql`
      select id, action, full_name, ip, before_data, after_data, created_at::text
        from audit_logs
       where module = 'ASSET' and entity = ${entity} and entity_id = ${String(entityId)}
       order by id desc
       limit ${Math.min(1000, Math.max(1, limit))}`);
    return res.rows;
  }

  /**
   * Tìm yêu cầu đã xử lý theo khoá chống trùng (idempotency).
   * Trả về id chứng từ đã tạo trước đó, hoặc null nếu chưa có.
   */
  async findProcessed(requestKey: string | null | undefined): Promise<number | null> {
    if (!requestKey) return null;
    const res = await this.dbs.db.execute<{ id: number }>(sql`
      select id from asset_transactions where request_key = ${requestKey} limit 1`);
    return res.rows[0]?.id ?? null;
  }
}
