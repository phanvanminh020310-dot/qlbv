"""Mocked smoke for enterprise-asset PO classifications and themed active navigation."""
import json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3100"
USER = {"id": 1, "username": "admin", "fullName": "Quản trị viên", "title": "Admin", "departmentId": 1,
        "departmentName": "Phòng CNTT", "roles": ["ADMIN"], "permissions": ["*", "asset.view", "asset.catalog.manage"],
        "dataScope": "ALL", "departmentIds": [1], "isSuperAdmin": True, "sessionId": "enterprise-smoke"}

def mock(route):
    path = route.request.url.split("/api", 1)[-1].split("?", 1)[0]
    if path == "/auth/me":
        data = USER
    elif path == "/notifications":
        data = {"items": [], "total": 0, "page": 1, "pageSize": 20, "totalPages": 1, "unread": 0}
    elif path.startswith("/settings/public"):
        data = {}
    elif path == "/asset-enterprise/dashboard":
        data = {"assets": 0, "total_cost": 0, "open_work_orders": 0, "overdue_sla": 0, "open_purchase_orders": 0, "low_stock": 0, "contracts_expiring": 0}
    elif path in ("/asset-enterprise/workOrders", "/asset-enterprise/purchaseOrders", "/asset-enterprise/warehouses", "/asset-enterprise/bins"):
        data = []
    else:
        data = []
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": data}))

with sync_playwright() as p:
    browser = p.chromium.launch()
    failures = []
    for width, theme in ((1440, "light"), (390, "light"), (390, "dark")):
        context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme)
        context.add_cookies([{"name": "qlbs_access", "value": "smoke", "url": BASE}])
        context.add_init_script(f"localStorage.setItem('qlbs_access_token','smoke');localStorage.setItem('qlbs_refresh_token','refresh');localStorage.setItem('qlbs_theme','{theme}');")
        context.route("**/api/**", mock)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(BASE + "/tai-san/doanh-nghiep", wait_until="networkidle")
        page.get_by_role("button", name="Đơn mua hàng").click()
        page.wait_for_timeout(250)
        classification = page.get_by_label("Phân loại dòng 1")
        options = classification.locator("option").evaluate_all("els => els.map(el => el.value)")
        classification.select_option("LEASED")
        value_selected = classification.input_value() == "LEASED"
        active_bg = page.get_by_role("button", name="Đơn mua hàng").evaluate("el => getComputedStyle(el).backgroundColor")
        primary = page.evaluate("""() => {const probe=document.createElement('span');probe.style.backgroundColor='var(--primary)';document.body.append(probe);const c=getComputedStyle(probe).backgroundColor;probe.remove();return c;}""")
        overflow = page.evaluate("document.documentElement.scrollWidth > innerWidth")
        okay = {"ASSET", "CCDC", "SPARE_PART", "CONSUMABLE", "LEASED", "CIP"}.issubset(options) and value_selected and active_bg == primary and not overflow and not errors
        print(f"{'PASS' if okay else 'FAIL'} enterprise PO width={width} {theme}: classifications={options}, leasedSelected={value_selected}, activeMatchesPrimary={active_bg == primary}, overflow={overflow}, pageErrors={errors}")
        if not okay:
            failures.append((width, theme, options, value_selected, active_bg, primary, overflow, errors))
        context.close()
    browser.close()
    if failures:
        raise SystemExit(f"enterprise PO smoke failures: {failures}")
    print("TOTAL 3 PASS 0 FAIL")
