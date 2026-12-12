"""Mocked shell/layout regression for representative clinical, asset, attendance and work routes."""
import json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3100"
ROUTES = [
    "/tai-san/danh-sach", "/tai-san/tra-cuu", "/tai-san/nghiep-vu", "/tai-san/kiem-ke", "/tai-san/bao-tri", "/tai-san/doanh-nghiep", "/tai-san/khau-hao", "/tai-san/danh-muc", "/tai-san/so-quan-ly",
    "/ho-so-benh-an", "/ho-so-benh-an/quy-trinh", "/ho-so-benh-an/tao-moi",
    "/cham-cong-truc", "/cham-cong-truc/danh-muc", "/lich-truc/lich-hoc",
    "/cong-viec/danh-sach", "/cong-viec/lich", "/cong-viec/kanban",
    "/dashboard", "/ca-nhan", "/thong-bao",
]
VIEWPORTS = [(1440, "desktop"), (390, "mobile"), (320, "narrow mobile")]
USER = {"id": 1, "username": "admin", "fullName": "Quản trị viên", "title": "Admin", "departmentId": 1,
        "departmentName": "Phòng CNTT", "roles": ["ADMIN"], "permissions": ["*", "asset.view", "asset.manage", "attendance.view", "duty.view"],
        "dataScope": "ALL", "departmentIds": [1], "isSuperAdmin": True, "sessionId": "core-route-smoke"}

def mock(route):
    path = route.request.url.split("/api", 1)[-1].split("?", 1)[0]
    if path == "/auth/me":
        data = USER
    elif path == "/notifications":
        data = {"items": [], "total": 0, "page": 1, "pageSize": 20, "totalPages": 1, "unread": 0}
    elif path.startswith("/settings/public"):
        data = {}
    else:
        data = []
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": data}))

with sync_playwright() as p:
    browser = p.chromium.launch()
    failures = []
    for route in ROUTES:
        for width, label in VIEWPORTS:
            for theme in ("light", "dark"):
                context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme)
                context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
                context.add_init_script("localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');")
                context.route("**/api/**", mock)
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(BASE + route, wait_until="networkidle")
                state = page.evaluate("() => ({overflow:document.documentElement.scrollWidth > innerWidth, heading:!!document.querySelector('h1')})")
                okay = not state["overflow"] and state["heading"] and not errors
                print(f"{'PASS' if okay else 'FAIL'} {route} {label} {theme}: overflow={state['overflow']} heading={state['heading']} pageErrors={len(errors)}")
                if not okay:
                    failures.append((route, width, theme, state, errors[:2]))
                context.close()
    browser.close()
    if failures:
        raise SystemExit(f"core-route responsive failures: {failures}")
    print(f"TOTAL {len(ROUTES) * len(VIEWPORTS) * 2} PASS 0 FAIL")
