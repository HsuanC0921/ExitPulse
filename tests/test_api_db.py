"""需連線 PostgreSQL 的 FastAPI 合約測試：使用 TestClient 驗證真實資料回應與錯誤碼。"""
import os
import sys
import unittest
from pathlib import Path
from psycopg.errors import DivisionByZero

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'apps' / 'api'))
sys.path.insert(0, str(ROOT / 'tools'))

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402
from analyze_od import get_pair, get_radar  # noqa: E402
from od_postgres import database, get_availability, get_catalog, get_months, month_exists, open_month, publish_month  # noqa: E402
from query_od import get_calendar, get_matrix, get_network, get_relation_hours, get_station, get_trend  # noqa: E402
from station_info import get_station_info  # noqa: E402

POSTGRES = os.getenv('EXITPULSE_DATABASE_URL') or os.getenv('PGDATABASE')


@unittest.skipUnless(POSTGRES, 'PostgreSQL connection not configured')
class RealDatabaseContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(main.app)

    def test_failed_catalog_transaction_is_never_visible_to_another_connection(self):
        month = '2099-12'
        with database() as reader:
            self.assertFalse(month_exists(reader, month), 'The transaction fixture month must be unpublished')
            with self.assertRaises(DivisionByZero):
                with database() as writer:
                    publish_month(writer, month)
                    self.assertTrue(month_exists(writer, month))
                    self.assertFalse(month_exists(reader, month))
                    writer.execute('SELECT 1 / 0')
            self.assertFalse(month_exists(reader, month))

    def test_months_and_station_match_imported_functions(self):
        r_months = self.client.get('/api/v1/od/months')
        self.assertEqual(r_months.status_code, 200)
        self.assertEqual(r_months.json(), get_months())

        r_st = self.client.get('/api/v1/od/station', params={
            'name': '台北車站', 'period': '2026-09', 'compare': '2022-09',
            'days': 'weekday', 'start': 7, 'end': 10,
        })
        self.assertEqual(r_st.status_code, 200)
        self.assertEqual(r_st.json(), get_station('台北車站', '2026-09', '2022-09', 'weekday', 7, 10, limit=200))

    def test_radar_pair_and_matrix_contracts(self):
        r_radar = self.client.get('/api/v1/od/radar', params={
            'baseline': '2022-09', 'current': '2026-09', 'start': 7, 'end': 10, 'weekend': False,
        })
        self.assertEqual(r_radar.status_code, 200)
        self.assertEqual(r_radar.json()['commonStations'], get_radar('2022-09', '2026-09', 7, 10, False)['commonStations'])

        r_pair = self.client.get('/api/v1/od/pair', params={
            'baseline': '2022-09', 'current': '2026-09', 'origin': '台北車站', 'destination': '市政府', 'weekend': False,
        })
        self.assertEqual(r_pair.status_code, 200)
        self.assertEqual(r_pair.json(), get_pair('2022-09', '2026-09', '台北車站', '市政府', False))

        r_mat = self.client.get('/api/v1/od/matrix', params={
            'period': '2026-09', 'days': 'weekday', 'start': 7, 'end': 10, 'limit': 12,
        })
        self.assertEqual(r_mat.status_code, 200)
        self.assertEqual(r_mat.json(), get_matrix('2026-09', 'weekday', 7, 10, 12))

    def test_hours_mismatch_unrecorded_hours_missing_month_and_bad_request(self):
        # 兩期在 02-07 無法形成完整的比較日期，應回傳可用的 05-07。
        r_mismatch = self.client.get('/api/v1/od/radar', params={
            'baseline': '2022-09', 'current': '2026-09', 'start': 2, 'end': 7, 'weekend': False,
        })
        self.assertEqual(r_mismatch.status_code, 422)
        body = r_mismatch.json()
        self.assertEqual(body.get('code'), 'hours_mismatch')
        recorded = body['recordedHours']
        self.assertEqual(set(recorded), {'baseline', 'current'})
        for hours in recorded.values():
            self.assertEqual([hour for hour in hours if 2 <= hour < 7], [5, 6])
        self.assertEqual(body['suggested'], [5, 7])

        # 2026-09-15 的 02-05 時段無旅次紀錄，應回 422 unrecorded_hours
        r_unrec = self.client.get('/api/v1/od/matrix', params={
            'period': '2026-09-15', 'days': 'all', 'start': 2, 'end': 5,
        })
        self.assertEqual(r_unrec.status_code, 422)
        self.assertEqual(r_unrec.json().get('code'), 'unrecorded_hours')

        # 尚未匯入的月份應回 404
        r_missing = self.client.get('/api/v1/od/matrix', params={
            'period': '1999-01', 'days': 'weekday', 'start': 7, 'end': 10,
        })
        self.assertEqual(r_missing.status_code, 404)

        # 不合法參數應回 400
        r_bad = self.client.get('/api/v1/od/radar', params={
            'baseline': '2026-09', 'current': '2026-09', 'start': 7, 'end': 10, 'weekend': False,
        })
        self.assertEqual(r_bad.status_code, 400)

    def test_pair_workday_uses_the_reference_calendar_for_ranking_and_hourly_profile(self):
        params = {'baseline': '2022-09', 'current': '2026-09', 'days': 'workday',
                  'origin': '南港', 'destination': '南港展覽館'}
        radar = self.client.get('/api/v1/od/radar', params={**params, 'start': 7, 'end': 8})
        pair = self.client.get('/api/v1/od/pair', params=params)
        self.assertEqual(radar.status_code, 200)
        self.assertEqual(pair.status_code, 200)
        ranking, profile = radar.json(), pair.json()
        self.assertEqual(ranking['daysType'], 'workday')
        self.assertEqual(profile['daysType'], 'workday')
        self.assertEqual(ranking['days'][1], 20)
        self.assertEqual(profile['current']['forward'][7], round(ranking['results'][0]['currentDaily'], 1))
        self.assertIsNone(profile['current']['forward'][2])
        self.assertEqual(self.client.get('/api/v1/od/pair', params={**params, 'weekend': True}).status_code, 400)

    def test_remaining_endpoints_match_imported_functions(self):
        month, station, day = '2026-09', '台北車站', '2026-09-15'
        cases = [
            ('availability', {}, get_availability, ()),
            ('catalog', {}, get_catalog, ()),
            ('station-info', {'name': station, 'period': month}, get_station_info, (station, month)),
            ('network', {'period': month, 'days': 'weekday', 'start': 7, 'end': 10},
             get_network, (month, None, 'weekday', 7, 10, False)),
            ('trend', {'name': station, 'days': 'weekday'}, get_trend, (station, 'weekday')),
            ('calendar', {'month': month, 'name': station}, get_calendar, (month, station)),
            ('relation-hours', {'origin': station, 'destination': '市政府', 'date': day},
             get_relation_hours, (station, '市政府', day)),
        ]
        for endpoint, params, expected, args in cases:
            with self.subTest(endpoint=endpoint):
                response = self.client.get(f'/api/v1/od/{endpoint}', params=params)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), expected(*args))

    def test_destination_coverage_is_explicit_for_station_and_network(self):
        params = {'period': '2026-09', 'compare': '2022-09', 'days': 'weekday', 'start': 7, 'end': 10}
        station = self.client.get('/api/v1/od/station', params={**params, 'name': '幸福'})
        self.assertEqual(station.status_code, 200)
        self.assertGreater(station.json()['entries'], 0)
        self.assertIs(station.json()['exitCovered'], False)
        self.assertIs(station.json()['compareExitCovered'], True)

        network = self.client.get('/api/v1/od/network', params=params)
        self.assertEqual(network.status_code, 200)
        self.assertIs(network.json()['exitCovered'], False)
        rows = {row['station']: row for row in network.json()['stations']}
        self.assertIs(rows['幸福']['exitCovered'], False)
        self.assertIs(rows['幸福']['compareExitCovered'], True)
        self.assertIs(rows['台北車站']['exitCovered'], True)

    def test_network_represents_six_metro_lines_without_airport_stations(self):
        response = self.client.get('/api/v1/od/network', params={
            'period': '2026-09', 'days': 'weekday', 'start': 7, 'end': 10,
        })
        self.assertEqual(response.status_code, 200)
        stations = {row['station'] for row in response.json()['stations']}
        self.assertTrue({'南港展覽館', '動物園', '松山', '淡水', '迴龍', '幸福'} <= stations)
        self.assertTrue({'機場第一航廈', '機場第二航廈', '環北'}.isdisjoint(stations))

    def test_group_flow_matches_station_pairs_and_discloses_missing_coverage(self):
        query = [('period', '2026-09'), ('compare', '2022-09'), ('days', 'weekday'),
                 ('start', 7), ('end', 10), ('origin', '台北車站'), ('origin', '市政府')]
        response = self.client.get('/api/v1/od/group-flow', params=query + [
            ('destination', '亞東醫院'), ('destination', '亞東醫院'), ('destination', '西門'),
        ])
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result['destinations'], ['亞東醫院', '西門'])
        with open_month('2026-09') as db:
            total = db.execute(
                'SELECT SUM(trips) FROM flows WHERE weekend=0 AND hour BETWEEN 7 AND 9 '
                'AND origin IN (%s, %s) AND destination IN (%s, %s)',
                ('台北車站', '市政府', '亞東醫院', '西門')).fetchone()[0]
        self.assertEqual(result['current']['daily'], float(round(total / result['current']['period']['days'], 3)))
        self.assertEqual(result['current']['missingDestinations'], [])

        incomplete = self.client.get('/api/v1/od/group-flow', params=query + [('destination', '幸福')])
        self.assertEqual(incomplete.status_code, 200)
        self.assertIsNone(incomplete.json()['current']['daily'])
        self.assertEqual(incomplete.json()['current']['missingDestinations'], ['幸福'])
        self.assertIsNotNone(incomplete.json()['compare']['daily'])
        self.assertEqual(self.client.get('/api/v1/od/group-flow', params=query).status_code, 400)


if __name__ == '__main__':
    unittest.main()
