import csv
import io
from datetime import datetime, timezone

from .base import HttpProvider, numeric, validate_candle


class StooqProvider(HttpProvider):
    name = "stooq"

    async def chart(self, symbol, interval):
        if interval not in {"1D", "1W", "1M"}:
            raise ValueError("Stooq is used for daily, weekly, and monthly historical data")
        url = f"https://stooq.com/q/d/l/?s={symbol.lower()}.us&i=d"
        payload = await self.request(url, headers={"Accept": "text/csv"})
        if isinstance(payload, list):
            raise ValueError("Stooq returned no historical data")
        if not isinstance(payload, str):
            raise ValueError("Stooq response was not CSV data")
        candles = []
        for row in csv.DictReader(io.StringIO(payload)):
            if row.get("Date", "").startswith("<"):
                raise ValueError("Stooq rejected the request")
            try:
                candle = {
                    "time": int(datetime.fromisoformat(row["Date"]).replace(tzinfo=timezone.utc).timestamp()),
                    "open": numeric(row["Open"], "open"),
                    "high": numeric(row["High"], "high"),
                    "low": numeric(row["Low"], "low"),
                    "close": numeric(row["Close"], "close"),
                    "volume": numeric(row.get("Volume") or 0, "volume"),
                }
                if validate_candle(candle):
                    candles.append(candle)
            except (ValueError, TypeError, KeyError):
                continue
        if not candles:
            raise ValueError("Stooq returned no valid historical candles")
        return {"symbol": symbol, "interval": interval, "candles": candles}
