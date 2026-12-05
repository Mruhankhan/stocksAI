"""Temporary generator: captures a real Yahoo daily slice for offline tests."""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from research.data import HistoricalDataService, content_hash


async def main():
    service = HistoricalDataService({})
    series = await service.fetch_daily("AAPL", start="2018-01-01", end="2020-12-31")
    payload = {
        "description": (
            "Real Yahoo Finance daily candles for AAPL (2018-2020), captured for offline tests. "
            "Prices are provider adjusted (dividend and split adjusted)."
        ),
        "symbol": series.symbol,
        "interval": series.interval,
        "provenance": series.provenance,
        "candles": series.candles,
    }
    path = Path(__file__).parent / "fixtures" / "aapl_daily_2018_2020.json"
    path.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
    print("wrote", path, len(series.candles), "candles")
    print("content hash", content_hash(series.candles))
    print("first", series.candles[0], "last", series.candles[-1])


asyncio.run(main())
