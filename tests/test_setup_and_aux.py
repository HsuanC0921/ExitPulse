"""自動化建庫（setup.py）與輔助更新（update_auxiliary.py）單元測試。"""
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest
from unittest.mock import MagicMock, patch

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import json
import os
import notify
import setup
import update_auxiliary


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


class NotifyTests(unittest.TestCase):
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


if __name__ == '__main__':
    unittest.main()
