"""自動化建庫（setup.py）與輔助更新（update_auxiliary.py）單元測試。"""
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import ssl
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
import unittest
from unittest.mock import MagicMock, patch

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import json
import os
import shutil
import subprocess
import notify
import setup
import update_auxiliary


def bash_executable():
    git = shutil.which('git')
    if git:
        candidate = Path(git).resolve().parent.parent / 'bin' / 'bash.exe'
        if candidate.is_file():
            return str(candidate)
    return shutil.which('bash')


class SetupBootstrapTests(unittest.TestCase):
    def test_parse_dbname_and_maintenance_url_support_uri_and_libpq(self):
        uri = 'postgresql://exitpulse:secret@127.0.0.1:55432/exitpulse_custom?sslmode=disable'
        self.assertEqual(setup.parse_dbname(uri), 'exitpulse_custom')
        self.assertEqual(
            setup.maintenance_url(uri),
            'postgresql://exitpulse:secret@127.0.0.1:55432/postgres?sslmode=disable',
        )

        libpq = 'host=db user=exitpulse dbname=my_db password=pw'
        self.assertEqual(setup.parse_dbname(libpq), 'my_db')
        self.assertEqual(setup.maintenance_url(libpq), 'host=db user=exitpulse dbname=postgres password=pw')

    def test_months_back_wraps_across_years(self):
        self.assertEqual(setup.months_back('2026-03', 12), '2025-04')
        self.assertEqual(setup.months_back('2026-01', 1), '2026-01')

    def test_ensure_database_exists_creates_missing_utf8_database(self):
        admin_conn = MagicMock()
        admin_ctx = MagicMock()
        admin_ctx.__enter__.return_value = admin_conn
        admin_ctx.__exit__.return_value = False
        target_conn = MagicMock()

        calls = []

        def fake_connect(url, **kwargs):
            calls.append((url, kwargs))
            if len(calls) == 1:
                raise psycopg.errors.InvalidCatalogName('database "exitpulse" does not exist')
            if 'dbname=postgres' in url or '/postgres' in url:
                return admin_ctx
            return target_conn

        with patch('psycopg.connect', side_effect=fake_connect):
            setup.ensure_database_exists('postgresql://exitpulse:pw@127.0.0.1:55432/exitpulse')

        self.assertEqual(len(calls), 3)
        admin_conn.execute.assert_called_once()
        sql_arg = admin_conn.execute.call_args[0][0]
        self.assertIn('CREATE DATABASE', sql_arg.as_string(None))
        self.assertIn("ENCODING 'UTF8'", sql_arg.as_string(None))
        target_conn.close.assert_called_once()


class AuxiliaryYearsTests(unittest.TestCase):
    def test_target_holiday_years_checks_current_and_next_year_by_default(self):
        with patch.object(update_auxiliary, 'date') as mock_date:
            mock_date.today.return_value = date(2026, 11, 21)
            self.assertEqual(update_auxiliary.target_holiday_years(), [2026, 2027])
        self.assertEqual(update_auxiliary.target_holiday_years(2028), [2028])

    def test_auxiliary_run_writes_both_holiday_years_before_one_rebuild(self):
        def fetch(url, *, timeout):
            year = next(year for year in ('2026', '2027') if year in url)
            first_day = date(int(year), 1, 1)
            response = MagicMock()
            response.__enter__.return_value.read.return_value = json.dumps([
                {'date': (first_day + timedelta(days=offset)).strftime('%Y%m%d'), 'isHoliday': offset == 0}
                for offset in range(365)
            ]).encode()
            return response

        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            def check_written_calendars(*_args, **_kwargs):
                for year in (2026, 2027):
                    calendar = json.loads((root / 'tools' / 'holidays' / f'{year}.json').read_text(encoding='utf-8'))
                    self.assertEqual(calendar[0]['date'], f'{year}-01-01')

            with patch.object(update_auxiliary, 'ROOT', root), \
                    patch.object(update_auxiliary, 'date') as current_date, \
                    patch.object(sys, 'argv', ['update_auxiliary.py', '--skip-population', '--skip-station-info']), \
                    patch.dict(os.environ, {'EXITPULSE_UPDATE_METRO_MAP': '0'}), \
                    patch.object(update_auxiliary.urllib.request, 'urlopen', side_effect=fetch), \
                    patch.object(update_auxiliary.subprocess, 'run', side_effect=check_written_calendars) as rebuild:
                current_date.today.return_value = date(2026, 11, 21)
                update_auxiliary.main()
                rebuild.assert_called_once_with([sys.executable, '-u', 'tools/build_ref.py'], cwd=root, check=True)

    def test_unavailable_holiday_source_keeps_existing_data_and_alerts(self):
        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            existing = root / 'tools' / 'holidays' / '2026.json'
            existing.parent.mkdir(parents=True)
            existing.write_text('[{"date":"2026-01-01","isHoliday":true}]', encoding='utf-8')
            before = existing.read_bytes()
            with patch.object(update_auxiliary, 'ROOT', root), \
                    patch.object(update_auxiliary, 'date') as current_date, \
                    patch.object(sys, 'argv', ['update_auxiliary.py', '--skip-population', '--skip-station-info']), \
                    patch.dict(os.environ, {'EXITPULSE_UPDATE_METRO_MAP': '0'}), \
                    patch.object(update_auxiliary.urllib.request, 'urlopen', side_effect=OSError('offline')), \
                    patch.object(update_auxiliary, 'send_alert') as alert, \
                    patch.object(update_auxiliary.subprocess, 'run') as rebuild:
                current_date.today.return_value = date(2026, 11, 21)
                update_auxiliary.main()
                alert.assert_called_once_with('ExitPulse 輔助資料更新失敗', '未更新：2027 年假日曆')
                rebuild.assert_not_called()
            self.assertEqual(existing.read_bytes(), before)
            self.assertFalse(existing.with_name('2027.json').exists())

    def test_unavailable_population_source_keeps_cache_and_alerts(self):
        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            existing = root / 'data' / 'district-pop.json'
            existing.parent.mkdir(parents=True)
            existing.write_text('{"臺北市中正區":{"population":100}}', encoding='utf-8')
            before = existing.read_bytes()
            with patch.object(update_auxiliary, 'ROOT', root), \
                    patch.object(sys, 'argv', ['update_auxiliary.py', '--year', '2026', '--skip-station-info']), \
                    patch.dict(os.environ, {'EXITPULSE_UPDATE_METRO_MAP': '0'}), \
                    patch.object(update_auxiliary, 'update_holiday', return_value=False), \
                    patch.object(update_auxiliary.urllib.request, 'urlopen', side_effect=OSError('offline')), \
                    patch.object(update_auxiliary, 'send_alert') as alert:
                update_auxiliary.main()
            self.assertEqual(existing.read_bytes(), before)
            alert.assert_called_once_with('ExitPulse 輔助資料更新失敗', '未更新：行政區人口')

    def test_failed_metro_map_update_alerts(self):
        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            with patch.object(update_auxiliary, 'ROOT', root), \
                    patch.object(sys, 'argv', ['update_auxiliary.py', '--year', '2026', '--skip-population', '--skip-station-info', '--with-metro-map']), \
                    patch.dict(os.environ, {'EXITPULSE_UPDATE_METRO_MAP': '0'}), \
                    patch.object(update_auxiliary, 'update_holiday', return_value=False), \
                    patch.object(update_auxiliary, 'update_metro_map', side_effect=RuntimeError('overpass 502')), \
                    patch.object(update_auxiliary, 'send_alert') as alert:
                self.assertEqual(update_auxiliary.main(), 1)
            alert.assert_called_once_with('ExitPulse 輔助資料更新失敗', '未更新：捷運路網圖資')

    @unittest.skipUnless(shutil.which('node'), 'Node.js is required for the metro-fetch integration test')
    def test_failed_metro_map_fetch_keeps_existing_geojson(self):
        repo = Path(__file__).resolve().parents[1]
        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            script = root / 'tools' / 'fetch-metro-osm.mjs'
            script.parent.mkdir(parents=True)
            script.write_text((repo / 'tools' / 'fetch-metro-osm.mjs').read_text(encoding='utf-8'), encoding='utf-8')
            cache = root / 'apps' / 'web' / 'public' / 'metro'
            cache.mkdir(parents=True)
            originals = {
                'lines.geojson': b'{"type":"FeatureCollection","features":["existing-lines"]}',
                'stations.geojson': b'{"type":"FeatureCollection","features":["existing-stations"]}',
            }
            for name, payload in originals.items():
                (cache / name).write_bytes(payload)
            preload = root / 'fail-fetch.mjs'
            preload.write_text("globalThis.fetch = async () => new Response('upstream failure', { status: 502 });\n", encoding='utf-8')

            result = subprocess.run(
                [shutil.which('node'), '--import', preload.as_uri(), 'tools/fetch-metro-osm.mjs'],
                cwd=root, capture_output=True, text=True, timeout=15, check=False,
            )

            self.assertNotEqual(result.returncode, 0)
            self.assertIn('overpass 502', result.stderr)
            for name, payload in originals.items():
                self.assertEqual((cache / name).read_bytes(), payload)

    def test_station_info_import_failure_propagates_to_scheduler(self):
        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            with patch.object(update_auxiliary, 'ROOT', root), \
                    patch.object(sys, 'argv', ['update_auxiliary.py', '--year', '2026', '--skip-population']), \
                    patch.dict(os.environ, {'EXITPULSE_UPDATE_METRO_MAP': '0'}), \
                    patch.object(update_auxiliary, 'update_holiday', return_value=False), \
                    patch.object(update_auxiliary.subprocess, 'run', side_effect=subprocess.CalledProcessError(7, ['station_info.py', '--import'])):
                with self.assertRaises(subprocess.CalledProcessError):
                    update_auxiliary.main()

    @unittest.skipUnless(bash_executable(), 'Bash is required for the scheduler alert integration test')
    def test_update_all_notifies_when_aux_command_fails(self):
        repo = Path(__file__).resolve().parents[1]
        with TemporaryDirectory() as workdir:
            root = Path(workdir)
            deploy = root / 'deploy'
            tools = root / 'tools'
            fake_bin = root / 'bin'
            deploy.mkdir()
            tools.mkdir()
            fake_bin.mkdir()
            script = deploy / 'update-all.sh'
            script.write_text((repo / 'deploy' / 'update-all.sh').read_text(encoding='utf-8'), encoding='utf-8')
            (tools / 'notify.py').write_text((repo / 'tools' / 'notify.py').read_text(encoding='utf-8'), encoding='utf-8')
            capture = root / 'commands.txt'
            fake_python = fake_bin / 'python3'
            fake_python.write_text(
                '#!/usr/bin/env bash\n'
                'printf "%s\\n" "$*" >> "$EXITPULSE_TEST_CAPTURE"\n'
                'case "$*" in *tools/update_auxiliary.py*) exit 17;; esac\n'
                'exit 0\n',
                encoding='utf-8',
            )
            fake_python.chmod(0o755)
            environment = os.environ | {
                'PATH': str(fake_bin) + os.pathsep + os.environ.get('PATH', ''),
                'EXITPULSE_TEST_CAPTURE': str(capture),
            }

            result = subprocess.run(
                [bash_executable(), str(script), 'aux'], cwd=root, env=environment,
                capture_output=True, text=True, timeout=15, check=False,
            )

            self.assertNotEqual(result.returncode, 0)
            self.assertTrue(capture.exists(), f'alert command was not captured: {result.stdout}\n{result.stderr}')
            commands = capture.read_text(encoding='utf-8')
            self.assertIn('-u tools/update_auxiliary.py', commands)
            self.assertIn('tools/notify.py --title ExitPulse 自動任務失敗（aux）', commands)
            self.assertEqual(result.returncode, 17)
            log = (root / 'data/alerts.log').read_text(encoding='utf-8').splitlines()
            self.assertEqual(len(log), 1)
            self.assertRegex(log[0], r'^\S+Z ExitPulse task=aux exit=17$')
            self.assertIn(log[0], result.stderr)


class NotifyTests(unittest.TestCase):
    def test_invalid_webhook_does_not_mask_the_original_failure(self):
        with patch.dict(os.environ, {'EXITPULSE_ALERT_WEBHOOK': 'http://invalid.local'}, clear=True):
            self.assertFalse(notify.send_alert('更新失敗', '資料格式錯誤'))

    @unittest.skipUnless(shutil.which('openssl'), 'openssl required for local TLS listener')
    def test_aux_failure_reaches_local_https_webhook(self):
        received = []

        class Receiver(BaseHTTPRequestHandler):
            def do_POST(self):
                received.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
                self.send_response(204)
                self.end_headers()

            def log_message(self, *args):
                pass

        with TemporaryDirectory() as workdir, HTTPServer(('127.0.0.1', 0), Receiver) as server:
            key, cert = (Path(workdir) / name for name in ('key.pem', 'cert.pem'))
            config = Path(workdir) / 'openssl.cnf'
            config.write_text('[req]\ndistinguished_name=dn\n[dn]\n', encoding='ascii')
            subprocess.run(['openssl', 'req', '-config', str(config), '-x509', '-newkey', 'rsa:2048', '-nodes',
                            '-keyout', str(key), '-out', str(cert), '-days', '1',
                            '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1'],
                           check=True, capture_output=True)
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(cert, key)
            server.socket = context.wrap_socket(server.socket, server_side=True)
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            env = {'EXITPULSE_ALERT_WEBHOOK': f'https://127.0.0.1:{server.server_port}/',
                   'SSL_CERT_FILE': str(cert), 'NO_PROXY': '*'}
            try:
                with (patch.dict(os.environ, env, clear=True),
                      patch.object(sys, 'argv', ['update_auxiliary.py', '--year', '2026', '--skip-station-info']),
                      patch.object(update_auxiliary, 'update_holiday', return_value=False),
                      patch.object(update_auxiliary, 'update_district_population', side_effect=OSError('offline'))):
                    self.assertEqual(update_auxiliary.main(), 1)
            finally:
                server.shutdown()
                worker.join()
            self.assertEqual(len(received), 1)
            self.assertEqual(received[0]['title'], 'ExitPulse 輔助資料更新失敗')
            self.assertIn('未更新：行政區人口', received[0]['text'])

    def test_send_alert_skips_cleanly_when_unconfigured(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(notify.send_alert('Test', 'Msg'))

    def test_build_alert_payload_contains_discord_and_slack_keys(self):
        payload = notify.build_alert_payload('更新失敗', 'HTTP 500', host='test-host')
        self.assertEqual(payload['title'], '更新失敗')
        self.assertIn('[test-host ·', payload['content'])
        self.assertEqual(payload['content'], payload['text'])

    def test_send_alert_posts_json_to_configured_webhook(self):
        captured = {}

        class FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return b'ok'

        def fake_urlopen(req, timeout=0):
            captured['url'] = req.full_url
            captured['body'] = json.loads(req.data.decode('utf-8'))
            return FakeResp()

        with patch.dict(os.environ, {'EXITPULSE_ALERT_WEBHOOK': 'https://example.invalid/hook'}, clear=True):
            with patch('urllib.request.urlopen', side_effect=fake_urlopen):
                self.assertTrue(notify.send_alert('任務失敗', 'exit 1'))

        self.assertEqual(captured['url'], 'https://example.invalid/hook')
        self.assertIn('exit 1', captured['body']['content'])

    def test_send_alert_posts_json_to_configured_telegram_chat(self):
        captured = {}

        class FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return b'ok'

        def fake_urlopen(req, timeout=0):
            captured['url'] = req.full_url
            captured['body'] = json.loads(req.data.decode('utf-8'))
            return FakeResp()

        with patch.dict(os.environ, {
            'EXITPULSE_TELEGRAM_BOT_TOKEN': 'test-token',
            'EXITPULSE_TELEGRAM_CHAT_ID': 'test-chat',
        }, clear=True):
            with patch('urllib.request.urlopen', side_effect=fake_urlopen):
                self.assertTrue(notify.send_alert('任務失敗', 'station info import failed'))

        self.assertEqual(captured['url'], 'https://api.telegram.org/bottest-token/sendMessage')
        self.assertEqual(captured['body']['chat_id'], 'test-chat')
        self.assertIn('station info import failed', captured['body']['text'])


if __name__ == '__main__':
    unittest.main()
