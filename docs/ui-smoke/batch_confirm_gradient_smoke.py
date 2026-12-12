"""Chạy: cd frontend && npx next build && npx next start -p 3100 -H 127.0.0.1; rồi python3 docs/ui-smoke/batch_confirm_gradient_smoke.py
(Playwright Python cài ở /tmp, API được mock hoàn toàn — không dùng dữ liệu thật).

Smoke batch giao diện: ConfirmHost, Tr row-click, gradient, focus ring, theme sáng/tối, 5 khổ màn hình."""
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('SMOKE_BASE', 'http://127.0.0.1:3100')
OUT = os.environ.get('SMOKE_OUT', '/tmp/pw/shots')
os.makedirs(OUT, exist_ok=True)
USER = {
    'id': 1, 'username': 'admin', 'fullName': 'Quản trị viên', 'title': 'Admin', 'departmentId': 1,
    'departmentName': 'Phòng CNTT', 'roles': ['ADMIN'], 'permissions': [
        'task.view', 'task.manage', 'task.create', 'task.template.manage', 'notification.view', 'duty.view',
        'duty.attendance.view', 'duty.attendance.manage', 'dashboard.view', 'user.view', 'asset.view'],
    'dataScope': 'ALL', 'departmentIds': [1], 'isSuperAdmin': True, 'sessionId': 's1',
}
TEMPLATES = [{'id': 7, 'name': 'Bảo trì máy chủ', 'title': 'Bảo trì máy chủ', 'description': 'Kiểm tra định kỳ', 'priority': 'NORMAL',
              'estimateHours': '2', 'dueDays': 3, 'checklist': ['Sao lưu'], 'labels': ['IT'], 'departmentId': None, 'createdBy': 1, 'active': True}]
calls = []

def handler(route, request):
    url = request.url
    path = re.sub(r'^.*?/api', '', url).split('?')[0]
    calls.append((request.method, path))
    body = {'success': True, 'data': []}
    if path == '/auth/me':
        body['data'] = USER
    elif path == '/tasks/templates' and request.method == 'GET':
        body['data'] = TEMPLATES
    elif path.startswith('/tasks/templates/') and request.method == 'DELETE':
        body['data'] = {'ok': True}
    elif path == '/dashboard/summary':
        body['data'] = {'scope': {'dataScope': 'ALL', 'departmentIds': [1], 'departmentId': 1, 'isSuperAdmin': True},
            'hsba': {'total': 120, 'pending': 8, 'completed': 100, 'returned': 2, 'today': 5,
                     'trend': [{'day': f'2026-12-{d:02d}', 'total': d, 'completed': d - 1} for d in range(1, 15)]},
            'reports': {'departments': 20, 'departmentsToday': 12, 'entriesToday': 40, 'entriesPeriod': 300,
                        'trend': [{'day': f'2026-12-{d:02d}', 'cells': d * 3} for d in range(1, 15)]},
            'users': {'users': 150, 'active': 140}, 'departments': {'total': 25, 'reportable': 20},
            'jobs': [{'id': 1, 'code': 'BK', 'name': 'Sao lưu', 'cron': '0 2 * * *', 'lastStatus': 'SUCCESS', 'lastRunAt': '2026-12-12T02:00:00Z', 'runCount': 10, 'failCount': 0, 'active': True}],
            'recentAudit': [{'id': 1, 'username': 'admin', 'fullName': 'Quản trị viên', 'action': 'UPDATE', 'module': 'users', 'entity': 'user', 'description': 'Cập nhật người dùng', 'createdAt': '2026-12-12T03:00:00Z'}]}
    elif path == '/notifications' and request.method == 'GET':
        items = [{'id': i, 'title': f'Thông báo {i}', 'body': 'Nội dung thông báo', 'level': 'INFO', 'link': '/', 'module': 'tasks',
                  'entityId': str(i), 'readAt': '2026-12-12T01:00:00Z' if i % 2 else None, 'createdAt': '2026-12-12T01:00:00Z'} for i in range(1, 6)]
        body['data'] = {'items': items, 'total': 5, 'page': 1, 'pageSize': 20, 'totalPages': 1, 'unread': 2}
    elif path == '/notifications/modules':
        body['data'] = {'items': [{'module': 'tasks', 'total': 5}]}
    elif path in ('/tasks/meta',):
        body['data'] = {'departments': [], 'projects': [], 'templates': TEMPLATES, 'labels': [], 'statuses': [], 'priorities': [{'value': 'NORMAL', 'label': 'Bình thường'}], 'permissions': {'canAssign': True, 'canManage': True, 'canReport': True, 'canExport': True, 'canPrint': True, 'seesAll': True}}
    elif path.startswith('/settings') or path.startswith('/branding') or 'config' in path:
        body['data'] = {}
    route.fulfill(status=200, content_type='application/json', body=json.dumps(body))

results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {extra}' if extra else ''))

with sync_playwright() as p:
    b = p.chromium.launch()
    def new_page(width=1440, height=900, dark=False, reduced=False):
        ctx = b.new_context(viewport={'width': width, 'height': height}, color_scheme='dark' if dark else 'light',
                            reduced_motion='reduce' if reduced else 'no-preference', has_touch=width < 800)
        ctx.add_cookies([{'name': 'qlbs_access', 'value': 'tok', 'url': BASE}])
        ctx.add_init_script(f"""localStorage.setItem('qlbs_access_token','tok');localStorage.setItem('qlbs_refresh_token','r');
            localStorage.setItem('qlbs_theme','{'dark' if dark else 'light'}');""")
        ctx.route('**/api/**', handler)
        pg = ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        return ctx, pg, errs

    # 1) ConfirmHost: mở, Esc huỷ (không gọi DELETE), xác nhận → DELETE, focus trả về nút
    ctx, pg, errs = new_page()
    pg.goto(BASE + '/cong-viec/mau', wait_until='networkidle')
    btn = pg.get_by_label('Xoá mẫu Bảo trì máy chủ')
    btn.wait_for(timeout=15000)
    btn.click()
    dlg = pg.locator('[data-confirm-host] [role="dialog"]')
    dlg.wait_for(timeout=5000)
    check('confirm: dialog hiện, nêu tên đối tượng', 'Bảo trì máy chủ' in dlg.inner_text())
    check('confirm: focus nằm trong hộp thoại', pg.evaluate("document.querySelector('[data-confirm-host]').contains(document.activeElement)"))
    pg.screenshot(path=f'{OUT}/confirm-light.png')
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(300)
    check('confirm: Esc đóng hộp thoại', dlg.count() == 0)
    check('confirm: Esc không gọi DELETE', not any(m == 'DELETE' for m, _ in calls))
    check('confirm: focus trả về nút xoá', pg.evaluate("document.activeElement?.getAttribute('aria-label')") == 'Xoá mẫu Bảo trì máy chủ')
    btn.click(); dlg.wait_for()
    # Tab vòng trong hộp thoại
    for _ in range(4): pg.keyboard.press('Tab')
    check('confirm: Tab giữ focus trong hộp thoại', pg.evaluate("document.querySelector('[data-confirm-host]').contains(document.activeElement)"))
    dlg.locator('[data-confirm-ok]').click()
    pg.wait_for_timeout(500)
    check('confirm: Xác nhận gọi DELETE /tasks/templates/7', ('DELETE', '/tasks/templates/7') in calls)
    check('confirm: không lỗi JS', not errs, '; '.join(errs[:2]))
    ctx.close()

    # 2) Không còn window.confirm gốc trên các trang đã sửa (dialog handler sẽ bắt nếu có)
    ctx, pg, errs = new_page()
    native = []
    pg.on('dialog', lambda d: (native.append(d.message), d.dismiss()))
    calls.clear()
    pg.goto(BASE + '/thong-bao', wait_until='networkidle')
    check('thong-bao: trang tải không lỗi JS', not errs, '; '.join(errs[:2]))
    rb = pg.get_by_role('button', name=re.compile('đã đọc', re.I)).filter(has_text=re.compile('Xo', re.I))
    if rb.count():
        rb.first.click(); pg.wait_for_timeout(300)
        check('thong-bao: Xoá đã đọc mở ConfirmHost', pg.locator('[data-confirm-host] [role=dialog]').count() == 1)
        check('thong-bao: không còn window.confirm gốc', not native, str(native))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        check('thong-bao: Esc không gọi DELETE', not any(m == 'DELETE' for m, _ in calls))
    else:
        check('thong-bao: tìm thấy nút Xoá đã đọc', False)
    ctx.close()

    # 3) Ma trận khổ màn hình × theme cho dashboard, cá nhân, thông báo, mẫu công việc
    for route in ['/', '/ca-nhan', '/thong-bao', '/cong-viec/mau']:
        for w in [1440, 1024, 768, 390, 320]:
            for dark in (False, True):
                ctx, pg, errs = new_page(w, 900 if w > 500 else 780, dark)
                pg.goto(BASE + route, wait_until='networkidle')
                pg.wait_for_timeout(250)
                overflow = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                grad = pg.evaluate("""[...document.querySelectorAll('main *')].filter(e=>{const b=getComputedStyle(e).backgroundImage;return b.includes('gradient')&&!e.closest('[data-allow-pattern]')}).length""")
                name = f"{route} {w} {'dark' if dark else 'light'}"
                check(f'{name}: không tràn ngang', overflow <= 1, f'overflow={overflow}')
                check(f'{name}: không gradient trang trí', grad == 0, f'gradients={grad}')
                check(f'{name}: không lỗi JS', not errs, '; '.join(errs[:1]))
                check(f'{name}: không rơi vào error boundary', 'Đã xảy ra lỗi' not in pg.inner_text('body'))
                if w in (1440, 390):
                    pg.screenshot(path=f"{OUT}/{route.strip('/').replace('/', '_') or 'dashboard'}-{w}-{'dark' if dark else 'light'}.png")
                ctx.close()

    # 4) Focus ring bàn phím có outline, reduced motion tắt animation
    ctx, pg, errs = new_page(reduced=True)
    pg.goto(BASE + '/cong-viec/mau', wait_until='networkidle')
    pg.get_by_label('Xoá mẫu Bảo trì máy chủ').focus()
    pg.keyboard.press('Shift+Tab'); pg.keyboard.press('Tab')
    ow = pg.evaluate("getComputedStyle(document.activeElement).outlineStyle + ' ' + getComputedStyle(document.activeElement).outlineWidth")
    check('focus-visible có outline', 'solid' in ow or 'auto' in ow, ow)
    dur = pg.evaluate("(()=>{const d=document.createElement('div');d.className='animate-spin';document.body.append(d);return getComputedStyle(d).animationDuration})()")
    check('reduced motion: animation ≈ 0', dur in ('1e-05s', '0.00001s', '0s'), dur)
    ctx.close()
    b.close()

fails = [n for n, ok in results if not ok]
print(f'\nTOTAL {len(results)} PASS {len(results) - len(fails)} FAIL {len(fails)}')
sys.exit(1 if fails else 0)
