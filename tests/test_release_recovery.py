"""發布失敗後，不得把失敗產物當成可用版本。"""
from contextlib import ExitStack
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import update_monthly as monthly


class Recovery(unittest.TestCase):
    @unittest.skipUnless(os.getenv('EXITPULSE_DISPOSABLE_DATABASE_URL'), 'requires empty disposable PostgreSQL')
    def test_month_visibility_and_recovery(self):
        pg = monthly.od_postgres
        with TemporaryDirectory() as tmp, ExitStack() as stack:
            root = Path(tmp)
            stack.enter_context(patch.dict(os.environ, {
                'EXITPULSE_DATABASE_URL': os.environ['EXITPULSE_DISPOSABLE_DATABASE_URL'],
                'EXITPULSE_DEFAULT_JSON': str(root / 'default.json'),
            }))
            with pg.database() as db:
                self.assertFalse(db.execute("SELECT EXISTS (SELECT FROM pg_namespace WHERE nspname LIKE 'exitpulse%')").fetchone()[0])
                pg.init_catalog(db)

            def source(month):
                path = root / f'{month}.csv'
                path.write_text('日期,時段,進站,出站,人次\n' + ''.join(
                    f'{month}-{day:02},{hour},台北車站,西門,10\n'
                    for day in range(1, 31) for hour in (7, 8, 9)), encoding='utf-8')
                return [(path, False)]

            stack.enter_context(patch.object(monthly.import_od, 'month_sources', side_effect=source))
            stack.enter_context(patch.object(monthly.import_od, 'CACHE', root))
            stack.enter_context(patch.object(monthly, 'ROOT', root))
            stack.enter_context(patch.object(monthly, 'check_holiday_file'))
            stack.enter_context(patch.object(monthly, 'notify'))
            stack.enter_context(patch.object(sys, 'argv', ['update_monthly.py']))
            stack.enter_context(patch.object(monthly.import_od, 'fetch_index', return_value=[{'month': '2026-11'}]))
            monthly.import_od.build('2026-09')
            with pg.database() as db:
                monthly.build_ref.rebuild(db)

            def check_state(expected):
                with pg.database() as reader:
                    self.assertEqual(pg.months(reader), expected)
                    rows = reader.execute('SELECT DISTINCT month FROM exitpulse_ref.station_month ORDER BY month')
                    self.assertEqual([r[0] for r in rows], expected)

            backup = monthly.backup_catalog_and_ref

            def before_publish():
                check_state(['2026-09'])
                backup()

            stack.enter_context(patch.object(monthly, 'backup_catalog_and_ref', side_effect=before_publish))
            with patch.object(monthly, 'run_step', side_effect=RuntimeError('smoke failed')) as smoke:
                with self.assertRaises(SystemExit) as error:
                    monthly.main()
                self.assertEqual(error.exception.code, 1)
                smoke.assert_called_once()
            check_state(['2026-09'])
            with patch.object(monthly, 'run_step', return_value=subprocess.CompletedProcess([], 0, stdout='{}')):
                monthly.main()
            check_state(['2026-09', '2026-11'])
            self.assertEqual((root / 'default.json').read_text(), '{}')
            self.assertEqual(len(list((root / 'data/backups').glob('*.sql'))), 2)

    def test_month_failure_keeps_last_static_file_and_catalog(self):
        for failure in ('backup', 'smoke', 'generate', 'replace', None):
            with self.subTest(failure=failure), TemporaryDirectory() as tmp, ExitStack() as stack:
                target = Path(tmp) / 'default.json'
                target.write_bytes(b'old')
                catalog = ['2025-09']
                stack.enter_context(patch.dict(os.environ, {'EXITPULSE_DEFAULT_JSON': str(target)}))
                stack.enter_context(patch.object(sys, 'argv', ['update_monthly.py']))
                stack.enter_context(patch.object(monthly.import_od, 'CACHE', Path(tmp)))
                stack.enter_context(patch.object(monthly.import_od, 'fetch_index', return_value=[{'month': '2026-09'}]))
                stack.enter_context(patch.object(monthly, 'notify'))
                stack.enter_context(patch.object(monthly, 'check_volume_sanity'))
                stack.enter_context(patch.object(monthly, 'backup_catalog_and_ref',
                                                 side_effect=OSError() if failure == 'backup' else None))
                db = MagicMock()
                db.month_exists.side_effect = lambda _, month: month in catalog
                stack.enter_context(patch.object(monthly.import_od, 'build'))
                stack.enter_context(patch.object(monthly.verify_od, 'verify_month'))
                stack.enter_context(patch.object(monthly.build_ref, 'rebuild', return_value=({}, [])))
                db.months.side_effect = lambda _: catalog.copy()
                db.publish_month.side_effect = lambda _, month: catalog.append(month)
                stack.enter_context(patch.object(monthly, 'od_postgres', db))
                stack.enter_context(patch.object(monthly.rollback_month, 'rollback',
                                                 side_effect=lambda month, **_: catalog.remove(month)))

                def run(title, args, capture=False):
                    if args[0] == 'tools/smoke.py':
                        self.assertEqual(target.read_bytes(), b'old')
                        if failure == 'smoke':
                            raise RuntimeError('smoke')
                    if args[0] == 'tools/analyze_od.py' and failure == 'generate':
                        raise RuntimeError('generate')
                    return subprocess.CompletedProcess(args, 0, stdout='{"current":"2026-09"}')

                stack.enter_context(patch.object(monthly, 'run_step', side_effect=run))
                if failure == 'replace':
                    stack.enter_context(patch.object(Path, 'replace', side_effect=OSError()))
                if failure:
                    with self.assertRaises(SystemExit) as result:
                        monthly.main()
                    self.assertEqual(result.exception.code, 1)
                    self.assertEqual(catalog, ['2025-09'])
                    self.assertEqual(target.read_bytes(), b'old')
                    if failure == 'backup':
                        db.publish_month.assert_not_called()
                else:
                    monthly.main()
                    self.assertEqual(catalog, ['2025-09', '2026-09'])
                    self.assertIn('2026-09', target.read_text())

    def test_failed_dump_leaves_no_partial_backup(self):
        def fail(args, **kwargs):
            self.assertNotIn('secret', str(args))
            kwargs['stdout'].write(b'partial')
            return subprocess.CompletedProcess(args, 1)

        with TemporaryDirectory() as tmp, patch.object(monthly, 'ROOT', Path(tmp)), \
                patch.dict(os.environ, {'EXITPULSE_DATABASE_URL': 'postgresql://u:secret@localhost/db'}), \
                patch.object(monthly.shutil, 'which', return_value='pg_dump'), \
                patch.object(monthly.subprocess, 'run', side_effect=fail):
            with self.assertRaises(RuntimeError):
                monthly.backup_catalog_and_ref()
            self.assertFalse(list(Path(tmp).rglob('*.sql')))


@unittest.skipUnless(sys.platform.startswith('linux'), 'VPS shell integration requires Linux')
class Deploy(unittest.TestCase):
    def test_tag_guard_and_previous_assets(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'deploy').mkdir()
            script = root / 'deploy/update-all.sh'
            script.write_text((ROOT / 'deploy/update-all.sh').read_text())
            fake = root / 'bin'
            fake.mkdir()
            for name, body in [('node', 'echo 22'), ('npm', 'true'), ('docker', 'exit 1')]:
                cmd = fake / name
                cmd.write_text('#!/bin/sh\n' + body + '\n')
                cmd.chmod(0o755)
            web = root / 'apps/web/dist/web/browser'
            (web / 'od').mkdir(parents=True)
            (web / 'od/default.json').write_text('example')
            releases = root / 'releases'
            old = releases / 'old'
            (old / 'od').mkdir(parents=True)
            (old / 'od/default.json').write_text('live')
            (old / 'main-AAAAAAAA.js').write_text('old')
            current = releases / 'current'
            current.symlink_to('old')
            env = os.environ | {'PATH': f'{fake}:{os.environ["PATH"]}', 'EXITPULSE_WEB_RELEASES': str(releases)}

            def git(*args):
                return subprocess.check_output(['git', *args], cwd=root, text=True).strip()

            git('init', '-q', '-b', 'main')
            git('remote', 'add', 'origin', '.')
            git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '--allow-empty', '-m', 'old')
            git('tag', 'v1.0.0')
            old_sha = git('rev-parse', 'HEAD')
            git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '--allow-empty', '-m', 'new')
            git('tag', 'v1.0.1')
            sha = git('rev-parse', 'HEAD')
            for request in ['bad', f'release v1.0.0 {old_sha}', f'release v1.0.0 {sha}']:
                result = subprocess.run(['bash', script, 'upgrade'], cwd=root,
                                        env=env | {'SSH_ORIGINAL_COMMAND': request})
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(current.resolve(), old)
            # 遠端已重新發布 v1.0.1，部署目錄仍留著舊標籤。
            upstream = root / 'upstream.git'
            git('clone', '--bare', '.', str(upstream))
            git('remote', 'set-url', 'origin', str(upstream))
            git('tag', '-f', 'v1.0.1', old_sha)
            (web / 'main-BBBBBBBB.js').write_text('new')
            subprocess.run(['bash', script, 'upgrade'], cwd=root, check=True,
                           env=env | {'SSH_ORIGINAL_COMMAND': f'release v1.0.1 {sha}'})
            self.assertEqual(git('rev-parse', 'v1.0.1^{commit}'), sha)
            self.assertEqual((current / 'main-AAAAAAAA.js').read_text(), 'old')
            self.assertEqual((current / 'od/default.json').read_text(), 'live')
            (web / 'main-BBBBBBBB.js').rename(web / 'main-CCCCCCCC.js')
            subprocess.run(['bash', script, 'web'], cwd=root, check=True, env=env)
            self.assertFalse((current / 'main-AAAAAAAA.js').exists())
            self.assertEqual((current / 'main-BBBBBBBB.js').read_text(), 'new')
