from datetime import datetime, time as dtime, timezone
from zoneinfo import ZoneInfo

from .base import HttpProvider, numeric, utc_now, validate_candle


INTERVALS = {
    "1m": ("1d", "1m"),
    "5m": ("5d", "5m"),
    "10m": ("5d", "5m"),
    "15m": ("1mo", "15m"),
    "30m": ("1mo", "30m"),
    "1h": ("3mo", "1h"),
    "4h": ("6mo", "1h"),
    "1D": ("2y", "1d"),
    "1W": ("5y", "1wk"),
    "1M": ("10y", "1mo"),
}
CAPABILITIES = {"level2": False, "trades": False, "aggressor": False, "historical": True, "depth": False}


class YahooProvider(HttpProvider):
    name = "yahoo"

    async def chart(self, symbol, interval):
        data_range, source_interval = INTERVALS.get(interval, INTERVALS["1D"])
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
            f"?region=US&lang=en-US&includePrePost=true&interval={source_interval}&range={data_range}"
            "&corsDomain=finance.yahoo.com"
        )
        payload = await self.request(url)
        if payload.get("chart", {}).get("error"):
            raise ValueError(payload["chart"]["error"].get("description", "Yahoo Finance rejected the symbol"))
        result = (payload.get("chart", {}).get("result") or [None])[0]
        if not result:
            raise ValueError("No chart data found for this symbol")
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        candles = []
        for index, timestamp in enumerate(result.get("timestamp", [])):
            candle = {"time": timestamp, "volume": (quote.get("volume") or [None])[index] or 0}
            valid = True
            for key in ("open", "high", "low", "close"):
                try:
                    candle[key] = numeric((quote.get(key) or [None])[index], key)
                except (ValueError, TypeError, IndexError):
                    valid = False
            if valid and validate_candle(candle):
                candles.append(candle)
        if not candles:
            raise ValueError("Provider returned no valid OHLCV candles")
        meta = result.get("meta", {})
        summary = {
            "symbol": symbol,
            "display_name": meta.get("longName") or meta.get("shortName") or symbol,
            "current_price": meta.get("regularMarketPrice") or candles[-1]["close"],
            "regular_market_price": meta.get("regularMarketPrice") or candles[-1]["close"],
            "previous_close": meta.get("previousClose") or meta.get("chartPreviousClose") or candles[-2]["close"] if len(candles) > 1 else candles[-1]["open"],
            "regular_market_previous_close": meta.get("previousClose") or meta.get("chartPreviousClose") or candles[-2]["close"] if len(candles) > 1 else candles[-1]["open"],
            "regular_market_open": meta.get("regularMarketOpen") or candles[-1]["open"],
            "regular_market_day_high": meta.get("regularMarketDayHigh") or max(candle["high"] for candle in candles),
            "regular_market_day_low": meta.get("regularMarketDayLow") or min(candle["low"] for candle in candles),
            "regular_market_volume": meta.get("regularMarketVolume") or sum(candle["volume"] for candle in candles),
            "full_exchange_name": meta.get("fullExchangeName") or meta.get("exchangeName") or "US",
            "currency": meta.get("currency") or "USD",
            "market_state": meta.get("marketState") or us_session_key(),
            "regular_market_time": datetime.fromtimestamp(meta.get("regularMarketTime"), tz=timezone.utc).isoformat() if meta.get("regularMarketTime") else utc_now(),
        }
        return {"symbol": symbol, "interval": interval, "candles": candles, "summary": summary}


def us_session_key():
    now = datetime.now(ZoneInfo("America/New_York"))
    if now.weekday() >= 5:
        return "CLOSED"
    current = dtime(now.hour, now.minute)
    if dtime(4, 0) <= current < dtime(9, 30):
        return "PRE"
    if dtime(9, 30) <= current < dtime(16, 0):
        return "REGULAR"
    if dtime(16, 0) <= current < dtime(20, 0):
        return "POST"
    return "CLOSED"
