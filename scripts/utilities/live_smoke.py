"""Live smoke test against the REAL keyless market-data providers.

Not part of the unit suite (it needs network access). Run it to confirm that
basic market data works with no API keys:

    python scripts/utilities/live_smoke.py

Checks: daily candles for SPY/QQQ/GLD, intraday candles, the Nasdaq daily
fallback with exact timestamp alignment against Yahoo, keyless quotes,
not-found handling, and a reproducible research experiment. Exits non-zero on
any failure. Prints only public market data.
"""
import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.providers.base import ProviderError  # noqa: E402
from backend.providers.manager import ProviderManager  # noqa: E402

results = []


def check(name, ok, note=""):
    ok = bool(ok)
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  - ' + note if note else ''}")


async def market():
    manager = ProviderManager({})
    for symbol in ("SPY", "QQQ", "GLD"):
        envelope = await manager.chart(symbol, "1D")
        candles = envelope["data"]["candles"]
        check(f"{symbol} 1D candles", len(candles) > 500, f"{len(candles)} bars via {envelope['meta']['provider']}, last close {candles[-1]['close']:.2f}")
    for interval in ("1m", "5m", "10m", "1h"):
        envelope = await manager.chart("AAPL", interval)
        check(f"AAPL {interval} candles", len(envelope["data"]["candles"]) > 20, f"{len(envelope['data']['candles'])} bars, source {envelope['meta']['sourceInterval']}")
    yahoo = {c["time"]: c["close"] for c in (await manager.chart("QQQ", "1D"))["data"]["candles"]}
    nasdaq = {c["time"]: c["close"] for c in await manager.nasdaq.daily("QQQ")}
    shared = set(yahoo) & set(nasdaq)
    drift = max(abs(yahoo[t] - nasdaq[t]) / nasdaq[t] for t in shared)
    check("Nasdaq fallback aligns with Yahoo by timestamp", len(shared) > 0.95 * min(len(yahoo), len(nasdaq)) and drift < 0.001,
          f"{len(shared)} shared days, max relative close difference {drift:.2e}")
    summary, source = await manager.summary("SPY")
    check("keyless SPY quote", summary.get("current_price", 0) > 0 and summary.get("previous_close"), f"{summary['current_price']} via {source['provider']} ({source['freshness']})")
    try:
        await manager.chart("ZZZZQX", "1D")
        check("unknown ticker -> not found", False, "no error raised")
    except ProviderError as error:
        check("unknown ticker -> not found", error.status == 404, error.kind)
    await manager.app["http"].close()


async def research():
    from backend.research.contracts import ExperimentRequest
    from backend.research.data import HistoricalDataService
    from backend.research.experiment import run_experiment
    request = {"symbols": ["SPY"], "start": "2015-01-01", "end": "2024-12-31", "seed": 7,
               "analyses": ["splits", "walk_forward", "statistics", "null", "stress", "benchmark"],
               "monteCarlo": {"iterations": 200, "nullIterations": 100}, "grid": {"fastValues": [5, 9], "slowValues": [21, 50]}}
    hashes = []
    for _ in range(2):
        service = HistoricalDataService({})
        started = time.monotonic()
        record = await run_experiment(ExperimentRequest.model_validate(request), service)
        await service.close()
        hashes.append(record["resultHash"])
    check("research experiment reproducible across fresh sessions", hashes[0] == hashes[1],
          f"{record['experimentId']} evidence={record['evidence']['label']} ({time.monotonic() - started:.1f}s)")
    service = HistoricalDataService({})
    replay = await run_experiment(ExperimentRequest.model_validate(record["reproduction"]["request"]), service)
    await service.close()
    check("replayed normalized request reproduces the result hash", replay["resultHash"] == hashes[0])


asyncio.run(market())
asyncio.run(research())
print(f"\n{sum(results)}/{len(results)} live checks passed")
sys.exit(0 if all(results) else 1)
