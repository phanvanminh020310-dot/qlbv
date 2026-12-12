"""Keyboard, accessible-name, escape and focus-return smoke for CrudTable dialogs.
Run against a production frontend on :3100; API responses are mocked.
"""
import json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3100"
USER = {"id": 1, "username": "admin", "fullName": "Quản trị viên", "title": "Admin", "departmentId": 1,
        "departmentName": "Phòng CNTT", "roles": ["ADMIN"], "permissions": ["job_title.view", "job_title.create", "job_title.update", "job_title.delete"],
        "dataScope": "ALL", "departmentIds": [1], "isSuperAdmin": True, "sessionId": "dialog-a11y"}

def mock(route):
    path = route.request.url.split("/api", 1)[-1].split("?", 1)[0]
    data = USER if path == "/auth/me" else ({"items": [], "total": 0, "page": 1, "pageSize": 50, "totalPages": 0} if path == "/job-titles" else [])
    if path.startswith("/settings/public"):
        data = {}
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": data}))

with sync_playwright() as p:
    browser = p.chromium.launch()
    failures = []
    for width in (1440, 390):
        context = browser.new_context(viewport={"width": width, "height": 850}, reduced_motion="reduce")
        context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
        context.add_init_script("localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');")
        context.route("**/api/**", mock)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(BASE + "/quan-tri/chuc-danh", wait_until="networkidle")
        trigger = page.get_by_role("button", name="Thêm chức danh")
        trigger.focus()
        trigger.click()
        dialog = page.get_by_role("dialog")
        dialog.wait_for()
        has_name = bool(dialog.get_attribute("aria-labelledby")) and bool(dialog.get_attribute("aria-describedby"))
        focus_inside = dialog.evaluate("el => el.contains(document.activeElement)")
        page.keyboard.press("Shift+Tab")
        focus_trapped = dialog.evaluate("el => el.contains(document.activeElement)")
        page.keyboard.press("Escape")
        page.wait_for_timeout(100)
        closed = page.get_by_role("dialog").count() == 0
        focus_returned = page.evaluate("document.activeElement?.textContent?.includes('Thêm chức danh')")
        good = has_name and focus_inside and focus_trapped and closed and focus_returned and not errors
        print(f"{'PASS' if good else 'FAIL'} dialog width={width}: named={has_name}, focusInside={focus_inside}, shiftTabTrapped={focus_trapped}, escapeClosed={closed}, focusReturned={focus_returned}, pageErrors={errors}")
        if not good:
            failures.append(width)
        context.close()
    browser.close()
    if failures:
        raise SystemExit(f"dialog accessibility failures: {failures}")
    print("TOTAL 2 PASS 0 FAIL")
