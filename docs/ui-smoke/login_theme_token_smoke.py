"""Login color-token regression: verifies light/dark token surfaces without changing approved colors."""
import json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3100"

def mock(route):
    path = route.request.url.split("/api", 1)[-1].split("?", 1)[0]
    data = {} if path.startswith("/settings/public") else []
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"success": True, "data": data}))

with sync_playwright() as p:
    browser = p.chromium.launch()
    failures = []
    for theme in ("light", "dark"):
        context = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme=theme)
        context.add_init_script(f"localStorage.setItem('qlbs_theme','{theme}');document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.toggle('dark','{theme}'==='dark'));")
        context.route("**/api/**", mock)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(BASE + "/login", wait_until="networkidle")
        page.get_by_text("Hệ thống quản lý bệnh viện", exact=True).wait_for()
        state = page.evaluate("""() => {
          const root = getComputedStyle(document.documentElement);
          const shell = document.querySelector('.app-viewport-min');
          const panel = shell?.querySelector(':scope > div');
          const badge = [...(panel?.querySelectorAll('div') || [])].find(el => el.textContent?.trim() === 'Hệ thống quản lý bệnh viện');
          const rgb = el => el ? getComputedStyle(el).backgroundColor : '';
          return {
            shellBg: rgb(shell), panelBg: rgb(panel), badgeBg: rgb(badge),
            tokenBg: root.getPropertyValue('--login-background').trim(),
            tokenPanel: root.getPropertyValue('--login-panel').trim(),
            tokenBadgeBg: root.getPropertyValue('--login-badge-background').trim(),
            tokenBadgeText: root.getPropertyValue('--login-badge-foreground').trim(),
            loginButton: [...document.querySelectorAll('button')].some(el => el.innerText.includes('Đăng nhập')),
            ctaBg: [...document.querySelectorAll('button')].find(el => el.innerText.includes('Đăng nhập')) ? getComputedStyle([...document.querySelectorAll('button')].find(el => el.innerText.includes('Đăng nhập'))).backgroundColor : '',
            primary: (() => { const probe = document.createElement('span'); probe.style.backgroundColor = 'var(--primary)'; document.body.append(probe); const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; })(),
            horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
          };
        }""")
        okay = bool(state["loginButton"]) and not state["horizontalOverflow"] and all(state[k] for k in ("tokenBg", "tokenPanel", "tokenBadgeBg", "tokenBadgeText")) and state["ctaBg"] == state["primary"] and not errors
        print(f"{'PASS' if okay else 'FAIL'} login {theme}: {state}, pageErrors={errors}")
        if not okay:
            failures.append((theme, state, errors))
        context.close()
    browser.close()
    if failures:
        raise SystemExit(f"login token failures: {failures}")
    print("TOTAL 2 PASS 0 FAIL")
