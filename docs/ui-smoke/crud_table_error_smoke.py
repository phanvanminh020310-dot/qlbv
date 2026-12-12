"""Mocked browser regression for shared CrudTable query failure and retry.

Run from repo root while a production Next server is running on :3100:
  python3 docs/ui-smoke/crud_table_error_smoke.py
No backend, database, or production data is used.
"""
import json
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("SMOKE_BASE", "http://127.0.0.1:3100")
USER = {
    "id": 1,
    "username": "admin",
    "fullName": "Quản trị viên",
    "title": "Admin",
    "departmentId": 1,
    "departmentName": "Phòng CNTT",
    "roles": ["ADMIN"],
    "permissions": ["job_title.view", "job_title.create", "job_title.update", "job_title.delete"],
    "dataScope": "ALL",
    "departmentIds": [1],
    "isSuperAdmin": True,
    "sessionId": "smoke-crud-error",
}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    context.add_cookies([{"name": "qlbs_access", "value": "smoke-token", "url": BASE}])
    context.add_init_script("localStorage.setItem('qlbs_access_token','smoke-token'); localStorage.setItem('qlbs_refresh_token','smoke-refresh'); localStorage.setItem('qlbs_theme','light');")
    state = {"list_calls": 0, "recover": False}

    def mock(route):
        request = route.request
        path = request.url.split("/api", 1)[-1].split("?", 1)[0]
        if path == "/auth/me":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": USER}))
        if path == "/job-titles" and request.method == "GET":
            state["list_calls"] += 1
            if not state["recover"]:
                return route.fulfill(status=503, content_type="application/json", body=json.dumps({"message": "mock unavailable"}))
            payload = {"items": [{"id": 17, "code": "BS", "name": "Bác sĩ", "sortOrder": 1, "userCount": 3, "active": True}], "total": 1, "page": 1, "pageSize": 50, "totalPages": 1}
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": payload}))
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": []}))

    context.route("**/api/**", mock)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"{BASE}/quan-tri/chuc-danh", wait_until="networkidle")
    page.get_by_role("alert").get_by_text("Không tải được danh sách", exact=False).wait_for(timeout=15000)
    assert page.get_by_text("Chưa có dữ liệu").count() == 0, "API failure was rendered as an empty list"
    state["recover"] = True
    page.get_by_role("button", name="Thử lại").click()
    page.get_by_text("Bác sĩ", exact=True).wait_for(timeout=15000)
    assert state["list_calls"] >= 2, "retry did not issue a new request"
    assert not errors, f"unexpected page errors: {errors}"
    print("PASS CrudTable: query error is not empty-state; retry refetches and renders recovered row; no JS errors")
    browser.close()
