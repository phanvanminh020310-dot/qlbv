"""Broad mocked shell/responsive smoke across every page under the authenticated app route tree.
Uses empty API fixtures: validates route mounting, uncaught errors and page-level horizontal overflow only.
Dynamic route params are replaced with stable fake values (id=1, code=SMOKE).
Run against a production Next server on :3100.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3100"
APP_ROOT = Path(__file__).resolve().parents[2] / "frontend/src/app/(app)"
VIEWPORTS = [(1440, "desktop"), (390, "mobile")]
USER = {"id": 1, "username": "admin", "fullName": "Quản trị viên", "title": "Admin", "departmentId": 1,
        "departmentName": "Phòng CNTT", "roles": ["ADMIN"], "permissions": ["*"], "dataScope": "ALL",
        "departmentIds": [1], "isSuperAdmin": True, "sessionId": "app-route-shell-smoke"}

def route_for(path):
    parts = path.relative_to(APP_ROOT).parent.parts
    parts = ["1" if part == "[id]" else "SMOKE" if part.startswith("[") else part for part in parts]
    return "/" + "/".join(part for part in parts if part not in ("", "page.tsx"))

PUBLIC_ROUTES = ["/", "/login", "/kiosk/SMOKE", "/scan/SMOKE"]
ROUTES = sorted({route_for(path) for path in APP_ROOT.rglob("page.tsx")} | set(PUBLIC_ROUTES))
if os.environ.get("SMOKE_ROUTE"):
    ROUTES = [route for route in ROUTES if route == os.environ["SMOKE_ROUTE"]]
    if not ROUTES:
        raise SystemExit(f"Unknown SMOKE_ROUTE: {os.environ['SMOKE_ROUTE']}")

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
            context = browser.new_context(viewport={"width": width, "height": 900})
            context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
            context.add_init_script("localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');")
            context.route("**/api/**", mock)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(BASE + route, wait_until="networkidle")
            state = page.evaluate("() => ({overflow:document.documentElement.scrollWidth > innerWidth, title:document.title})")
            enterprise_nav = True
            enterprise_subnav_primary = True
            if route == "/tai-san/doanh-nghiep":
                enterprise_links = page.locator('a[href="/tai-san/doanh-nghiep"]')
                enterprise_nav = enterprise_links.count() >= 2 and enterprise_links.evaluate_all("els => els.some(el => el.getClientRects().length > 0)")
                enterprise_subnav_primary = page.evaluate("""() => {
                  const link = [...document.querySelectorAll('.thin-scroll.-mx-1 a[href="/tai-san/doanh-nghiep"]')].find(el => el.getClientRects().length);
                  const probe = document.createElement('span'); probe.style.backgroundColor = 'var(--primary)'; document.body.append(probe);
                  const primary = getComputedStyle(probe).backgroundColor; probe.remove();
                  return !!link && getComputedStyle(link).backgroundColor === primary;
                }""")
            okay = not state["overflow"] and enterprise_nav and enterprise_subnav_primary and not errors
            print(f"{'PASS' if okay else 'FAIL'} {route} {label}: overflow={state['overflow']} enterpriseNav={enterprise_nav} subnavUsesPrimary={enterprise_subnav_primary} pageErrors={len(errors)}")
            if not okay:
                failures.append((route, width, state, errors[:2]))
            context.close()
    browser.close()
    if failures:
        raise SystemExit(f"app route shell failures: {len(failures)}; first={failures[:8]}")
    print(f"TOTAL {len(ROUTES) * len(VIEWPORTS)} PASS 0 FAIL ({len(ROUTES)} routes)")
