/**
 * "Việc cần xử lý của tôi": gom việc đang chờ đúng người đăng nhập từ mọi phân hệ.
 *
 * Mỗi con số dùng lại quy tắc của chính phân hệ đó và dẫn tới trang đã lọc sẵn, để số trên trang chủ
 * không lệch với danh sách bên trong. Phân hệ nào lỗi thì bỏ qua phân hệ đó, trang chủ vẫn mở được.
 */
import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { AccessContext } from '../../common/types/access-context';
import { DbService } from '../../db/db.service';
import { AssetTransactionsService } from '../assets/asset-transactions.service';
import { DutyRequestService } from '../duty/duty-request.service';
import { HsbaService } from '../hsba/hsba.service';

export type WorkUrgency = 'urgent' | 'today' | 'normal';

export interface WorkItem {
  key: string;
  module: 'hsba' | 'task' | 'duty' | 'asset' | 'bhyt';
  label: string;
  count: number;
  href: string;
  urgency: WorkUrgency;
}

const TZ = 'Asia/Ho_Chi_Minh';
const ORDER: Record<WorkUrgency, number> = { urgent: 0, today: 1, normal: 2 };

@Injectable()
export class MyWorkService {
  private readonly logger = new Logger(MyWorkService.name);

  constructor(
    private readonly db: DbService,
    private readonly hsba: HsbaService,
    private readonly duty: DutyRequestService,
    private readonly assetTransactions: AssetTransactionsService,
  ) {}

  async forUser(user: AccessContext): Promise<{ total: number; items: WorkItem[] }> {
    const can = (permission: string) => user.isSuperAdmin || user.permissions.includes(permission);
    const groups = await Promise.all([
      can('hsba.request.view') ? this.safe('hsba', () => this.hsbaItems(user)) : [],
      this.safe('task', () => this.taskItems(user)),
      can('duty.view') || can('duty.swap.approve') || can('duty.exception.resolve') ? this.safe('duty', () => this.dutyItems(user)) : [],
      can('asset.transaction.approve') ? this.safe('asset', () => this.assetItems(user)) : [],
      can('asset.depreciation.run') ? this.safe('asset', () => this.depreciationItems()) : [],
      can('bhyt.view') ? this.safe('bhyt', () => this.bhytItems(user)) : [],
    ]);
    const items = groups.flat().filter((item) => item.count > 0)
      .sort((a, b) => ORDER[a.urgency] - ORDER[b.urgency] || b.count - a.count);
    // Việc quá hạn cũng nằm trong nhóm được giao; cộng số hiển thị, không cộng hai lần một việc.
    return { total: items.reduce((sum, item) => sum + item.count, 0), items };
  }

  private async safe(module: string, load: () => Promise<WorkItem[]>): Promise<WorkItem[]> {
    try {
      return await load();
    } catch (error) {
      this.logger.warn(`Không đếm được việc của phân hệ ${module}: ${(error as Error).message}`);
      return [];
    }
  }

  private async hsbaItems(user: AccessContext): Promise<WorkItem[]> {
    const count = await this.hsba.countMyTurn(user);
    return [{ key: 'hsba.myTurn', module: 'hsba', label: 'Phiếu bệnh án chờ tôi xử lý', count, href: '/ho-so-benh-an?myTurn=true', urgency: 'today' }];
  }

  private async taskItems(user: AccessContext): Promise<WorkItem[]> {
    const uid = user.id;
    const result = await this.db.db.execute(sql`
      select
        count(*) filter (where mine and due_at < now())::int as overdue,
        count(*) filter (where mine and due_at >= now()
          and (due_at at time zone ${TZ})::date = (now() at time zone ${TZ})::date)::int as today,
        count(*) filter (where mine and status = 'ASSIGNED' and (due_at is null
          or (due_at at time zone ${TZ})::date > (now() at time zone ${TZ})::date))::int as "toAccept",
        count(*) filter (where reviewing)::int as review
      from (
        select status, due_at,
          (assignee_id = ${uid} and status in ('ASSIGNED','ACCEPTED','IN_PROGRESS','RETURNED','ON_HOLD')) as mine,
          (coalesce(reviewer_id, assigner_id) = ${uid} and status = 'SUBMITTED') as reviewing
        from tasks
        where deleted_at is null and status not in ('DONE','CANCELLED','DRAFT')
          and (assignee_id = ${uid} or reviewer_id = ${uid} or assigner_id = ${uid})
      ) t`);
    const row = (result as unknown as { rows: Record<'overdue' | 'today' | 'toAccept' | 'review', number>[] }).rows[0];
    if (!row) return [];
    return [
      { key: 'task.overdue', module: 'task', label: 'Công việc quá hạn', count: row.overdue, href: '/cong-viec/danh-sach?view=mine&due=overdue&status=ASSIGNED,ACCEPTED,IN_PROGRESS,RETURNED,ON_HOLD', urgency: 'urgent' },
      { key: 'task.today', module: 'task', label: 'Công việc đến hạn hôm nay', count: row.today, href: '/cong-viec/danh-sach?view=mine&due=today&status=ASSIGNED,ACCEPTED,IN_PROGRESS,RETURNED,ON_HOLD', urgency: 'today' },
      { key: 'task.review', module: 'task', label: 'Kết quả công việc chờ tôi duyệt', count: row.review, href: '/cong-viec/danh-sach?view=review&status=SUBMITTED', urgency: 'today' },
      { key: 'task.accept', module: 'task', label: 'Công việc mới chờ tôi nhận', count: row.toAccept, href: '/cong-viec/danh-sach?view=mine&status=ASSIGNED', urgency: 'normal' },
    ];
  }

  private async dutyItems(user: AccessContext): Promise<WorkItem[]> {
    const approval = await this.duty.countApprovals(user);
    return [
      { key: 'duty.approval', module: 'duty', label: 'Yêu cầu lịch trực chờ duyệt', count: approval, href: '/lich-truc/yeu-cau?tab=approval', urgency: 'today' },
    ];
  }

  private async assetItems(user: AccessContext): Promise<WorkItem[]> {
    const count = await this.assetTransactions.countMyApprovals(user);
    return [{ key: 'asset.approval', module: 'asset', label: 'Chứng từ tài sản chờ tôi duyệt', count, href: '/tai-san/nghiep-vu?status=CHO_DUYET', urgency: 'normal' }];
  }

  /** Tháng 12 phải tính hao mòn trước khi khoá sổ: nhắc tới khi có kỳ năm nay được chốt. */
  private async depreciationItems(): Promise<WorkItem[]> {
    const result = await this.db.db.execute(sql`
      with d as (select (now() at time zone ${TZ})::date as today)
      select to_char(d.today, 'YYYY') as year, (extract(month from d.today) = 12
        and exists (select 1 from assets a where a.deleted_at is null and a.depreciation_method = 'STRAIGHT_LINE_YEARLY' and a.original_cost > 0)
        and not exists (select 1 from asset_depreciation_runs r where r.status = 'DA_CHOT' and r.period = to_char(d.today, 'YYYY'))) as due
      from d`);
    const row = (result as unknown as { rows: { year: string; due: boolean }[] }).rows[0];
    return [{ key: 'asset.depreciation', module: 'asset', label: `Chưa chốt hao mòn năm ${row?.year ?? ''}`, count: row?.due ? 1 : 0, href: '/tai-san/khau-hao', urgency: 'today' }];
  }

  private async bhytItems(user: AccessContext): Promise<WorkItem[]> {
    const result = await this.db.db.execute(sql`
      select count(*)::int as total from bhyt_cases
      where assignee_id = ${user.id} and status in ('DANG_XU_LY', 'DA_XAC_NHAN_LOI')`);
    const total = (result as unknown as { rows: { total: number }[] }).rows[0]?.total ?? 0;
    return [{ key: 'bhyt.assigned', module: 'bhyt', label: 'Ca BHYT được giao cho tôi', count: total, href: '/bhyt', urgency: 'today' }];
  }
}
