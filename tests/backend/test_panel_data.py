import unittest

from backend.providers.manager import ProviderManager
from backend.providers.sources import combined, result


class PanelDataTests(unittest.TestCase):
    def test_revision_before_aggregation(self):
        base = dict(time=1700000400, high=12, low=9, open=10, close=11, volume=5)
        bars = [dict(base, time=base['time']+300), base, dict(base, volume=8),
                dict(base, high=1), dict(base, low=13), dict(base, high=float('inf')),
                dict(base, volume=-1), dict(base, close=float('nan'))]
        payload = ProviderManager._normalize_payload({'candles': bars}, 'AAPL', '10m')
        self.assertEqual([bar['volume'] for bar in payload['candles']], [13])

    def test_partial_coverage(self):
        blocked = result('Source A', status='restricted')
        data = combined([blocked, blocked, result('Source B', [{'name':'release'}])])
        self.assertEqual(data['status'], 'ok')
        self.assertTrue(data['retryable'])
        self.assertEqual(data['issues'], [{'provider':'Source A','status':'restricted'}])
        self.assertEqual(data['rows'][0]['name'], 'release')
