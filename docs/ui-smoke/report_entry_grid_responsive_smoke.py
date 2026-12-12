"""Mocked responsive regression for the wide daily report-entry grid.

Run with a production Next server on :3100:
  python3 docs/ui-smoke/report_entry_grid_responsive_smoke.py
Uses only mock API responses; no backend/database or production data.
"""
import json
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("SMOKE_BASE", "http://127.0.0.1:3100")
USER = {
    "id": 7, "username": "tester", "fullName": "Người kiểm thử", "title": "Admin",
    "departmentId": 2, "departmentName": "Khoa Nội", "roles": ["ADMIN"],
    "permissions": ["report.view", "report.entry.view", "report.entry.manage", "report.export.excel", "report.export.pdf"],
    "dataScope": "ALL", "departmentIds": [2], "isSuperAdmin": True, "sessionId": "report-grid-smoke",
}
TEMPLATE = {"id": 27, "code": "DAILY", "name": "Báo cáo hoạt động", "title": "Báo cáo hoạt động chuyên môn hằng ngày",
            "departmentId": 2, "departmentName": "Khoa Nội", "defaultPeriod": "day", "footerNote": "Mock"}
COLUMNS = [
    {"id": i, "colKey": f"C{i:02d}", "label": f"Chỉ tiêu số liệu dài {i:02d}", "groupLabel": "Hoạt động chuyên môn", "kind": "INPUT", "formula": "", "format": "number", "unit": "lượt", "align": "right", "width": 120}
    for i in range(1, 13)
]
ROWS = [
    {"id": i, "rowLabel": f"Chỉ tiêu có tên mô tả dài để thử lưới trên thiết bị hẹp {i:02d}", "unit": "lượt", "agg": "SUM", "isBold": i == 1, "isTotal": False}
    for i in range(1, 9)
]
GRID = {
    "template": TEMPLATE,
    "columns": COLUMNS,
    "sections": [{"id": 3, "title": "I. HOẠT ĐỘNG CHUYÊN MÔN", "note": "", "rows": ROWS, "blocks": []}],
    "period": {"from": "2026-12-10", "to": "2026-12-10", "label": "10/12/2026", "period": "day"},
    "days": ["2026-12-10"],
    "values": {f"{row['id']}|{column['colKey']}|2026-12-10": row["id"] * 10 + column["id"] for row in ROWS for column in COLUMNS},
    "notes": {},
    "stats": {"totalCells": len(ROWS) * len(COLUMNS), "filledCells": len(ROWS) * len(COLUMNS), "entryCount": len(ROWS) * len(COLUMNS)},
    "locked": None,
}
VIEWPORTS = [(1440, "desktop"), (1024, "small desktop"), (768, "tablet"), (390, "mobile"), (320, "narrow mobile")]


def mock(route):
    path = route.request.url.split("/api", 1)[-1].split("?", 1)[0]
    if path == "/auth/me":
        data = USER
    elif path == "/notifications":
        data = {"items": [], "total": 0, "page": 1, "pageSize": 20, "totalPages": 1, "unread": 0}
    elif path == "/reports/templates":
        data = {"items": [TEMPLATE], "total": 1, "page": 1, "pageSize": 100, "totalPages": 1}
    elif path == "/reports/entries/grid":
        data = GRID
    elif path == "/utilities/menu":
        data = []
    elif path.startswith("/settings/public"):
        data = {}
    else:
        data = []
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": data}))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    failures = []
    for width, label in VIEWPORTS:
        for theme in ("light", "dark"):
            context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme)
            context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
            context.add_init_script(f"localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');localStorage.setItem('qlbs_theme','{theme}');")
            context.route("**/api/**", mock)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(BASE + "/bao-cao/nhap-lieu", wait_until="networkidle")
            page.locator('.thin-scroll.overflow-x-auto table tbody tr').nth(8).wait_for(timeout=15000)
            state = page.evaluate("""() => {
              const wrap = document.querySelector('.thin-scroll.overflow-x-auto');
              const table = wrap?.querySelector('table');
              const inputs = [...(table?.querySelectorAll('tbody input') || [])];
              return {
                pageOverflow: document.documentElement.scrollWidth > innerWidth,
                hasGrid: !!table && table.querySelectorAll('tbody tr').length >= 9,
                scrollContainer: !!wrap,
                innerTableWider: !!wrap && wrap.scrollWidth > wrap.clientWidth,
                allGridInputsNamedAndFocusable: inputs.length === 96 && inputs.every(el => !!el.getAttribute('aria-label') && el.tabIndex >= 0),
              };
            }""")
            first_input = page.locator('.thin-scroll.overflow-x-auto tbody input[aria-label]').first
            first_input.focus()
            page.keyboard.press('Tab')
            tab_moves_in_grid = bool(page.evaluate("document.activeElement?.getAttribute('aria-label')"))
            okay = not state["pageOverflow"] and state["hasGrid"] and state["scrollContainer"] and state["allGridInputsNamedAndFocusable"] and tab_moves_in_grid and not errors
            if width <= 768:
                okay = okay and state["innerTableWider"]
            if not okay:
                failures.append((width, theme, state, errors))
            print(("PASS" if okay else "FAIL") + f" report-entry {label} {theme}: {state}, pageErrors={errors}")
            context.close()
    browser.close()
    if failures:
        raise SystemExit(f"responsive report-grid failures: {failures}")
    print("TOTAL 10 PASS 0 FAIL")
