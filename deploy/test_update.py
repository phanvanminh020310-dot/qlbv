"""Exercise update.sh fail-closed orchestration with fake Docker/Git/curl.

No Docker, VPS, credentials, network, or real PostgreSQL restore is used here.
The backup's actual pg_dump/pg_restore still requires VPS acceptance.
Run: python3 -m unittest discover -s deploy -p 'test_update.py' -v
"""
import os
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

SOURCE = Path(__file__).with_name('update.sh')
FAKE = '''#!/usr/bin/env python3
import os, pathlib, sys
name=pathlib.Path(sys.argv[0]).name; a=sys.argv[1:]
with open(os.environ['CALL_LOG'],'a') as f: f.write(name+' '+ ' '.join(a)+'\\n')
if name=='curl' and '-w' in a and '%{http_code}' in a: sys.stdout.write(os.environ.get('FAKE_HTTP_CODE','200')); sys.exit(0)
if name=='curl' and os.environ.get('API_CRASH') and any(':4000/' in x for x in a): sys.stderr.write('curl: (7) Failed to connect\\n'); sys.exit(7)
if name=='docker':
 if 'version' in a: sys.exit(0)
 if a[:1]==['inspect'] and os.environ.get('API_CRASH') and a[-1]=='qlbs-api':
  c=pathlib.Path(os.environ['CALL_LOG']+'.restarts'); n=int(c.read_text())+1 if c.exists() else 1; c.write_text(str(n)); print('restarting', n); sys.exit(0)
 if 'logs' in a and os.environ.get('API_CRASH'):
  print('qlbs-api  | Nest can\\'t resolve dependencies of the AssetAuditService (?)'); sys.exit(0)
 if a[:2]==['builder','prune']:
  if os.environ.get('PRUNE_OLD_FLAG_FAIL') and '--keep-storage' in a: sys.stderr.write('unknown flag: --keep-storage\\n'); sys.exit(125)
  print('ID\\tRECLAIMABLE\\tSIZE\\nabc\\ttrue\\t1.2GB\\nTotal:\\t1.2GB'); sys.exit(0)
 if 'exec' in a and 'pg_restore' in a:
  data=sys.stdin.buffer.read();sys.exit(0 if data.startswith(b'PGDMP') and os.environ.get('DUMP_MODE')!='corrupt' else 1)
 if 'exec' in a:
  mode=os.environ.get('DUMP_MODE','good')
  if mode=='fail':sys.stdout.write('partial');sys.exit(1)
  if mode!='empty':sys.stdout.write('PGDMP fake CLI fixture only')
 sys.exit(0)
if name=='git':
 if a[:1]==['rev-parse']: print('a'*40)
 elif a[:1]==['diff'] and '--quiet' in a: sys.exit(1 if os.environ.get('DIRTY') else 0)
 elif a[:2]==['stash','pop'] and os.environ.get('STASH_CONFLICT'):sys.exit(1)
 elif a[:1]==['pull'] and os.environ.get('MODIFY_ENV'):pathlib.Path('.env').write_text('UNEXPECTED=changed\\n')
 elif a[:1]==['log']: print('aaaaaaa fixture commit')
 sys.exit(0)
sys.exit(0)
'''


class UpdateSafetyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='qlbs-update-test-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'deploy').mkdir()
        shutil.copyfile(SOURCE, self.root / 'deploy/update.sh')
        (self.root / '.env').write_text('FIXTURE_ONLY=not-a-secret\n')
        (self.root / 'docker-compose.yml').write_text('services: {}\n')
        ssl = self.root / 'data/ssl'
        ssl.mkdir(parents=True)
        (ssl / 'server.crt').write_text('fixture certificate, not a real certificate')
        (ssl / 'server.key').write_text('fixture key, not a real key')
        # Mặc định coi như bản đang chạy khớp HEAD giả ('a'*40) → giữ nguyên hành vi các test cũ
        (self.root / 'data/.deployed-commit').write_text('a' * 40 + '\n')
        self.bin = self.root / 'fake-bin'
        self.bin.mkdir()
        for name in ('docker', 'git', 'curl'):
            path = self.bin / name
            path.write_text(FAKE)
            path.chmod(0o700)
        self.log = self.root / 'calls.log'

    def run_update(self, mode='good', args=None, **extra):
        env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ['PATH'], 'CALL_LOG': str(self.log), 'DUMP_MODE': mode, **extra}
        for key in ('QLBS_OLD_COMMIT', 'QLBS_UPDATE_REEXEC', 'QLBS_UPDATE_BACKUP_DIR'):
            env.pop(key, None)
        result = subprocess.run(['bash', 'deploy/update.sh', *(args or ['--all', '--no-pull', '--backup'])], cwd=self.root, env=env, text=True, capture_output=True, timeout=15)
        return result, self.log.read_text()

    def assert_no_build(self, calls):
        self.assertNotIn('compose build', calls)
        self.assertNotIn('compose up', calls)
        self.assertNotIn('git pull', calls)

    def test_failed_dump_stops_before_pull_build_and_removes_partial_file(self):
        result, calls = self.run_update('fail', ['--all', '--backup'])
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assert_no_build(calls)
        self.assertFalse(list(self.root.glob('data/upgrade-backups/**/*.partial')))
        self.assertEqual((self.root / '.env').read_text(), 'FIXTURE_ONLY=not-a-secret\n')

    def test_empty_dump_stops_before_pull_build(self):
        result, calls = self.run_update('empty', ['--all', '--backup'])
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assert_no_build(calls)

    def test_unreadable_dump_stops_before_pull_build(self):
        result, calls = self.run_update('corrupt', ['--all', '--backup'])
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assert_no_build(calls)

    def test_success_preserves_config_cert_and_makes_private_snapshot_before_build(self):
        originals = {p: (self.root / p).read_bytes() for p in ['.env', 'docker-compose.yml', 'data/ssl/server.crt', 'data/ssl/server.key']}
        result, calls = self.run_update()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertLess(calls.index('pg_dump'), calls.index('compose build api'))
        self.assertIn('pg_restore --list', calls)
        self.assertIn('compose build web', calls)
        self.assertIn('http://127.0.0.1:4000/health', calls, 'old .env without API_PORT must use default, not terminate under pipefail')
        self.assertIn('http://127.0.0.1:3000/login', calls)
        snapshots = list(self.root.glob('data/upgrade-backups/pre-update-*'))
        self.assertEqual(len(snapshots), 1)
        snapshot = snapshots[0]
        self.assertEqual(stat.S_IMODE(snapshot.stat().st_mode), 0o700)
        for path in ['.env', 'database.dump', 'ssl/server.key']:
            self.assertEqual((snapshot / path).stat().st_mode & 0o077, 0)
        for path, content in originals.items():
            self.assertEqual((self.root / path).read_bytes(), content)
        self.assertEqual((snapshot / '.env').read_bytes(), originals['.env'])
        self.assertEqual((snapshot / 'ssl/server.crt').read_bytes(), originals['data/ssl/server.crt'])

    def test_api_crash_loop_stops_waiting_early_prints_log_and_hides_curl_noise(self):
        result, calls = self.run_update(API_CRASH='1')
        out = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1, out)
        self.assertIn('khởi động lại liên tục', out)
        self.assertIn("Nest can't resolve dependencies", out, 'log lỗi thật của container phải được in')
        self.assertNotIn('Failed to connect', out, 'không in lỗi curl từng lần thử')
        self.assertLessEqual(calls.count(':4000/health'), 5, 'không chờ đủ 240 giây khi container đang sập')
        self.assertIn('http://127.0.0.1:3000/login', calls, 'vẫn kiểm tra các dịch vụ còn lại')

    def test_build_prunes_buildkit_cache_keeping_recent_5gb(self):
        result, calls = self.run_update()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('docker builder prune -af --keep-storage 5GB', calls)
        self.assertLess(calls.index('compose build web'), calls.index('builder prune'))
        self.assertIn('giải phóng 1.2GB', result.stdout)

    def test_missing_deployed_marker_rebuilds_both_once_and_records_commit(self):
        # Code đã pull từ trước nhưng chưa từng được dựng (không có dấu) → phải dựng lại, không báo "không có gì mới"
        (self.root / 'data/.deployed-commit').unlink()
        result, calls = self.run_update(args=['--no-pull'])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('compose build api', calls)
        self.assertIn('compose build web', calls)
        self.assertIn('Chưa có dấu bản đã triển khai', result.stdout)
        self.assertEqual((self.root / 'data/.deployed-commit').read_text().strip(), 'a' * 40)
        # Lần chạy tiếp theo: đã có dấu khớp HEAD → không dựng lại
        self.log.write_text('')
        result, calls = self.run_update(args=['--no-pull'])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn('compose build', calls)

    def test_unknown_deployed_commit_forces_rebuild(self):
        (self.root / 'data/.deployed-commit').write_text('b' * 40)
        bad = self.bin / 'git'
        bad.write_text(FAKE.replace("if name=='git':\n", "if name=='git':\n if a[:1]==['cat-file']: sys.exit(1)\n", 1))
        bad.chmod(0o700)
        result, calls = self.run_update(args=['--no-pull'])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('compose build web', calls)
        self.assertIn('Không tìm thấy commit đã triển khai', result.stdout)

    def test_failed_health_check_does_not_record_deployed_commit(self):
        (self.root / 'data/.deployed-commit').unlink()
        result, _ = self.run_update(args=['--no-pull'], API_CRASH='1')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / 'data/.deployed-commit').exists(), 'lần chạy lỗi không được đánh dấu đã triển khai')

    def test_no_change_run_still_prunes_build_cache(self):
        result, calls = self.run_update(args=['--no-pull'])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn('compose build', calls)
        self.assertIn('docker builder prune -af --keep-storage 5GB', calls)

    def test_build_cache_keep_override_and_new_docker_flag_fallback(self):
        result, calls = self.run_update(QLBS_BUILD_CACHE_KEEP='10GB', PRUNE_OLD_FLAG_FAIL='1')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('docker builder prune -af --reserved-space 10GB', calls)

    def test_build_cache_prune_can_be_disabled_and_rejects_bad_value(self):
        result, calls = self.run_update(QLBS_BUILD_CACHE_KEEP='off')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn('builder prune', calls)
        self.log.unlink()
        result, calls = self.run_update(QLBS_BUILD_CACHE_KEEP='5GB; rm -rf /')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('docker builder prune -af --keep-storage 5GB', calls)

    def test_stash_conflict_stops_before_build_instead_of_warning_and_continuing(self):
        result, calls = self.run_update(args=['--all', '--backup'], DIRTY='1', STASH_CONFLICT='1')
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('git stash pop', calls)
        self.assertNotIn('compose build', calls)
        self.assertNotIn('compose up', calls)

    def test_unexpected_env_change_during_pull_stops_before_build(self):
        result, calls = self.run_update(args=['--all', '--backup'], MODIFY_ENV='1')
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn('compose build', calls)
        self.assertTrue(list(self.root.glob('data/upgrade-backups/pre-update-*/.env')))

CERTBOT_FAKE = r'''#!/usr/bin/env python3
import os, pathlib, subprocess, sys
args=sys.argv[1:]
with open(os.environ['CALL_LOG'],'a') as f: f.write('certbot '+' '.join(args)+'\\n')
if args and args[0] == 'plugins':
    print('dns-cloudflare')
    raise SystemExit(0)
if args and args[0] == 'renew' and os.environ.get('RENEW_FAIL'):
    raise SystemExit(1)
if args and args[0] == 'certonly':
    domain=args[args.index('-d')+1]
    out=pathlib.Path(os.environ['QLBS_LE_ROOT'])/'live'/domain
    out.mkdir(parents=True, exist_ok=True)
    subprocess.run(['/usr/bin/openssl','req','-x509','-newkey','rsa:2048','-nodes',
                    '-keyout',str(out/'privkey.pem'),'-out',str(out/'fullchain.pem'),
                    '-days','1','-subj',f'/CN={domain}',
                    '-addext',f'subjectAltName=DNS:{domain}'], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
raise SystemExit(0)
'''


class DomainHttpsOrchestrationTests(unittest.TestCase):
    """Run the DNS-01/Nginx branch inside a root-mapped user namespace.

    All system paths and binaries are fake or test-local. The only real binary is
    openssl, used solely to create a throwaway self-signed fixture whose SAN is
    checked by update.sh; no DNS, Cloudflare, Docker, or HTTP connection occurs.
    """

    def setUp(self):
        UpdateSafetyTests.setUp(self)
        if not shutil.which('unshare'):
            self.skipTest('unshare is unavailable for root-mapped orchestration test')
        (self.root / '.env').write_text(
            'WEB_PORT=3001\nAPI_PORT=4000\n'
            'CORS_ORIGINS=https://existing.example\n'
            'SCAN_BASE_URL=https://172.16.13.75:3000\n'
            'HTTPS_DOMAIN=qlbv.bvqy4.io.vn\n'
            'LETSENCRYPT_EMAIL=it@example.test\n'
        )
        self.system = self.root / 'system'
        credentials = self.system / 'secrets/cloudflare-dns.ini'
        credentials.parent.mkdir(parents=True)
        credentials.write_text('dns_cloudflare_api_token = test\n')
        credentials.chmod(0o600)
        certbot = self.bin / 'certbot'
        certbot.write_text(CERTBOT_FAKE)
        certbot.chmod(0o700)
        # Generic fake commands log their name/args and return success; nginx -t,
        # systemctl reload, and curl SNI probes remain completely offline.
        for name in ('nginx', 'systemctl'):
            path = self.bin / name
            path.write_text(FAKE)
            path.chmod(0o700)

    def run_tls_update(self, renew_fail=False, **extra):
        env = {
            **os.environ,
            **extra,
            'PATH': str(self.bin) + os.pathsep + os.environ['PATH'],
            'CALL_LOG': str(self.log),
            'DUMP_MODE': 'good',
            'QLBS_SYSTEM_ROOT': str(self.system),
            'QLBS_LE_ROOT': str(self.root / 'letsencrypt'),
            'QLBS_NGINX_ROOT': str(self.root / 'nginx-root'),
            'QLBS_RENEW_BIN': str(self.root / 'renew/qlbs-certbot-renew'),
            'QLBS_CRON_FILE': str(self.root / 'cron/qlbs-letsencrypt-renew'),
            'RENEW_FAIL': '1' if renew_fail else '',
        }
        for key in ('QLBS_OLD_COMMIT', 'QLBS_UPDATE_REEXEC', 'QLBS_UPDATE_BACKUP_DIR'):
            env.pop(key, None)
        return subprocess.run(
            ['unshare', '--user', '--map-root-user', '--', 'bash', 'deploy/update.sh', '--api', '--no-pull'],
            cwd=self.root, env=env, text=True, capture_output=True, timeout=30,
        )

    def test_https_500_from_broken_api_does_not_block_rebuild_that_fixes_it(self):
        # Sự cố thật: lần cập nhật trước làm API chết → https://domain/health trả 500. Bước kiểm tra TLS
        # (chạy TRƯỚC dựng lại) không được dừng script, nếu không bản sửa API không bao giờ được dựng.
        result = self.run_tls_update(FAKE_HTTP_CODE='500')
        calls = self.log.read_text()
        out = result.stdout + result.stderr
        self.assertIn('compose build api', calls, out)
        self.assertIn('compose up -d --no-deps api', calls, out)
        self.assertIn('ứng dụng phía sau chưa sẵn sàng', out)
        self.assertEqual(result.returncode, 1, 'kiểm tra cuối vẫn báo lỗi vì HTTPS /login còn 500')
        self.assertIn('lỗi nằm ở ứng dụng phía sau', out)

    def test_dns01_hostname_config_preserves_legacy_and_recreates_api(self):
        legacy = {p: (self.root / p).read_bytes() for p in ['data/ssl/server.crt', 'data/ssl/server.key']}
        result = self.run_tls_update()
        calls = self.log.read_text()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('certbot certonly', calls)
        self.assertIn('certbot renew', calls)
        self.assertIn('--dry-run', calls)
        self.assertIn('nginx -t', calls)
        self.assertIn('systemctl reload nginx', calls)
        self.assertIn('--resolve qlbv.bvqy4.io.vn:443:172.16.13.75', calls)
        self.assertIn('compose build api', calls)
        self.assertIn('compose up -d --no-deps api', calls)

        config = (self.root / 'nginx-root/sites-available/qlbs-domain-https.conf').read_text()
        self.assertIn('listen 172.16.13.75:443 ssl http2;', config)
        self.assertIn('server_name qlbv.bvqy4.io.vn;', config)
        self.assertIn('proxy_pass http://127.0.0.1:3001;', config)
        self.assertNotIn('listen 3000', config)
        self.assertTrue((self.root / 'nginx-root/sites-enabled/qlbs-domain-https.conf').is_symlink())

        env_text = (self.root / '.env').read_text()
        self.assertIn('SCAN_BASE_URL=https://qlbv.bvqy4.io.vn', env_text)
        self.assertIn('PUBLIC_URL=https://qlbv.bvqy4.io.vn', env_text)
        cors = next(line for line in env_text.splitlines() if line.startswith('CORS_ORIGINS='))
        self.assertIn('https://existing.example', cors)
        self.assertIn('https://172.16.13.75:3000', cors)
        self.assertEqual(cors.count('https://qlbv.bvqy4.io.vn'), 1)
        self.assertNotIn('dns_cloudflare_api_token', env_text)
        self.assertEqual((self.system / 'secrets/cloudflare-dns.ini').stat().st_mode & 0o777, 0o600)
        renew = (self.root / 'renew/qlbs-certbot-renew').read_text()
        self.assertIn('renew --quiet', renew)
        self.assertIn('"$@"', renew)
        self.assertIn('qlbs-certbot-renew', (self.root / 'cron/qlbs-letsencrypt-renew').read_text())
        for path, content in legacy.items():
            self.assertEqual((self.root / path).read_bytes(), content)

    def test_staging_renewal_network_failure_keeps_verified_production_hostname(self):
        legacy = {p: (self.root / p).read_bytes() for p in ['data/ssl/server.crt', 'data/ssl/server.key']}
        result = self.run_tls_update(renew_fail=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('Không kết nối được Let’s Encrypt staging', result.stdout)
        self.assertTrue((self.root / 'nginx-root/sites-enabled/qlbs-domain-https.conf').is_symlink())
        env_text = (self.root / '.env').read_text()
        self.assertIn('SCAN_BASE_URL=https://qlbv.bvqy4.io.vn', env_text)
        self.assertIn('https://172.16.13.75:3000', env_text)
        self.assertTrue((self.root / 'renew/qlbs-certbot-renew').is_file())
        self.assertTrue((self.root / 'cron/qlbs-letsencrypt-renew').is_file())
        for path, content in legacy.items():
            self.assertEqual((self.root / path).read_bytes(), content)


if __name__ == '__main__':
    unittest.main()
