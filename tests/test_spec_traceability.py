"""主規格每個情境都應有一列可找到實作、證據與結論的驗收紀錄。"""
from collections import Counter
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]


class SpecTraceability(unittest.TestCase):
    def test_all_main_scenarios_have_one_traceable_record(self):
        expected = Counter()
        for path in (ROOT / 'openspec/specs').glob('*/spec.md'):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                if line.startswith('#### Scenario: '):
                    title = line.removeprefix('#### Scenario: ')
                    expected[f'[{title}](../{path.relative_to(ROOT).as_posix()}#L{number})'] += 1
        self.assertTrue(expected)
        document = ROOT / 'docs/ACCEPTANCE.md'
        recorded = Counter()
        for line in document.read_text(encoding='utf-8').splitlines():
            if not line.startswith('| [') or '](../openspec/specs/' not in line:
                continue
            _, scenario, source, proof, result, _ = (part.strip() for part in line.split('|'))
            recorded[scenario] += 1
            self.assertTrue(result, scenario)
            for column in (source, proof):
                paths = re.findall(r'\[([^\]]+)\]\(([^)]+)\)', column)
                self.assertTrue(paths, scenario)
                for label, link in paths:
                    if not link.startswith('https://'):
                        name, _, number = link.partition('#L')
                        path = document.parent / name.split('#')[0]
                        self.assertTrue(path.is_file(), link)
                        if number:
                            lines = path.read_text(encoding='utf-8').splitlines()
                            self.assertTrue(1 <= int(number) <= len(lines), link)
                            symbol = label.strip('`')
                            if re.fullmatch(r'[A-Za-z_]\w*|PASS \d+', symbol):
                                self.assertIn(symbol, lines[int(number) - 1], link)
        self.assertEqual(expected, recorded, f'未記錄 {expected - recorded}，多餘 {recorded - expected}')
