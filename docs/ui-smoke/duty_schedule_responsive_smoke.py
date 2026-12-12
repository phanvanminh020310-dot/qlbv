"""Mocked responsive smoke for the seven duty-schedule routes.
API responses are empty fixtures; this validates shell/layout and runtime only.
"""
import json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3100"
ROUTES = ["/lich-truc", "/lich-truc/cua-toi", "/lich-truc/danh-muc", "/lich-truc/ky-lich", "/lich-truc/lich-hoc", "/lich-truc/theo-doi-xac-thuc", "/lich-truc/yeu-cau"]
VIEWPORTS = [(1440, "desktop"), (390, "mobile"), (320, "narrow mobile")]
USER = {"id": 1, "username": "admin", "fullName": "Quản trị viên", "title": "Admin", "departmentId": 1,
        "departmentName": "Phòng CNTT", "roles": ["ADMIN"], "permissions": ["duty_schedule.view", "duty_schedule.manage"],
        "dataScope": "ALL", "departmentIds": [1], "isSuperAdmin": True, "sessionId": "duty-responsive"}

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
        for width, viewport in VIEWPORTS:
            context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme="light")
            context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
            context.add_init_script("localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');")
            context.route("**/api/**", mock)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(BASE + route, wait_until="networkidle")
            page.wait_for_timeout(120)
            state = page.evaluate("""() => ({
              overflow: document.documentElement.scrollWidth > innerWidth,
              heading: !!document.querySelector('h1'),
              horizontalNodes: [...document.querySelectorAll('body *')].filter(el => {const r=el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && getComputedStyle(el).position !== 'fixed';}).length
            })""")
            tab_keyboard = True
            if page.get_by_role("tablist").count():
                tabs = page.get_by_role("tab")
                first = tabs.first
                first.focus()
                page.keyboard.press("ArrowRight")
                page.wait_for_timeout(30)
                tab_keyboard = tabs.nth(1).get_attribute("aria-selected") == "true" and tabs.nth(1).evaluate("el => document.activeElement === el")
            good = state["heading"] and not state["overflow"] and tab_keyboard and not errors
            print(f"{'PASS' if good else 'FAIL'} {route} {viewport}: overflow={state['overflow']} heading={state['heading']} tabsKeyboard={tab_keyboard} outOfViewportNodes={state['horizontalNodes']} pageErrors={len(errors)}")
            if not good:
                failures.append((route, width, state, errors[:2]))
            context.close()
    browser.close()
    if failures:
        raise SystemExit(f"duty schedule responsive failures ({len(failures)}): {failures}")
    print(f"TOTAL {len(ROUTES) * len(VIEWPORTS)} PASS 0 FAIL")
