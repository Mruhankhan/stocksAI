"""Nasdaq.com public quote API — keyless daily-history and quote fallback.

Endpoints (used by nasdaq.com's own quote pages; public but unofficial and
undocumented, so they can change without notice):

* ``/api/quote/{symbol}/historical?assetclass=stocks|etf&fromdate=&todate=&limit=``
  daily OHLCV, roughly ten years deep, newest first, values formatted as
  strings (``"$581.95"``, ``"3,977,537"``).
* ``/api/quote/{symbol}/info?assetclass=stocks|etf`` last sale, net change,
  market status.

Limitations that StocksAI respects instead of papering over:

* The intraday ``/chart`` endpoint returns one price per minute with no
  open/high/low or volume, so it cannot produce honest OHLC candles. Nasdaq
  is therefore **daily/weekly/monthly only** here.
* Prices are not dividend-adjusted (labelled as such in research provenance).
* The asset class must be right: ETFs need ``assetclass=etf``. The provider
  tries ``stocks`` then ``etf`` and remembers which one worked.
* Class shares are requested in dotted form (``BRK.B``); indices/futures are not covered.
"""
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote as url_quote

from .base import (
    HttpProvider, ProviderError, aggregate_calendar, align_daily_candles,
    is_plain_equity_symbol, session_open_timestamp, symbol_not_found,
    unsupported, us_session_key, utc_now, validate_candle,
)

API_BASE = "https://api.nasdaq.com/api/quote"
HEADERS = {"Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}
ASSET_CLASSES = ("stocks", "etf")
# The historical endpoint errors ("Something went wrong") for windows much
# longer than five years, so every interval is served from <= 5 years of days.
MAX_LOOKBACK_DAYS = 365 * 5 + 7
LOOKBACK_DAYS = {"1D": MAX_LOOKBACK_DAYS, "1W": MAX_LOOKBACK_DAYS, "1M": MAX_LOOKBACK_DAYS}
CAPABILITIES = {"historical": True, "quotes": True, "websocket": False, "realtime": False,
                "intraday": False, "extendedHours": False, "keyless": True}


def _number(value):
    if value is None:
        return None
    text = str(value).replace("$", "").replace(",", "").strip()
    if not text or text.upper() in {"N/A", "NA", "--"}:
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    return number if number == number else None


def nasdaq_symbol(symbol):
    # The API resolves class shares from the dotted form (BRK.B -> "BRK/B").
    return url_quote(symbol, safe=".")


class NasdaqProvider(HttpProvider):
    name = "nasdaq"
    timeout_seconds = 12

    def __init__(self, app):
        super().__init__(app)
        self.asset_class = {}  # symbol -> "stocks" | "etf"

    async def _get(self, symbol, path, params):
        if not is_plain_equity_symbol(symbol):
            raise symbol_not_found(self.name, symbol, "only exchange-listed stocks and ETFs are covered")
        known = self.asset_class.get(symbol)
        classes = (known,) if known else ASSET_CLASSES
        for asset_class in classes:
            url = f"{API_BASE}/{nasdaq_symbol(symbol)}/{path}?assetclass={asset_class}&{params}"
            payload = await self.request(url, headers=HEADERS, max_attempts=2)
            status = payload.get("status") or {}
            if payload.get("data") and status.get("rCode") in (200, None):
                self.asset_class[symbol] = asset_class
                return payload["data"]
            messages = " ".join((item or {}).get("errorMessage", "") for item in (status.get("bCodeMessage") or []))
            if "not exist" not in messages.lower() and status.get("rCode") not in (400, 404):
                raise ProviderError(f"nasdaq returned no data for {symbol}: {messages or status}", provider=self.name, kind="invalid", retryable=False)
        raise symbol_not_found(self.name, symbol)

    async def daily(self, symbol, start=None, end=None):
        """Real daily candles (oldest first, session-open aligned)."""
        end_date = (end or datetime.now(timezone.utc)).date()
        start_date = max(start.date() if start else date.min, end_date - timedelta(days=MAX_LOOKBACK_DAYS))
        params = f"fromdate={start_date.isoformat()}&todate={end_date.isoformat()}&limit=9999"
        data = await self._get(symbol, "historical", params)
        rows = ((data.get("tradesTable") or {}).get("rows")) or []
        candles = []
        for row in rows:
            try:
                trading_date = datetime.strptime(row["date"], "%m/%d/%Y").date()
            except (KeyError, TypeError, ValueError):
                continue
            candle = {
                "time": session_open_timestamp(trading_date),
                "open": _number(row.get("open")),
                "high": _number(row.get("high")),
                "low": _number(row.get("low")),
                "close": _number(row.get("close")),
                "volume": _number(row.get("volume")) or 0.0,
            }
            if validate_candle(candle):
                candles.append(candle)
        candles = align_daily_candles(candles)
        if not candles:
            raise symbol_not_found(self.name, symbol, "no valid daily rows")
        return candles

    async def chart(self, symbol, interval):
        if interval not in LOOKBACK_DAYS:
            raise unsupported(self.name, f"{interval} candles (daily, weekly and monthly only)")
        end = datetime.now(timezone.utc)
        candles = await self.daily(symbol, start=end - timedelta(days=LOOKBACK_DAYS[interval]), end=end)
        if interval != "1D":
            candles = aggregate_calendar(candles, interval)
        last = candles[-1]
        previous = candles[-2]["close"] if len(candles) > 1 else last["open"]
        return {
            "symbol": symbol,
            "interval": interval,
            "sourceInterval": "1D",
            "candles": candles,
            "delayed": True,
            "summary": {
                "symbol": symbol,
                "display_name": symbol,
                "current_price": last["close"],
                "regular_market_price": last["close"],
                "previous_close": previous,
                "regular_market_previous_close": previous,
                "regular_market_open": last["open"],
                "regular_market_day_high": last["high"],
                "regular_market_day_low": last["low"],
                "regular_market_volume": last["volume"],
                "full_exchange_name": "Nasdaq data (end of day)",
                "currency": "USD",
                "market_state": us_session_key(),
                "regular_market_time": datetime.fromtimestamp(last["time"], tz=timezone.utc).isoformat(),
            },
        }

    async def quote(self, symbol):
        data = await self._get(symbol, "info", "")
        primary = data.get("primaryData") or {}
        price = _number(primary.get("lastSalePrice"))
        change = _number(primary.get("netChange"))
        if price is None:
            raise symbol_not_found(self.name, symbol, "no last sale price")
        previous = price - change if change is not None else None
        status = str(data.get("marketStatus") or "").lower()
        market_state = "REGULAR" if "open" in status and "pre" not in status and "after" not in status else (
            "PRE" if "pre" in status else "POST" if "after" in status else "CLOSED")
        return {
            "symbol": symbol,
            "display_name": data.get("companyName") or symbol,
            "current_price": price,
            "regular_market_price": price,
            "previous_close": previous,
            "regular_market_previous_close": previous,
            "regular_market_volume": _number(primary.get("volume")),
            "full_exchange_name": data.get("exchange") or "US",
            "currency": "USD",
            "market_state": market_state,
            "regular_market_time": utc_now(),
            "is_real_time": bool(primary.get("isRealTime")),
        }


__all__ = ["NasdaqProvider", "CAPABILITIES", "nasdaq_symbol"]
