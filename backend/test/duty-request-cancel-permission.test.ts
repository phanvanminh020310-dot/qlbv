import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTHENTICATED_ONLY_KEY, PERMISSIONS_KEY } from "../src/common/decorators";
import type { AccessContext } from "../src/common/types/access-context";
import { DutyRequestController } from "../src/modules/duty/duty-request.controller";
import { DutyRequestService } from "../src/modules/duty/duty-request.service";

const ctx = (id: number, permissions: string[]): AccessContext => ({
  id, username: `u${id}`, fullName: `Người ${id}`, title: "", departmentId: 1, departmentName: "Khoa",
  roles: [], permissions, departmentIds: [1], dataScope: "DEPT", isSuperAdmin: false, sessionId: "t",
});

test("thu hồi/phản hồi yêu cầu chỉ cần đăng nhập, quyền theo chủ sở hữu trong service", () => {
  for (const method of ["cancel", "accept", "decline"] as const) {
    assert.equal(Reflect.getMetadata(AUTHENTICATED_ONLY_KEY, DutyRequestController.prototype[method]), true, method);
    assert.equal(Reflect.getMetadata(PERMISSIONS_KEY, DutyRequestController.prototype[method]), undefined, method);
  }
});

function fakeService(req: Record<string, unknown>) {
  const state = { req: { ...req }, notified: [] as number[][], logged: 0 };
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [state.req] }) }) }),
    update: () => ({
      set: (v: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => {
            if (!["CHO_NGUOI_NHAN", "CHO_DUYET"].includes(String(state.req.status))) return [];
            Object.assign(state.req, v);
            return [{ id: state.req.id }];
          },
        }),
      }),
    }),
  };
  const core = {
    log: async () => { state.logged += 1; },
    holderIds: async (perms: string[]) => (perms.includes("duty.exception.resolve") ? [99] : [98]),
    notifyAfterCommit: (ids: number[]) => { state.notified.push(ids); },
    emit: () => undefined,
  };
  const service = new DutyRequestService({ db } as never, core as never, {} as never);
  return { service, state };
}

test("người xếp lịch khoa không có duty.register thu hồi được yêu cầu KHTH của mình, KHTH được báo", async () => {
  const { service, state } = fakeService({
    id: 7, periodId: 1, slotId: 2, type: "NGOAI_LE", status: "CHO_DUYET",
    requesterId: 19, targetUserId: 20, replacementUserId: 21,
  });
  const scheduler = ctx(19, ["duty.view", "duty.manage", "duty.swap.approve", "duty.export"]);
  assert.deepEqual(await service.cancel(scheduler, 7), { ok: true });
  assert.equal(state.req.status, "HUY");
  assert.deepEqual(new Set(state.notified.flat()), new Set([20, 21, 99]));
  await assert.rejects(() => service.cancel(scheduler, 7), /không thể thu hồi/);
});

test("không thu hồi được yêu cầu của người khác", async () => {
  const { service, state } = fakeService({
    id: 8, periodId: 1, slotId: 2, type: "NGOAI_LE", status: "CHO_DUYET",
    requesterId: 19, targetUserId: 20, replacementUserId: 21,
  });
  await assert.rejects(() => service.cancel(ctx(30, ["duty.manage-all"]), 8), /Chỉ người tạo/);
  assert.equal(state.req.status, "CHO_DUYET");
});
