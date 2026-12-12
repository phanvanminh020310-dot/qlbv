"""Mocked responsive/a11y regression for representative report and admin routes.

Run with a production Next server on :3100:
  python3 docs/ui-smoke/admin_catalog_responsive_smoke.py
API is mocked; no database or production data is used.
"""
import json
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("SMOKE_BASE", "http://127.0.0.1:3100")
USER = {
    "id": 1, "username": "admin", "fullName": "Quản trị viên", "title": "Admin",
    "departmentId": 1, "departmentName": "Phòng CNTT", "roles": ["ADMIN"],
    "permissions": ["job_title.view", "job_title.create", "job_title.update", "job_title.delete",
                    "management_position.view", "management_position.create", "management_position.update", "management_position.delete",
                    "employee_type.view", "employee_type.create", "employee_type.update", "employee_type.delete"],
    "dataScope": "ALL", "departmentIds": [1], "isSuperAdmin": True, "sessionId": "catalog-responsive-smoke",
}
PAGES = [
    ("/quan-tri/chuc-danh", "/job-titles"),
    ("/quan-tri/chuc-vu", "/management-positions"),
    ("/quan-tri/loai-nhan-vien", "/employee-types"),
    ("/quan-tri/nguoi-dung", "/users"),
    ("/quan-tri/mau-in", "/print/templates"),
    ("/bao-cao/mau", "/reports/templates"),
    ("/quan-tri/vai-tro", "/roles/matrix"),
    ("/bao-cao", "/reports/templates"),
    ("/bao-cao/nhap-lieu", "/reports/templates"),
    ("/bao-cao/tuy-bien", "/studio/pages"),
    ("/bao-cao/tong-hop", "/reports/summary"),
    ("/quan-tri/sao-luu", "/backups"),
    ("/bao-cao/tuy-bien/7", "/studio/pages/7"),
]
VIEWPORTS = [(1440, "desktop"), (1024, "small desktop"), (768, "tablet"), (390, "mobile"), (320, "narrow mobile")]
if os.environ.get("SMOKE_ROUTE"):
    PAGES = [item for item in PAGES if item[0] == os.environ["SMOKE_ROUTE"]]
    if not PAGES:
        raise SystemExit(f"Unknown SMOKE_ROUTE: {os.environ['SMOKE_ROUTE']}")

def mock(route, expected_list_path):
    request = route.request
    path = request.url.split("/api", 1)[-1].split("?", 1)[0]
    payload = []
    if path == "/auth/me":
        payload = USER
    elif path == "/notifications":
        payload = {"items": [], "total": 0, "page": 1, "pageSize": 20, "totalPages": 1, "unread": 0}
    elif path == expected_list_path and path == "/roles/matrix":
        payload = {"roles": [{"id": 1, "code": "AUDIT_TEST", "name": "Vai trò thử", "description": "Mock", "dataScope": "ALL", "priority": 1, "color": "#1769AA", "isSystem": False, "active": True}], "permissions": [{"id": 1, "code": "report.view", "module": "report", "action": "view", "name": "Xem báo cáo"}], "granted": {"AUDIT_TEST": ["report.view"]}}
    elif path == "/roles/1":
        payload = {"id": 1, "code": "AUDIT_TEST", "name": "Vai trò thử", "description": "Mock", "dataScope": "ALL", "priority": 1, "color": "#1769AA", "isSystem": False, "active": True, "members": [{"id": 9, "username": "tester", "fullName": "Người kiểm thử"}]}
    elif path == "/reports/summary":
        payload = {"period": {"period": "week", "from": "2026-12-01", "to": "2026-12-07", "label": "Tuần 01/12–07/12"}, "departments": [], "indicators": [], "totals": {}, "missing": []}
    elif path == "/backups":
        payload = {"dir": "/mock/backups", "items": [], "total": 0, "totalSize": 0, "diskFree": 1000000, "restoring": False, "retention": {"keepCount": 7, "exportRetentionDays": 30, "temporaryRetentionHours": 24}}
    elif path == expected_list_path:
        payload = {"items": [], "total": 0, "page": 1, "pageSize": 50, "totalPages": 0}
    elif path == "/utilities/menu":
        payload = []
    elif path == "/print/modules":
        payload = {"items": []}
    elif path == "/studio/sources":
        payload = {"sources": [], "vocabulary": {"aggs": {}, "filterOps": {}, "datePresets": {}, "buckets": {}}}
    elif path == "/studio/pages/7":
        payload = {"id": 7, "code": "SMOKE_REPORT", "name": "Báo cáo thử", "description": "Mock responsive", "kind": "REPORT", "scope": "PERSONAL", "roleCode": "", "ownerId": 1, "layout": {"widgets": []}, "isDefault": False, "updatedAt": "2026-12-10T00:00:00.000Z"}
    elif path == "/studio/pages":
        payload = []
    elif path.startswith("/settings/public"):
        payload = {}
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": payload}))

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    failures = []
    for route_path, api_path in PAGES:
        for width, label in VIEWPORTS:
            for theme in ("light", "dark"):
                context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme)
                context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
                context.add_init_script(f"localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');localStorage.setItem('qlbs_theme','{theme}');")
                page_errors = []
                context.route("**/api/**", lambda r: mock(r, api_path))
                page = context.new_page()
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.goto(BASE + route_path, wait_until="networkidle")
                page.wait_for_timeout(150)
                overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
                overflow_nodes = page.evaluate("""() => [...document.querySelectorAll('body *')].map(el => ({tag:el.tagName, cls:typeof el.className==='string'?el.className:'', text:(el.innerText||'').slice(0,60), r:el.getBoundingClientRect().right, w:el.getBoundingClientRect().width})).filter(x => x.r > innerWidth + 1).slice(0,8)""") if overflow else []
                has_labeled_search = True
                if api_path in ("/job-titles", "/management-positions", "/employee-types", "/users"):
                    has_labeled_search = page.locator('input[aria-label]').evaluate_all("els => els.some(el => (el.placeholder || '').startsWith('Tìm theo') && el.getAttribute('aria-label') === el.placeholder && !el.disabled && el.tabIndex >= 0)")
                unnamed_controls = page.evaluate("""() => [...document.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role=button]:not([aria-disabled=true])')].filter(el => {
                  if (!el.getClientRects().length) return false;
                  const name = el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.labels?.[0]?.innerText || el.getAttribute('placeholder');
                  return !name?.trim();
                }).slice(0, 8).map(el => ({tag:el.tagName, type:el.type||'', cls:typeof el.className==='string'?el.className:'', html:el.outerHTML.slice(0,140)}))""")
                result = not overflow and not page_errors and page.locator("h1").count() > 0 and has_labeled_search and not unnamed_controls
                if not result:
                    failures.append((route_path, width, theme, overflow, page_errors, overflow_nodes, has_labeled_search, unnamed_controls))
                print(("PASS" if result else "FAIL") + f" {route_path} {label} {theme}: overflow={overflow}, pageErrors={len(page_errors)}, labeledSearch={has_labeled_search}, unnamedControls={len(unnamed_controls)}" + (f", nodes={overflow_nodes}" if overflow else "") + (f", unnamed={unnamed_controls}" if unnamed_controls else ""))
                context.close()
    browser.close()
    if failures:
        raise SystemExit(f"{len(failures)} responsive checks failed: {failures}")
    print(f"TOTAL {len(PAGES) * len(VIEWPORTS) * 2} PASS 0 FAIL")
