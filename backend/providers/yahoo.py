"""Yahoo Finance chart API — keyless primary source for candles and quotes.

Endpoint: ``https://query{1,2}.finance.yahoo.com/v8/finance/chart/{symbol}``.
This API is public but **unofficial and undocumented**: Yahoo can change or
rate-limit it at any time (HTTP 429), it carries no service-level agreement,
and Yahoo's terms restrict redistribution. StocksAI uses it for personal
research and always labels its data ``delayed``.

Supported source intervals: 1m (last ~7 days), 2m/5m/15m/30m/60m/90m (last
~60 days), 1h (~730 days), 1d, 5d, 1wk, 1mo. ``includePrePost`` adds pre/post
market bars for intraday intervals. StocksAI's 10m and 4h are aggregated
server-side from 5m and 1h.
"""
from datetime import datetime, timedelta, timezone

from .base import (
    HttpProvider, ProviderError, align_daily_candles, numeric, symbol_not_found,
    trading_date_of, unsupported, us_session_key, utc_now, validate_candle, yahoo_symbol,
)

HOSTS = ("https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com")

# Requested interval -> (range, Yahoo source interval, StocksAI source interval)
INTERVALS = {
    "1m": ("5d", "1m", "1m"),
    "5m": ("1mo", "5m", "5m"),
    "10m": ("1mo", "5m", "5m"),
    "15m": ("1mo", "15m", "15m"),
    "30m": ("1mo", "30m", "30m"),
    "1h": ("6mo", "1h", "1h"),
    "4h": ("2y", "1h", "1h"),
    "1D": ("5y", "1d", "1D"),
    "1W": ("10y", "1wk", "1W"),
    "1M": ("max", "1mo", "1M"),
}
DAILY_OR_COARSER = {"1D", "1W", "1M"}
CAPABILITIES = {"level2": False, "trades": False, "aggressor": False, "historical": True, "depth": False,
                "quotes": True, "realtime": False, "extendedHours": True, "keyless": True}


class YahooProvider(HttpProvider):
    name = "yahoo"
    timeout_seconds = 12

    async def _chart_json(self, symbol, query):
        """Fetch the chart endpoint, falling back to the second host."""
        last_error = None
        for host in HOSTS:
            url = f"{host}/v8/finance/chart/{yahoo_symbol(symbol)}?{query}"
            try:
                payload = await self.request(url, max_attempts=2)
            except ProviderError as error:
                if error.kind in {"not_found", "unsupported"}:
                    # Yahoo answers 404 with a JSON error for unknown symbols.
                    raise symbol_not_found(self.name, symbol)
                last_error = error
                continue
            chart = payload.get("chart") or {}
            if chart.get("error"):
                description = (chart["error"] or {}).get("description") or "unknown symbol"
                if "not found" in description.lower() or "delisted" in description.lower() or "no data" in description.lower():
                    raise symbol_not_found(self.name, symbol, description)
                raise ProviderError(f"yahoo rejected {symbol}: {description}", provider=self.name, kind="invalid", retryable=False)
            result = (chart.get("result") or [None])[0]
            if not result:
                raise symbol_not_found(self.name, symbol)
            returned = ((result.get("meta") or {}).get("symbol") or "").upper()
            if returned == "USDJPY=X":
                returned = "JPY=X"
            if returned and returned != yahoo_symbol(symbol).upper():
                # Never silently substitute another instrument's data.
                raise ProviderError(f"yahoo returned {returned} for {symbol}", provider=self.name, kind="invalid", retryable=False)
            return result
        raise last_error or ProviderError("yahoo request failed", provider=self.name)

    async def chart(self, symbol, interval):
        if interval not in INTERVALS:
            raise unsupported(self.name, f"interval {interval}")
        data_range, source_interval, normalized_source = INTERVALS[interval]
        query = (
            f"region=US&lang=en-US&includePrePost={'true' if interval not in DAILY_OR_COARSER else 'false'}"
            f"&interval={source_interval}&range={data_range}&events=div%2Csplit"
        )
        result = await self._chart_json(symbol, query)
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        candles = []
        for index, timestamp in enumerate(result.get("timestamp") or []):
            volumes = quote.get("volume") or []
            candle = {"time": int(timestamp), "volume": (volumes[index] if index < len(volumes) else None) or 0}
            valid = True
            for key in ("open", "high", "low", "close"):
                series = quote.get(key) or []
                try:
                    candle[key] = numeric(series[index] if index < len(series) else None, key)
                except (ValueError, TypeError):
                    valid = False
            if valid and validate_candle(candle):
                candles.append(candle)
        if interval in DAILY_OR_COARSER:
            candles = align_daily_candles(candles)
        if not candles:
            raise symbol_not_found(self.name, symbol, f"no valid {interval} candles in the provider window")
        meta = result.get("meta", {})
        return {
            "symbol": symbol,
            "interval": interval,
            "sourceInterval": normalized_source,
            "candles": candles,
            "summary": self._summary(symbol, meta, candles, daily=interval == "1D"),
            "delayed": True,
        }

    async def archive(self, symbol):
        """Ten-year price baselines and corporate actions, separate from chart windows."""
        now = datetime.now(timezone.utc)
        start = now - timedelta(days=3670)
        data = await self._chart_json(symbol,
            f"interval=1d&period1={int(start.timestamp())}&period2={int(now.timestamp())}&events=div%2Csplit")
        meta = data["meta"]
        closes = data["indicators"]["quote"][0]["close"]
        prices = [{"time": stamp, "close": float(close)}
                  for stamp, close in zip(data.get("timestamp", []), closes)
                  if close is not None and float(close) > 0]
        if not prices:
            raise symbol_not_found(self.name, symbol, "No daily history")
        actions = []
        events = data.get("events") or {}
        for kind in ("dividends", "splits"):
            for event in (events.get(kind) or {}).values():
                if not event.get("date"):
                    continue
                day = trading_date_of(event["date"]).isoformat()
                info = {"date": day, "asOf": day, "ticker": symbol, "type": kind,
                        "url": f"https://finance.yahoo.com/quote/{yahoo_symbol(symbol)}/history/"}
                if kind == "dividends" and event.get("amount") is not None:
                    actions.append({**info, "exDate": day, "amount": event["amount"],
                                    "currency": event.get("currency") or meta.get("currency")})
                if kind == "splits" and event.get("numerator") and event.get("denominator"):
                    actions.append({**info, "numerator": event["numerator"], "denominator": event["denominator"]})
        return {"prices": prices, "actions": sorted(actions, key=lambda r: r["date"], reverse=True),
                "asOf": trading_date_of(prices[-1]["time"]).isoformat(), "currency": meta.get("currency")}

    async def quote(self, symbol):
        """Latest quote from the chart metadata (one small request)."""
        result = await self._chart_json(symbol, "region=US&lang=en-US&interval=1d&range=5d")
        meta = result.get("meta", {})
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        candles = []
        for index, timestamp in enumerate(result.get("timestamp") or []):
            try:
                candle = {"time": int(timestamp), **{key: numeric((quote.get(key) or [None] * (index + 1))[index], key) for key in ("open", "high", "low", "close")}, "volume": ((quote.get("volume") or [0] * (index + 1))[index] or 0)}
            except (ValueError, TypeError, IndexError):
                continue
            if validate_candle(candle):
                candles.append(candle)
        if meta.get("regularMarketPrice") is None and not candles:
            raise symbol_not_found(self.name, symbol, "no quote")
        return self._summary(symbol, meta, candles, daily=True)

    @staticmethod
    def _previous_close(meta, daily_candles, price):
        """Prior regular-session close.

        ``chartPreviousClose`` is the close *before the requested range* (five
        sessions ago for range=5d), so it is never used as the prior close.
        Order: explicit ``previousClose`` -> the daily bar before the bar of
        ``regularMarketTime`` -> back-solved from ``regularMarketChangePercent``.
        """
        if meta.get("previousClose"):
            return meta["previousClose"]
        market_time = meta.get("regularMarketTime")
        if daily_candles and market_time:
            market_date = trading_date_of(market_time)
            earlier = [candle for candle in daily_candles if trading_date_of(candle["time"]) < market_date]
            if earlier:
                return earlier[-1]["close"]
        percent = meta.get("regularMarketChangePercent")
        if price and isinstance(percent, (int, float)) and percent > -100:
            return round(price / (1 + percent / 100), 4)
        return None

    def _summary(self, symbol, meta, candles, daily=False):
        last = candles[-1] if candles else None
        price = meta.get("regularMarketPrice") or (last["close"] if last else None)
        previous = self._previous_close(meta, candles if daily else [], price)
        market_time = meta.get("regularMarketTime")
        return {
            "symbol": symbol,
            "display_name": meta.get("longName") or meta.get("shortName") or symbol,
            "current_price": price,
            "regular_market_price": price,
            "previous_close": previous,
            "regular_market_previous_close": previous,
            "regular_market_open": meta.get("regularMarketOpen") or (last["open"] if last else None),
            "regular_market_day_high": meta.get("regularMarketDayHigh") or (last["high"] if last else None),
            "regular_market_day_low": meta.get("regularMarketDayLow") or (last["low"] if last else None),
            "regular_market_volume": meta.get("regularMarketVolume") or (last["volume"] if last else None),
            "full_exchange_name": meta.get("fullExchangeName") or meta.get("exchangeName") or "US",
            "currency": meta.get("currency") or "USD",
            "instrument_type": meta.get("instrumentType"),
            "fifty_two_week_high": meta.get("fiftyTwoWeekHigh"),
            "fifty_two_week_low": meta.get("fiftyTwoWeekLow"),
            "expiration": meta.get("expireDate") or meta.get("expirationDate"),
            "settlement": meta.get("settlementPrice"),
            "exchange_timezone": meta.get("exchangeTimezoneName"),
            "market_state": meta.get("marketState") or us_session_key(),
            "regular_market_time": datetime.fromtimestamp(market_time, tz=timezone.utc).isoformat() if market_time else utc_now(),
        }
