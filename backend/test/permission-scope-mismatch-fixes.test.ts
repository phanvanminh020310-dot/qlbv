import "reflect-metadata";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { PERMISSIONS_KEY } from "../src/common/decorators";
import {
  applyPermissionOverrides,
  resolveEffectiveScope,
  scopedDepartmentIds,
  type AccessContext,
} from "../src/common/types/access-context";
import { DbService } from "../src/db/db.service";
import * as schema from "../src/db/schema";
import { AssetTransactionsController } from "../src/modules/assets/assets.controller";
import { DailyStrengthController } from "../src/modules/daily-strength/daily-strength.controller";
import { DutyController } from "../src/modules/duty/duty.controller";
import { DutyCoreService } from "../src/modules/duty/duty-core.service";
import { RolesService } from "../src/modules/roles/roles.service";

const fe = (...parts: string[]) =>
  readFileSync(resolve(__dirname, "../../frontend", ...parts), "utf8");
const migration = (name: string) =>
  readFileSync(resolve(__dirname, "..", "drizzle", name), "utf8");

const ctx = (extra: Partial<AccessContext> = {}): AccessContext => ({
  id: 5, username: "u5", fullName: "Người 5", title: "", departmentId: 1,
  departmentName: "Khoa Nội", roles: [], permissions: [], departmentIds: [1],
  dataScope: "DEPT", isSuperAdmin: false, sessionId: "t", ...extra,
});

/* ------------------------------------------------ Phạm vi hiệu lực (mục 4) */

test("phạm vi hiệu lực: ngoại lệ mở rộng/thu hẹp/hết hạn, vai trò nền khi không ngoại lệ", () => {
  const now = new Date("2026-12-23T00:00:00Z");
  const future = new Date("2027-01-23T00:00:00Z");
  // Không ngoại lệ: nguyên phạm vi vai trò
  assert.deepEqual(
    resolveEffectiveScope({ baseScope: "DEPT", baseDepartmentIds: [1, 2], now }),
    { dataScope: "DEPT", departmentIds: [1, 2], source: "ROLE", overrideActive: false },
  );
  // Mở rộng Toàn viện có hạn
  assert.equal(
    resolveEffectiveScope({ baseScope: "DEPT", baseDepartmentIds: [1], override: { scope: "ALL", expiresAt: future }, now }).dataScope,
    "ALL",
  );
  // Hết hạn: quay về nền
  assert.equal(
    resolveEffectiveScope({ baseScope: "DEPT", baseDepartmentIds: [1], override: { scope: "ALL", expiresAt: new Date("2026-12-01T00:00:00Z") }, now }).source,
    "ROLE",
  );
  // Thu hẹp Cá nhân: không còn khoa nào
  assert.deepEqual(
    resolveEffectiveScope({ baseScope: "ALL", baseDepartmentIds: [1, 2], override: { scope: "OWN" }, now }).departmentIds,
    [],
  );
  // DEPT danh sách rõ: đúng danh sách đó, kể cả không gồm khoa chính
  assert.deepEqual(
    resolveEffectiveScope({ baseScope: "DEPT", baseDepartmentIds: [1], override: { scope: "DEPT", departmentIds: [3, 3, 4] }, now }).departmentIds,
    [3, 4],
  );
  // DEPT bỏ trống danh sách: giữ khoa nền
  assert.deepEqual(
    resolveEffectiveScope({ baseScope: "OWN", baseDepartmentIds: [1], override: { scope: "DEPT", departmentIds: [] }, now }).departmentIds,
    [1],
  );
  // SUPER_ADMIN luôn toàn viện dù có ngoại lệ thu hẹp
  assert.equal(
    resolveEffectiveScope({ baseScope: "ALL", baseDepartmentIds: [], isSuperAdmin: true, override: { scope: "OWN" }, now }).dataScope,
    "ALL",
  );
});

test("ép phạm vi trung tâm: ngoại lệ thu hẹp không bị khoa chính mở lại", () => {
  // OWN ngoại lệ: rỗng dù khoa chính là 1
  assert.deepEqual(scopedDepartmentIds(ctx({ dataScope: "OWN", scopeSource: "OVERRIDE", departmentIds: [] })), []);
  // DEPT ngoại lệ [3]: không tự cộng khoa chính 1
  assert.deepEqual(scopedDepartmentIds(ctx({ dataScope: "DEPT", scopeSource: "OVERRIDE", departmentIds: [3] })), [3]);
  // Không ngoại lệ: hành vi cũ (khoa gán + khoa chính)
  assert.deepEqual(scopedDepartmentIds(ctx({ departmentIds: [2] })).sort(), [1, 2]);
});

test("cấp thêm quyền chức năng không tự mở phạm vi dữ liệu", () => {
  const perms = applyPermissionOverrides(["asset.view"], [
    { code: "asset.view-all", effect: "GRANT", expiresAt: null },
  ]);
  assert.ok(perms.includes("asset.view-all"));
  // Phạm vi vẫn theo vai trò nền vì không có ngoại lệ phạm vi
  const scope = resolveEffectiveScope({ baseScope: "DEPT", baseDepartmentIds: [1] });
  assert.equal(scope.dataScope, "DEPT");
  assert.equal(scope.source, "ROLE");
});

async function setupRoles() {
  const pg = await PGlite.create();
  for (const file of [
    "0000_init_khoi_tao.sql",
    "0005_them_danh_muc_chuc_danh.sql",
    "0013_telegram_link.sql",
    "0034_ma_nhan_vien_lien_thong.sql",
    "0035_lich_su_chuyen_khoa_cham_cong.sql",
    "0036_tach_chuc_danh_chuyen_mon_va_chuc_vu.sql",
    "0037_danh_muc_chuc_vu_va_thu_tu_cham_cong.sql",
    "0052_danh_muc_loai_nhan_vien.sql",
    "0071_ngoai_le_quyen_theo_tai_khoan.sql",
    "0072_ngoai_le_pham_vi_theo_tai_khoan.sql",
  ]) await pg.exec(migration(file));
  const db = drizzle(pg, { schema });
  const dbService = { db, transaction: db.transaction.bind(db) } as unknown as DbService;
  const auth = { invalidateUserCache: async () => undefined };
  await pg.exec(`
    DELETE FROM role_permissions; DELETE FROM permissions; DELETE FROM roles;
    INSERT INTO departments (id, code, name) VALUES (1, 'NOI', 'Khoa Nội'), (2, 'NGOAI', 'Khoa Ngoại'), (3, 'SAN', 'Khoa Sản');
    INSERT INTO users (id, manv, username, password_hash, full_name, title, department_id, active) VALUES
      (1, 'NV01', 'nhan.vien', 'hash', 'Nhân Viên', 'Điều dưỡng', 1, true),
      (2, 'LD01', 'lanh.dao', 'hash', 'Lãnh Đạo', 'Bác sĩ', 2, true);
    INSERT INTO permissions (id, code, name, module, action, sort_order) VALUES
      (1, 'asset.view', 'Xem tài sản', 'asset', 'view', 1),
      (2, 'asset.view-all', 'Xem tài sản toàn viện', 'asset', 'view-all', 2),
      (3, 'role.update', 'Sửa vai trò', 'role', 'update', 1);
    INSERT INTO roles (id, code, name, data_scope) VALUES
      (1, 'TRUONG_KHOA', 'Trưởng khoa', 'DEPT'),
      (2, 'LANH_DAO', 'Lãnh đạo', 'ALL');
    INSERT INTO role_permissions (role_id, permission_id) VALUES (1, 1), (2, 1), (2, 2), (2, 3);
    INSERT INTO user_roles (user_id, role_id) VALUES (1, 1), (2, 2);
    INSERT INTO user_department_scopes (user_id, department_id) VALUES (1, 2);
  `);
  return { pg, roles: new RolesService(dbService, {} as never, auth as never) };
}

const adminActor = ctx({
  id: 99, username: "admin", departmentId: null, departmentIds: [],
  dataScope: "ALL", permissions: ["role.update", "asset.view", "asset.view-all"],
});

test("ngoại lệ phạm vi: đặt/gỡ, lý do + thời hạn mở rộng, không vượt phạm vi người thao tác, audit", async (t) => {
  const f = await setupRoles();
  t.after(() => f.pg.close());

  const before = await f.roles.effectivePermissions(1);
  assert.equal(before.scope.baseScope, "DEPT");
  assert.deepEqual(before.scope.baseDepartmentIds.sort(), [1, 2]);
  assert.equal(before.scope.source, "ROLE");

  // Thiếu lý do / mở rộng không thời hạn / khoa không tồn tại đều bị chặn
  await assert.rejects(
    f.roles.setScopeOverride(1, { scope: "ALL", reason: "", expiresAt: "2027-01-23T00:00:00Z" }, adminActor),
    /lý do/,
  );
  await assert.rejects(
    f.roles.setScopeOverride(1, { scope: "ALL", reason: "Ủy quyền điều phối kiểm kê" }, adminActor),
    /thời hạn/,
  );
  await assert.rejects(
    f.roles.setScopeOverride(1, { scope: "DEPT", departmentIds: [999], reason: "Hỗ trợ khoa khác" }, adminActor),
    /không tồn tại/,
  );
  // Người thao tác phạm vi Khoa không đặt được Toàn viện cho người khác
  await assert.rejects(
    f.roles.setScopeOverride(1, { scope: "ALL", reason: "Ủy quyền điều phối kiểm kê", expiresAt: "2027-01-23T00:00:00Z" },
      ctx({ dataScope: "DEPT", departmentIds: [1], permissions: ["role.update"] })),
    /rộng hơn phạm vi/,
  );

  // Mở rộng có hạn: hiệu lực ALL, nguồn OVERRIDE, nền giữ nguyên
  const widened = await f.roles.setScopeOverride(1,
    { scope: "ALL", reason: "Ủy quyền điều phối kiểm kê", expiresAt: "2027-01-23T00:00:00Z" }, adminActor);
  assert.equal(widened.dataScope, "ALL");
  assert.equal(widened.scope.baseScope, "DEPT");
  assert.equal(widened.scope.source, "OVERRIDE");
  assert.equal(widened.scope.override?.reason, "Ủy quyền điều phối kiểm kê");

  // Cấp quyền chức năng không đụng phạm vi
  await f.roles.setOverride(1, { permissionCode: "asset.view-all", effect: "GRANT", reason: "Xem sổ toàn viện đợt kiểm kê" }, adminActor);
  const afterGrant = await f.roles.effectivePermissions(1);
  assert.equal(afterGrant.scope.effectiveScope, "ALL");
  assert.equal(afterGrant.scope.override?.scope, "ALL");

  // Thu hẹp DEPT đúng một khoa khác (không gồm khoa chính)
  const narrowed = await f.roles.setScopeOverride(1,
    { scope: "DEPT", departmentIds: [3], reason: "Chỉ phụ trách Khoa Sản đợt này", expiresAt: "2027-01-23T00:00:00Z" }, adminActor);
  assert.deepEqual(narrowed.scope.effectiveDepartmentIds, [3]);
  assert.equal(narrowed.scope.effectiveDepartments[0]?.name, "Khoa Sản");

  // Gỡ: quay về nền; audit có ghi cả đặt và gỡ
  const removed = await f.roles.removeScopeOverride(1, adminActor);
  assert.equal(removed.scope.source, "ROLE");
  assert.equal(removed.dataScope, "DEPT");
  const audit = await f.pg.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM audit_logs WHERE entity = 'user_scope_override'",
  );
  assert.ok((audit.rows[0]?.n ?? 0) >= 3, "audit ngoại lệ phạm vi phải được ghi");
  await assert.rejects(f.roles.removeScopeOverride(1, adminActor), /không có ngoại lệ/);
});

/* ------------------------------------------- 5 điểm lệch quyền (mục 1) */

test("(b) chứng từ tài sản: người duyệt sửa/gửi duyệt/huỷ được, lập mới vẫn đòi quyền tạo", () => {
  for (const m of ["update", "submit", "cancel"] as const) {
    const perms = Reflect.getMetadata(PERMISSIONS_KEY, AssetTransactionsController.prototype[m]) as string[];
    assert.ok(perms.includes("asset.transaction.create"), m);
    assert.ok(perms.includes("asset.transaction.approve"), m);
  }
  const createPerms = Reflect.getMetadata(PERMISSIONS_KEY, AssetTransactionsController.prototype.create) as string[];
  assert.deepEqual(createPerms, ["asset.transaction.create"]);
  const taoMoi = fe("src/app/(app)/tai-san/nghiep-vu/tao-moi/page.tsx");
  assert.ok(taoMoi.includes("!editId && !can('asset.transaction.create')"), "người duyệt không lập mới thay người lập");
});

test("(c) quân số KHTB: API prefill/staff nhận summary.edit, UI có đường sửa trực tiếp", () => {
  for (const m of ["staff", "prefill"] as const) {
    const perms = Reflect.getMetadata(PERMISSIONS_KEY, DailyStrengthController.prototype[m]) as string[];
    assert.ok(perms.includes("daily-strength.summary.edit"), m);
  }
  const nav = fe("src/components/layout/nav.ts");
  assert.ok(nav.includes("'daily-strength.summary.edit'"), "menu nhập quân số phải hiện cho KHTB");
  const nhap = fe("src/app/(app)/bao-cao/quan-so/nhap/page.tsx");
  assert.ok(nhap.includes("can('daily-strength.entry.edit') || can('daily-strength.summary.edit')"));
  assert.ok(nhap.includes("get('departmentId')"), "màn nhập nhận khoa từ bảng tổng hợp");
  const tongHop = fe("src/app/(app)/bao-cao/quan-so/tong-hop/page.tsx");
  assert.ok(tongHop.includes("can('daily-strength.summary.edit')"));
  assert.ok(tongHop.includes("/bao-cao/quan-so/nhap?date="));
});

test("(d) tìm kiếm lịch trực/chấm công: API nhận duty.view + duty-attendance.view, ép phạm vi khoa", () => {
  const perms = Reflect.getMetadata(PERMISSIONS_KEY, DutyController.prototype.staff) as string[];
  assert.ok(perms.includes("duty.view"));
  assert.ok(perms.includes("duty-attendance.view"));
  const svc = readFileSync(resolve(__dirname, "../src/modules/duty/duty.service.ts"), "utf8");
  assert.ok(svc.includes("this.core.scopeDeptIds(user)"), "danh bạ phải lọc theo phạm vi khoa hiệu lực");
  const registry = fe("src/lib/context-search.ts");
  assert.ok(registry.includes("key: 'duty-attendance'"));
  assert.ok(registry.includes("href: '/cham-cong-truc'"));
});

test("(e) nút Gỡ bác sĩ: máy chủ tính canUnassign theo khoa, giao diện khóa nút ngoài phạm vi", () => {
  const core = new DutyCoreService({} as never, {} as never, {} as never);
  const scheduler = ctx({
    roles: ["NGUOI_XEP_LICH_TRUC_KHOA"], permissions: ["duty.view", "duty.manage"],
    departmentIds: [1], dataScope: "DEPT",
  });
  assert.equal(core.canManageDept(scheduler, 1), true, "gỡ được bác sĩ khoa mình");
  assert.equal(core.canManageDept(scheduler, 2), false, "không gỡ được bác sĩ ngoài khoa");
  const coordinator = ctx({ permissions: ["duty.manage-all"], dataScope: "ALL", departmentIds: [] });
  assert.equal(core.canManageDept(coordinator, 2), true);
  const svc = readFileSync(resolve(__dirname, "../src/modules/duty/duty.service.ts"), "utf8");
  assert.ok(svc.includes("canUnassign: !locked && this.core.canManageDept(user, a.departmentId)"));
  const dialogs = fe("src/components/duty/duty-dialogs.tsx");
  assert.ok(dialogs.includes("a.canUnassign === false"));
});

test("(a) tài sản doanh nghiệp: nút ghi ẩn theo quyền thật, API giữ chặt view-all + quyền ghi", () => {
  const page = fe("src/app/(app)/tai-san/doanh-nghiep/page.tsx");
  assert.ok(page.includes("const canCatalog=can('asset.catalog.manage')"));
  assert.ok(page.includes("canApprove&&<Button"), "Duyệt PO chỉ hiện khi có quyền duyệt");
  assert.ok(page.includes("canTxCreate&&<Button"), "nhận hàng/work order chỉ hiện khi có quyền lập chứng từ");
  assert.ok(page.includes("kind!=='inspections'&&canAssetUpdate"), "đính kèm chỉ hiện khi có quyền sửa tài sản");
  assert.ok(page.includes("chỉ xem toàn viện"));
});

/* --------------------------- Tích ô / tích hết / cột / lưu (mục 2-3) */

test("nguyên nhân gốc tích ô không hoạt động: bảng tích dựng từ allPermissions, không phải permissions đang có", () => {
  const tab = fe("src/components/permissions/effective-permissions-tab.tsx");
  assert.ok(tab.includes("arr(d.allPermissions).length ? arr(d.allPermissions) : arr(d.permissions)"),
    "phải ưu tiên danh mục đầy đủ allPermissions để ô chưa có quyền hiện mà tích");
  // Tích hết áp cho toàn phân hệ kể cả dòng bị lọc ẩn; bỏ tích hết cùng phạm vi
  assert.ok(tab.includes("rows.filter((r) => r.groupKey === section.key).flatMap((r) => r.perms), true"));
  assert.ok(tab.includes("rows.filter((r) => r.groupKey === section.key).flatMap((r) => r.perms), false"));
  // Tích/bỏ tích cả cột Xem/Thêm/Sửa/Xóa/Cho phép của phân hệ đang xem
  assert.ok(tab.includes("r.byColumn[col.key]"));
  assert.ok(tab.includes("stageMany(colPerms, true)"));
  assert.ok(tab.includes("stageMany(colPerms, false)"));
  // Từng ô: toggle ghi pending, thanh lưu + hộp lưu lý do
  assert.ok(tab.includes("const toggle = (p: NormPerm)"));
  assert.ok(tab.includes("thay đổi chưa lưu"));
  assert.ok(tab.includes("Xem &amp; lưu thay đổi"));
  // Chú thích ý nghĩa ô
  assert.ok(tab.includes("một quyền chi tiết"));
  assert.ok(tab.includes("thu riêng"));
  assert.ok(tab.includes("không</b> tự mở phạm vi") || tab.includes("không tự mở phạm vi"));
});

test("thẻ phạm vi: hiện nền/hiệu lực/nguồn, đặt ngoại lệ có cảnh báo + lý do + thời hạn", () => {
  const tab = fe("src/components/permissions/effective-permissions-tab.tsx");
  assert.ok(tab.includes("Phạm vi hiệu lực (API đang ép)"));
  assert.ok(tab.includes("Đặt ngoại lệ phạm vi"));
  assert.ok(tab.includes("/scope-override"));
  assert.ok(tab.includes("Lý do (bắt buộc)"));
  assert.ok(tab.includes("mở rộng bắt buộc thời hạn") || tab.includes("Mở rộng phạm vi dữ liệu bắt buộc"));
});

/* --------------------------------- Tab Vai trò accordion + mobile (mục 5) */

test("tab Vai trò: accordion phân hệ, điều hướng nhanh, tìm quyền, đếm x/y, lưu rõ ràng, thêm vai trò chọn quyền", () => {
  const page = fe("src/app/(app)/quan-tri/vai-tro/page.tsx");
  assert.ok(page.includes("function RolePermissionPicker"));
  assert.ok(page.includes("aria-expanded={open}"));
  assert.ok(page.includes("Đi nhanh tới phân hệ"));
  assert.ok(page.includes("{group.selected}/{group.total}"));
  assert.ok(page.includes("Mở hết") && page.includes("Thu gọn hết"));
  assert.ok(page.includes("Lưu phân quyền"));
  assert.ok(page.includes("Hoàn tác"));
  assert.ok(page.includes("permissionCodes: [...checkedNew]"), "thêm vai trò gửi kèm tập quyền đã tích");
  assert.ok(page.includes('idPrefix="role-new"') && page.includes('idPrefix="role-edit"'));
});

test("mobile: không tràn ngang, bảng quyền cuộn trong khung, nút đủ lớn, lọc người dùng xếp dọc", () => {
  const tab = fe("src/components/permissions/effective-permissions-tab.tsx");
  assert.ok(tab.includes("min-w-[560px]"), "bảng quyền hẹp lại trên điện thoại, cuộn ngang trong thẻ");
  assert.ok(tab.includes("overflow-auto"), "bảng quyền cuộn trong khung riêng");
  assert.ok(tab.includes("min-h-11"), "nút phân hệ đủ lớn để chạm");
  assert.ok(tab.includes("size-6"), "ô tích lớn hơn trên mobile");
  const roles = fe("src/app/(app)/quan-tri/vai-tro/page.tsx");
  assert.ok(roles.includes("max-h-[46vh]"), "danh sách vai trò không chiếm hết màn hình điện thoại");
  assert.ok(roles.includes("overflow-x-auto"), "chip phân hệ cuộn ngang trong khung");
  assert.ok(roles.includes("min-h-11"), "dòng quyền đủ cao để chạm");
  // Lưới 1 cột trên mobile phải khóa minmax(0,1fr)/min-w-0, nếu không thẻ phình
  // theo min-content của chip phân hệ và bị cắt mép phải (đo thật 405px ở viewport 390).
  assert.ok(roles.includes("grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[340px_minmax(0,1fr)]"), "lưới vai trò không phình quá viewport mobile");
  assert.ok(tab.includes("grid-cols-1 items-start gap-4"), "lưới quyền theo tài khoản không phình quá viewport mobile");
  const users = fe("src/app/(app)/quan-tri/nguoi-dung/page.tsx");
  assert.ok(users.includes("grid gap-2.5 sm:grid-cols-3"), "lọc khoa/chức vụ/chức danh xếp dọc trên mobile");
  assert.ok(users.includes("mobileCard"), "danh sách người dùng có thẻ dọc mobile");
});
