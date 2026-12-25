/** Kiểm thử trên CSDL thật (PGlite, đủ migration): việc của tôi, chống lộ số liệu, siết chứng từ tài sản, cảnh báo. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { AssetAuditService } from '../src/modules/assets/asset-audit.service';
import { AssetBooksService } from '../src/modules/assets/asset-books.service';
import { AssetEnterpriseService } from '../src/modules/assets/asset-enterprise.service';
import { AssetTransactionsService } from '../src/modules/assets/asset-transactions.service';
import { AssetsService } from '../src/modules/assets/assets.service';
import { DashboardController } from '../src/modules/dashboard/dashboard.controller';
import { MyWorkService } from '../src/modules/dashboard/my-work.service';
import { SystemAlertsService } from '../src/modules/scheduler/system-alerts.service';

let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
let dbs: DbService;
let assets: AssetsService;
let txs: AssetTransactionsService;
const quiet = { publish() {} } as never;
const person = (id: number, permissions: string[], extra: Partial<AccessContext> = {}) =>
  ({ id, username: `u${id}`, fullName: `Người ${id}`, permissions, departmentIds: [], departmentId: null, dataScope: 'ALL', isSuperAdmin: false, ...extra }) as unknown as AccessContext;
const ASSET = ['asset.view', 'asset.view-all', 'asset.create', 'asset.update', 'asset.delete', 'asset.transaction.create', 'asset.transaction.approve'];
const maker = person(11, ASSET);
const approver = person(12, ASSET);
const root = person(1, [], { isSuperAdmin: true });

before(async () => {
  pg = await PGlite.create();
  const dir = resolve(__dirname, '../drizzle');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of [...files, files.at(-1)!]) { // chạy lại migration cuối: phải an toàn
    for (const part of readFileSync(resolve(dir, file), 'utf8').split('--> statement-breakpoint')) if (part.trim()) await pg.exec(part);
  }
  await pg.exec(`
    INSERT INTO departments (id, code, name) VALUES (901,'A1','Khoa Một'),(902,'A2','Khoa Hai');
    INSERT INTO users (id, username, full_name, password_hash) VALUES (1,'root','Quản trị','x'),(11,'u11','Người 11','x'),(12,'u12','Người 12','x'),(13,'u13','Người 13','x');
  `);
  db = drizzle(pg, { schema });
  dbs = { db } as unknown as DbService;
  assets = new AssetsService(dbs, quiet, new AssetBooksService(dbs), new AssetAuditService(dbs));
  txs = new AssetTransactionsService(dbs, assets, quiet);
});
after(() => pg.close());

const newAsset = async (name: string, extra: Record<string, unknown> = {}) => (await assets.create({ name, departmentId: 901, originalCost: 1000, ...extra }, maker)) as unknown as { id: number };
const row = async (id: number) => (await db.select().from(schema.assets).where(eq(schema.assets.id, id)))[0]!;
type Tx = { id: number; status: string; can: { approve: boolean } };

test('lập và duyệt ngay: người lập không tự duyệt, chứng từ chuyển sang chờ duyệt', async () => {
  const a = await newAsset('Máy 1');
  const t = (await txs.create({ type: 'DIEU_CHUYEN', toDepartmentId: 902, items: [{ assetId: a.id }], approveNow: true }, maker)) as unknown as Tx;
  assert.equal(t.status, 'CHO_DUYET');
  assert.equal(t.can.approve, false);
  assert.equal((await row(a.id)).departmentId, 901, 'chưa duyệt thì tài sản chưa đổi khoa');
  assert.equal(((await txs.detail(t.id, approver)) as unknown as Tx).can.approve, true);
  assert.equal(await txs.countMyApprovals(maker), 0);
  assert.equal(await txs.countMyApprovals(approver), 1);

  const version = (await row(a.id)).rowVersion;
  await txs.approve(t.id, approver);
  assert.equal((await row(a.id)).departmentId, 902);
  assert.equal((await row(a.id)).rowVersion, version + 1, 'form đang mở ở máy khác phải bị báo lạc hậu');
  await assert.rejects(() => txs.update(t.id, { reason: 'sửa trộm' }, maker), /trạng thái/);
});

test('huỷ chứng từ đã duyệt không ghi đè thay đổi mới hơn và giữ trường riêng', async () => {
  const a = await newAsset('Máy 2', { attributes: { ram: '8GB' } });
  const t = (await txs.create({ type: 'SUA_CHUA', items: [{ assetId: a.id }] }, maker)) as unknown as Tx;
  await txs.approve(t.id, approver);
  await db.update(schema.assets).set({ attributes: { ...(await row(a.id)).attributes, ram: '16GB' } }).where(eq(schema.assets.id, a.id));
  await txs.cancelApproved(t.id, approver, 'duyệt nhầm');
  assert.equal((await row(a.id)).status, 'DANG_SU_DUNG');
  assert.deepEqual((await row(a.id)).attributes, { ram: '16GB' });

  const t2 = (await txs.create({ type: 'BAO_HONG', items: [{ assetId: a.id }] }, maker)) as unknown as Tx;
  await txs.approve(t2.id, approver);
  await db.update(schema.assets).set({ status: 'MAT' }).where(eq(schema.assets.id, a.id));
  await assert.rejects(() => txs.cancelApproved(t2.id, approver, 'x'), /thay đổi sau khi duyệt/);
});

test('huỷ chứng từ bị chặn khi kỳ khấu hao chứa ngày chứng từ đã chốt sau đó', async () => {
  const a = await newAsset('Máy 3');
  const t = (await txs.create({ type: 'DANH_GIA_LAI', txDate: '2026-11-10', items: [{ assetId: a.id, amount: 5000 }] }, maker)) as unknown as Tx;
  await txs.approve(t.id, approver);
  await pg.exec(`INSERT INTO asset_depreciation_runs (id, period, period_type, status, created_at) VALUES (77,'2026-11','MONTHLY','DA_CHOT', now() + interval '1 minute');
    INSERT INTO asset_depreciation_lines (run_id, asset_id, method, cost_basis, amount, accumulated_before, accumulated_after, book_value_after) VALUES (77, ${a.id}, 'STRAIGHT_LINE_MONTHLY', 5000, 10, 0, 10, 4990)`);
  await assert.rejects(() => txs.cancelApproved(t.id, approver, 'x'), /khấu hao kỳ 2026-11/);
});

test('mục doanh nghiệp: không ghi thẳng trạng thái, tồn kho, bước duyệt; bàn giao tuân thủ chứng từ', async () => {
  const svc = new AssetEnterpriseService(dbs);
  const a = await newAsset('Máy 4');
  const wo = await svc.create('workOrders', { assetId: a.id, title: 'Sửa', status: 'COMPLETED', completedBy: 12 }, maker);
  assert.equal(wo.status, 'OPEN');
  assert.equal(wo.completedBy, null);
  await assert.rejects(() => svc.update('workOrders', wo.id, { status: 'COMPLETED' }, maker), /Không có thông tin/);
  for (const kind of ['approvalSteps', 'purchaseReceipts', 'assignments', 'attachments', 'outbox', 'inspections', 'constructor']) {
    await assert.rejects(() => svc.create(kind, { status: 'APPROVED' }, maker), { name: 'NotFoundException' });
  }
  const part = await svc.create('spareParts', { code: 'P1', name: 'Quạt', stockQty: 5 }, maker);
  assert.equal((await svc.update('spareParts', part.id, { name: 'Quạt CPU', stockQty: 999 }, maker)).stockQty, 5);
  await assert.rejects(() => svc.moveSparePart(part.id, Number('x'), 'a', null, maker), /khác 0/);
  await svc.assignAsset(a.id, { departmentId: 902, reason: 'giao' }, maker);
  assert.equal((await row(a.id)).departmentId, 902);
  const t = (await txs.create({ type: 'THANH_LY', items: [{ assetId: a.id }] }, maker).catch(() => txs.create({ type: 'BAO_HONG', items: [{ assetId: a.id }] }, maker))) as unknown as Tx;
  await txs.approve(t.id, approver);
  await assert.rejects(() => svc.assignAsset(a.id, { departmentId: 901 }, maker), /chứng từ|kết thúc/);
});

test('trang chủ: người thường không thấy nhật ký người khác, tác vụ nền, số tài khoản', async () => {
  await pg.exec(`INSERT INTO audit_logs (user_id, username, full_name, action, module, description) VALUES (11,'u11','Người 11','X','ASSET','của 11'),(12,'u12','Người 12','X','IAM','bí mật của 12');
    INSERT INTO scheduled_jobs (code, name, handler, cron, active) VALUES ('J1','Sao lưu','db.backup','0 0 * * *', true)`);
  const cache = { remember: (_k: string, _t: number, f: () => unknown) => f() };
  const controller = new DashboardController(db as never, cache as never, {} as never);
  type S = { recentAudit: { description: string }[]; jobs: unknown[]; users: { users: number } };
  const mine = (await controller.summary(person(13, [], { dataScope: 'OWN' }))) as S;
  assert.deepEqual([mine.recentAudit.length, mine.jobs.length, mine.users.users], [0, 0, 0]);
  const m11 = (await controller.summary(person(11, []))) as S;
  assert.ok(m11.recentAudit.every((r) => !r.description.includes('bí mật')) && m11.recentAudit.some((r) => r.description === 'của 11'));
  const all = (await controller.summary(root)) as S;
  assert.ok(all.recentAudit.some((r) => r.description.includes('bí mật')));
  assert.ok(all.jobs.length >= 1);
  assert.equal(all.users.users, 4);
});

test('việc của tôi: đếm đúng người, việc quá hạn đứng đầu, một phân hệ lỗi không làm hỏng cả trang', async () => {
  await pg.exec(`INSERT INTO tasks (code, title, status, assignee_id, assigner_id, due_at) VALUES
    ('T1','quá hạn','IN_PROGRESS',13,11, now() - interval '2 day'),
    ('T2','mới','ASSIGNED',13,11, now() + interval '5 day'),
    ('T3','chờ duyệt','SUBMITTED',13,11, now() - interval '1 day'),
    ('T4','xong','DONE',13,11, now() - interval '9 day')`);
  const broken = { countMyTurn: async () => { throw new Error('hỏng'); } };
  const svc = new MyWorkService(dbs, broken as never, { countApprovals: async () => 0 } as never, txs);
  (svc as unknown as { logger: { warn(): void } }).logger = { warn() {} };
  const work = await svc.forUser(person(13, ['hsba.request.view']));
  assert.deepEqual(work.items.map((i) => [i.key, i.count]), [['task.overdue', 1], ['task.accept', 1]]);
  assert.deepEqual((await svc.forUser(person(11, []))).items.map((i) => [i.key, i.count]), [['task.review', 1]]);
});

test('cảnh báo hệ thống: gửi cho người có quyền, không nhắc lặp', async () => {
  await pg.exec(`INSERT INTO roles (code, name) VALUES ('SUPER_ADMIN','QT'),('KHAC','Khác') ON CONFLICT DO NOTHING;
    INSERT INTO user_roles (user_id, role_id) SELECT 1, id FROM roles WHERE code = 'SUPER_ADMIN';
    INSERT INTO user_roles (user_id, role_id) SELECT 13, id FROM roles WHERE code = 'KHAC'`);
  const sent: number[][] = [];
  const center = { notify: async (ids: number[], n: { entityId: string; module: string; title: string }) => {
    sent.push(ids);
    for (const userId of ids) await db.insert(schema.notifications).values({ userId, title: n.title, module: n.module, entityId: n.entityId });
  } };
  const alerts = new SystemAlertsService(dbs, center as never);
  (alerts as unknown as { logger: { warn(m: string): void } }).logger = { warn: (m) => assert.fail(m) };
  const alert = { key: 'job:J1', title: 'Hỏng', body: 'x', level: 'ERROR' as const, link: '/', permission: 'backup.view' };
  assert.equal(await alerts.raise(alert), 1);
  assert.equal(await alerts.raise(alert), 0);
  assert.deepEqual(sent, [[1]]);
});
