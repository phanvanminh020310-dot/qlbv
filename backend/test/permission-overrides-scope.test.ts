import "reflect-metadata";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { PERMISSIONS_KEY } from "../src/common/decorators";
import { applyPermissionOverrides, type AccessContext } from "../src/common/types/access-context";
import { AssetBooksService } from "../src/modules/assets/asset-books.service";
import { AssetEnterpriseController } from "../src/modules/assets/asset-enterprise.controller";
import { DutyController } from "../src/modules/duty/duty.controller";

const ctx = (permissions: string[], departmentId = 1): AccessContext => ({
  id: 5, username: "u5", fullName: "Người 5", title: "", departmentId, departmentName: "Khoa",
  roles: [], permissions, departmentIds: [departmentId], dataScope: "DEPT", isSuperAdmin: false, sessionId: "t",
});

test("ngoại lệ quyền: GRANT thêm, DENY thắng vai trò, hết hạn bỏ qua", () => {
  const now = new Date("2026-12-23T00:00:00Z");
  assert.deepEqual(
    applyPermissionOverrides(["asset.view", "asset.update"], [
      { code: "asset.export", effect: "GRANT", expiresAt: null },
      { code: "asset.update", effect: "DENY", expiresAt: null },
      { code: "asset.delete", effect: "GRANT", expiresAt: new Date("2026-12-01T00:00:00Z") },
    ], now),
    ["asset.export", "asset.view"],
  );
});

test("seed không reset quyền quản trị đã gỡ: vai trò cũ chỉ nhận quyền mới tạo", () => {
  const seed = readFileSync(resolve(__dirname, "..", "scripts", "seed.ts"), "utf8");
  assert.match(seed, /newlyCreatedPermissions/);
  assert.match(seed, /isNewRole \? allCodes : allCodes\.filter/);
  const sync = readFileSync(resolve(__dirname, "..", "scripts", "sync-system-roles.ts"), "utf8");
  assert.match(sync, /RESTORE_DEFAULTS \?/);
});

test("cấu trúc ca khám không nhận duty.manage của người xếp lịch khoa", () => {
  for (const m of ["generateSlots", "switchSlotMode", "createSlot", "updateSlot", "deleteSlot"] as const) {
    const perms = Reflect.getMetadata(PERMISSIONS_KEY, DutyController.prototype[m]) as string[];
    assert.ok(!perms.includes("duty.manage"), m);
    assert.ok(perms.includes("duty.period.manage"), m);
  }
});

test("tài sản doanh nghiệp toàn viện đòi asset.view-all", () => {
  for (const m of ["dashboard", "list", "wo", "receive", "create"] as const) {
    const perms = Reflect.getMetadata(PERMISSIONS_KEY, AssetEnterpriseController.prototype[m]) as string[];
    assert.ok(perms.includes("asset.view-all"), m);
  }
});

test("sổ tài sản chưa gán thành viên: ngoài khoa quản lý không quản lý được, khoa quản lý được", () => {
  const svc = new AssetBooksService({} as never) as unknown as {
    allows: (u: AccessContext, r: string, m: unknown[], b: { managingDepartmentId: number }) => boolean;
  };
  const book = { managingDepartmentId: 9 };
  assert.equal(svc.allows(ctx(["asset.view", "asset.update"], 1), "QUAN_LY", [], book), false);
  assert.equal(svc.allows(ctx(["asset.view", "asset.update"], 9), "QUAN_LY", [], book), true);
  assert.equal(svc.allows(ctx(["asset.view", "asset.view-all"], 1), "QUAN_LY", [], book), true);
});
