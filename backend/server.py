import asyncio
import json
import logging
import mimetypes
import os
from datetime import datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from aiohttp import WSMsgType
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from dotenv import load_dotenv

from .ai_gateway import analyze_chart, gateway_models, gateway_status
from .providers.ais import AisCache, AisStreamClient, ais_status
from .providers.digitraffic import RegionalAIS
from .providers.base import ProviderError, make_session, normalize_symbol, utc_now
from .providers.manager import ProviderManager
from .providers.instruments import InstrumentData
from .research.api import router as research_router


ROOT = Path(__file__).resolve().parent.parent  # repository root (dist/, HTML pages, .env)
load_dotenv(ROOT / ".env")
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
SYMBOL_CACHE = None
SYMBOL_CACHE_TIME = 0.0
SYMBOL_CACHE_TTL = 12 * 3600
logger = logging.getLogger("stocksai.server")


def clean_symbol(value):
    """Canonical ticker (BRK-B -> BRK.B, strips anything unsafe)."""
    return normalize_symbol(value if value not in (None, "") else "AAPL")


def yahoo_interval(interval):
    if interval == "1m":
        return {"range": "1d", "interval": "1m"}
    if interval in {"5m", "10m", "15m", "30m"}:
        return {"range": "5d", "interval": "1m"}
    if interval in {"1h", "4h"}:
        return {"range": "1mo", "interval": "5m"}
    if interval == "1D":
        return {"range": "6mo", "interval": "1d"}
    return {"range": "1d", "interval": "1m"}


async def get_http(app):
    if "http" not in app or app["http"].closed:
        app["http"] = make_session(30)
    return app["http"]


async def fetch_text(app, url, **kwargs):
    http = await get_http(app)
    async with http.get(url, headers={"User-Agent": USER_AGENT}, **kwargs) as response:
        response.raise_for_status()
        return await response.text()


async def fetch_json(app, url, **kwargs):
    http = await get_http(app)
    async with http.get(url, headers={"User-Agent": USER_AGENT}, **kwargs) as response:
        response.raise_for_status()
        return await response.json()


async def yahoo_chart(app, symbol, interval):
    config = yahoo_interval(interval)
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
        f"?region=US&lang=en-US&includePrePost=true"
        f"&interval={config['interval']}&range={config['range']}"
        "&corsDomain=finance.yahoo.com"
    )
    return await fetch_json(app, url)


def iso_from_unix(value):
    if value is None:
        return None
    try:
        return datetime.fromtimestamp(float(value), tz=timezone.utc).isoformat()
    except (TypeError, ValueError, OSError):
        return None


def us_session_key():
    now = datetime.now(ZoneInfo("America/New_York"))
    if now.weekday() >= 5:
        return "CLOSED"
    current = time(now.hour, now.minute)
    if time(4, 0) <= current < time(9, 30):
        return "PRE"
    if time(9, 30) <= current < time(16, 0):
        return "REGULAR"
    if time(16, 0) <= current < time(20, 0):
        return "POST"
    return "CLOSED"


def compact_numbers(values):
    return [value for value in values or [] if value is not None]


def chart_to_summary(symbol, chart):
    result = chart["chart"]["result"][0]
    meta = result.get("meta", {})
    quote = result.get("indicators", {}).get("quote", [{}])[0]
    opens = compact_numbers(quote.get("open"))
    highs = compact_numbers(quote.get("high"))
    lows = compact_numbers(quote.get("low"))
    closes = compact_numbers(quote.get("close"))
    volumes = compact_numbers(quote.get("volume"))

    last_close = float(closes[-1] if closes else meta.get("regularMarketPrice", 0) or 0)
    regular_market = float(meta.get("regularMarketPrice") or last_close)
    pre_market = meta.get("preMarketPrice")
    post_market = meta.get("postMarketPrice")
    market_state = meta.get("marketState") or "UNKNOWN"
    session_key = us_session_key()

    if pre_market is None and session_key == "PRE" and abs(last_close - regular_market) > 0.0001:
        pre_market = last_close
    if post_market is None and session_key in {"POST", "CLOSED"} and abs(last_close - regular_market) > 0.0001:
        post_market = last_close
    if market_state == "UNKNOWN":
        market_state = session_key

    previous = float(meta.get("previousClose") or meta.get("chartPreviousClose") or last_close)
    open_price = float(opens[0] if opens else last_close)
    high = float(max(highs) if highs else last_close)
    low = float(min(lows) if lows else last_close)
    volume = float(meta.get("regularMarketVolume") or (sum(volumes) if volumes else 0))

    return {
        "result": {
            "symbol": symbol,
            "display_name": meta.get("longName") or meta.get("shortName") or symbol,
            "current_price": regular_market,
            "regular_market_price": regular_market,
            "pre_market_price": pre_market,
            "post_market_price": post_market,
            "regular_market_time": iso_from_unix(meta.get("regularMarketTime")),
            "pre_market_time": iso_from_unix(meta.get("preMarketTime")),
            "post_market_time": iso_from_unix(meta.get("postMarketTime")),
            "previous_close": previous,
            "regular_market_previous_close": previous,
            "open": open_price,
            "regular_market_open": open_price,
            "day_high": high,
            "regular_market_day_high": high,
            "day_low": low,
            "regular_market_day_low": low,
            "volume": volume,
            "regular_market_volume": volume,
            "market_state": market_state,
            "full_exchange_name": meta.get("fullExchangeName") or meta.get("exchangeName") or "US",
        }
    }


def merge_finimpulse_summary(base, fin):
    result = base["result"]
    fin_result = fin.get("result", fin)
    for field in ("long_name", "short_name", "currency", "financial_currency", "quote_type", "sector", "industry"):
        if fin_result.get(field):
            result[field] = fin_result[field]
    for field in ("display_name", "full_exchange_name", "exchange"):
        if not result.get(field) and fin_result.get(field):
            result[field] = fin_result[field]
    return base


async def finimpulse_summary(app, symbol):
    # FINIMPULSE_API_KEY is the name the old PowerShell launcher read from .env.
    token = os.getenv("FINIMPULSE_TOKEN") or os.getenv("FINIMPULSE_API_KEY", "")
    if not token:
        return None
    payload = json.dumps({"symbol": symbol})
    http = await get_http(app)
    async with http.post(
        "https://api.finimpulse.com/v1/summary",
        data=payload,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
        },
    ) as response:
        response.raise_for_status()
        return await response.json()


def parse_nasdaq_listed(text):
    items = []
    for line in text.splitlines():
        clean = line.strip()
        if not clean or clean.startswith("File Creation") or clean.startswith("Symbol|"):
            continue
        parts = clean.split("|")
        if len(parts) < 2:
            continue
        symbol, name = parts[0].strip(), parts[1].strip()
        if symbol and name and "$" not in symbol and "Test Issue" not in name:
            items.append({"symbol": symbol, "displaySymbol": symbol, "description": name, "exchange": "NASDAQ"})
    return items


def parse_other_listed(text):
    items = []
    for line in text.splitlines():
        clean = line.strip()
        if not clean or clean.startswith("File Creation") or clean.startswith("ACT Symbol|"):
            continue
        parts = clean.split("|")
        if len(parts) >= 4 and parts[2].strip() == "N":
            symbol = parts[0].strip()
            items.append({"symbol": symbol, "displaySymbol": symbol, "description": parts[1].strip(), "exchange": "NYSE"})
    return items


async def exchange_symbols(app):
    global SYMBOL_CACHE, SYMBOL_CACHE_TIME
    if SYMBOL_CACHE is not None and _monotonic() - SYMBOL_CACHE_TIME < SYMBOL_CACHE_TTL:
        return SYMBOL_CACHE

    nasdaq_url = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"
    other_url = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
    nasdaq_text, other_text = await asyncio.gather(fetch_text(app, nasdaq_url), fetch_text(app, other_url))

    unique = {}
    for item in parse_nasdaq_listed(nasdaq_text) + parse_other_listed(other_text):
        unique[item["symbol"]] = item
    SYMBOL_CACHE = sorted(unique.values(), key=lambda item: item["symbol"])
    SYMBOL_CACHE_TIME = _monotonic()
    return SYMBOL_CACHE


def _monotonic():
    import time as _time
    return _time.monotonic()


def get_manager(request):
    return request.app.setdefault("market", ProviderManager(request.app))


# --------------------------------------------------------------------- routes
async def handle_chart(request):
    symbol = clean_symbol(request.query.get("symbol"))
    interval = request.query.get("interval", "1m")
    try:
        manager = get_manager(request)
        envelope = await manager.chart(symbol, interval)
        payload = envelope["data"]
        meta = envelope["meta"]
        if request.query.get("format") == "normalized":
            return JSONResponse(envelope)
        result = {
            "meta": {
                "currency": payload.get("summary", {}).get("currency", "USD"),
                "symbol": payload.get("symbol", symbol),
                "dataGranularity": interval,
                "fullExchangeName": payload.get("summary", {}).get("full_exchange_name"),
                "regularMarketPrice": payload.get("summary", {}).get("current_price"),
                "regularMarketTime": payload.get("summary", {}).get("regular_market_time"),
                "marketState": payload.get("summary", {}).get("market_state"),
                "longName": payload.get("summary", {}).get("display_name"),
                "exchangeName": payload.get("summary", {}).get("full_exchange_name"),
                "previousClose": payload.get("summary", {}).get("previous_close"),
            },
            "timestamp": [candle["time"] for candle in payload["candles"]],
            "indicators": {
                "quote": [{
                    key: [candle[key] for candle in payload["candles"]]
                    for key in ("open", "high", "low", "close", "volume")
                }]
            },
        }
        return JSONResponse({"chart": {"result": [result], "error": None}, "providerMeta": meta})
    except ProviderError as error:
        if error.kind == "not_found":
            detail = f"{symbol} was not found by any market-data provider. {error}"
        elif error.kind == "unsupported":
            detail = str(error)
        else:
            detail = f"Market data for {symbol} is unavailable ({error.kind}): {error}"
        raise HTTPException(status_code=error.status, detail=detail)
    except ValueError as error:
        raise HTTPException(status_code=502, detail=f"Provider returned invalid data for {symbol}: {error}")


async def handle_summary(request):
    symbol = clean_symbol(request.query.get("symbol"))
    try:
        manager = get_manager(request)
        summary, source = await manager.summary(symbol)
        return JSONResponse({"result": summary, "providerMeta": source})
    except ProviderError as error:
        raise HTTPException(status_code=error.status, detail=f"Summary for {symbol} is unavailable ({error.kind}): {error}")
    except ValueError as error:
        raise HTTPException(status_code=502, detail=f"Provider returned invalid summary for {symbol}: {error}")


async def handle_symbols(request):
    query = (request.query.get("q") or "").strip().upper()[:40]
    try:
        symbols = await exchange_symbols(request.app)
        if query:
            starts = [
                item for item in symbols
                if item["symbol"].upper().startswith(query) or item["description"].upper().startswith(query)
            ]
            contains = [
                item for item in symbols
                if item not in starts
                and (query in item["symbol"].upper() or query in item["description"].upper())
            ]
            symbols = starts + contains
        return JSONResponse(symbols[:80])
    except Exception as error:
        logger.warning("symbol directory unavailable: %s", type(error).__name__)
        raise HTTPException(status_code=502, detail="Could not load the NYSE/Nasdaq symbol directory (nasdaqtrader.com). You can still type a ticker directly.")


async def handle_health(request):
    manager = get_manager(request)
    return JSONResponse({"backend": "ok", **manager.status()})


async def handle_providers(request):
    """Full capability + status report used by the terminal provider panel."""
    manager = get_manager(request)
    payload = manager.status()
    payload["ais"] = ais_status()
    payload["orderFlow"] = {
        "level2": False,
        "depth": False,
        "trades": any(provider.get("capabilities", {}).get("websocket") for provider in payload["providers"].values()),
        "aggressor": False,
        "note": (
            "No connected provider offers Level 2 order-book depth or aggressor-tagged "
            "trades. Order-flow panels show clearly-labeled OHLCV estimates only; "
            "Finnhub trade ticks (when FINNHUB_API_KEY is set) power the live tape "
            "but still do not identify the aggressor side."
        ),
    }
    return JSONResponse(payload)


def parse_bbox(value):
    if not value:
        return None
    try:
        west, south, east, north = (float(part) for part in value.split(","))
    except ValueError:
        raise HTTPException(status_code=400, detail="bbox must be west,south,east,north in degrees.")
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise HTTPException(status_code=400, detail="bbox is out of range.")
    return {"west": west, "south": south, "east": east, "north": north}


async def handle_ais_status(store=None):
    payload = ais_status()
    cache = store.get("ais_cache") if isinstance(store, dict) else None
    if cache:
        payload["cache"] = {
            "vessels": len(cache.vessels),
            "messagesReceived": cache.messages_received,
            "connection": cache.connection,
        }
    return JSONResponse(payload)


async def handle_ais_positions(request):
    status = ais_status()
    if not status["configured"]:
        # Honest refusal: never fabricate vessel positions to fill the map.
        return JSONResponse(status, status_code=501)
    store = request.app
    cache = store.setdefault("ais_cache", AisCache())
    client = store.setdefault("ais_client", None)
    if client is None:
        client = AisStreamClient(cache)
        store["ais_client"] = client
    client.ensure_started()
    mmsi = (request.query.get("mmsi") or "").strip() or None
    bbox = parse_bbox(request.query.get("bbox"))
    positions = cache.snapshot(mmsi=mmsi, bbox=bbox)
    return JSONResponse({
        "mode": "live",
        "provider": "aisstream.io",
        "positions": positions,
        "vesselCount": len(positions),
        "messagesReceived": cache.messages_received,
        "connection": cache.connection,
        "serverTime": utc_now(),
        "historyNote": "Tracks are session-cache only (server memory) and reset on restart; no historical AIS database is connected.",
    })


async def handle_static(request):
    path = request.match_info.get("path") or "index.html"
    static_root = ROOT / "dist" if (ROOT / "dist" / "index.html").is_file() else ROOT
    if static_root == ROOT and path == "index.html":
        return FileResponse(ROOT / "index.html", media_type="text/html")
    file_path = (static_root / path).resolve()
    if ROOT not in file_path.parents and file_path != ROOT:
        raise HTTPException(status_code=403, detail="Forbidden")
    if static_root == ROOT and path.endswith((".jsx", ".tsx", ".ts")):
        raise HTTPException(status_code=404, detail="Run the Vite development server for source modules.")
    if file_path.is_dir():
        file_path = file_path / "index.html"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Not found")

    content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
    return FileResponse(file_path, media_type=content_type)


async def startup_app(app):
    await get_http(app)


async def cleanup_app(app):
    if "http" in app and not app["http"].closed:
        await app["http"].close()


# ------------------------------------------------------------- live quote hub
class QuoteHub:
    """Streams normalized live quotes to browser WebSocket clients.

    Upstream priority:
      1. Finnhub WebSocket trades (wss://ws.finnhub.io) when FINNHUB_API_KEY is set.
      2. Twelve Data WebSocket quotes (wss://ws.twelvedata.com) when TWELVEDATA_API_KEY is set.
      3. Server-side polling of the provider manager every 5s (Yahoo/whatever the
         engine selects) — real data, marked delayed.

    The hub heartbeats clients every 15s and reconnects the upstream connection
    with exponential backoff (1s -> 30s max) when it drops or goes silent.
    """

    HEARTBEAT_SECONDS = 15
    UPSTREAM_SILENCE_TIMEOUT = 60
    POLL_SECONDS = 5

    def __init__(self, manager):
        self.manager = manager
        self.clients = {}          # websocket -> {"symbols": set, "queue": asyncio.Queue}
        self.upstream_task = None
        self.upstream_wanted = set()
        self._lock = asyncio.Lock()

    async def add_client(self, websocket):
        self.clients[websocket] = {"symbols": set(), "queue": asyncio.Queue()}
        await self._sync_upstream()

    async def remove_client(self, websocket):
        self.clients.pop(websocket, None)
        await self._sync_upstream()

    async def set_symbols(self, websocket, symbols):
        state = self.clients.get(websocket)
        if state is None:
            return
        state["symbols"] = {clean_symbol(item) for item in symbols if clean_symbol(item)}
        await self._sync_upstream()

    async def _sync_upstream(self):
        async with self._lock:
            wanted = set()
            for state in self.clients.values():
                wanted |= state["symbols"]
            if wanted != self.upstream_wanted:
                self.upstream_wanted = wanted
                if self.upstream_task is None or self.upstream_task.done():
                    if wanted:
                        self.upstream_task = asyncio.create_task(self._upstream_loop())

    def _upstream_mode(self):
        if os.getenv("FINNHUB_API_KEY"):
            return "finnhub"
        if os.getenv("TWELVEDATA_API_KEY"):
            return "twelvedata"
        return "poll"

    async def broadcast(self, message):
        for state in list(self.clients.values()):
            await state["queue"].put(message)

    async def _upstream_loop(self):
        backoff = 1.0
        while self.clients and self.upstream_wanted:
            mode = self._upstream_mode()
            if mode == "poll":
                await self._poll_loop()
                break
            try:
                if mode == "finnhub":
                    await self._finnhub_stream()
                else:
                    await self._twelvedata_stream()
                backoff = 1.0
            except Exception as error:
                logger.warning("live upstream %s dropped: %s; reconnecting in %.1fs", mode, error, backoff)
                await self.broadcast({"type": "status", "feed": "reconnecting", "provider": mode})
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 30.0)

    async def _finnhub_stream(self):
        token = os.getenv("FINNHUB_API_KEY", "")
        http = await get_http(self.manager.app)
        async with http.ws_connect(f"wss://ws.finnhub.io?token={token}", heartbeat=20) as ws:
            for symbol in self.upstream_wanted:
                await ws.send_json({"type": "subscribe", "symbol": symbol})
            await self.broadcast({"type": "status", "feed": "live", "provider": "finnhub", "realtime": True})
            while True:
                message = await asyncio.wait_for(ws.receive(), timeout=self.UPSTREAM_SILENCE_TIMEOUT)
                if message.type == WSMsgType.TEXT:
                    payload = json.loads(message.data)
                elif message.type == WSMsgType.CLOSE:
                    raise ConnectionError("finnhub websocket closed")
                else:
                    continue
                if payload.get("type") != "trade":
                    continue
                for trade in payload.get("data", []):
                    await self.broadcast({
                        "type": "quote",
                        "symbol": trade.get("s"),
                        "price": trade.get("p"),
                        "volume": trade.get("v") or 0,
                        "time": int(trade.get("t", 0) / 1000),
                        "provider": "finnhub",
                        "realtime": True,
                        "delayed": False,
                    })

    async def _twelvedata_stream(self):
        token = os.getenv("TWELVEDATA_API_KEY", "")
        http = await get_http(self.manager.app)
        async with http.ws_connect(f"wss://ws.twelvedata.com/v1/quotes?apikey={token}", heartbeat=20) as ws:
            await ws.send_json({"action": "subscribe", "params": {"symbols": ",".join(sorted(self.upstream_wanted))}})
            await self.broadcast({"type": "status", "feed": "live", "provider": "twelvedata", "realtime": True})
            while True:
                message = await asyncio.wait_for(ws.receive(), timeout=self.UPSTREAM_SILENCE_TIMEOUT)
                if message.type == WSMsgType.TEXT:
                    payload = json.loads(message.data)
                elif message.type == WSMsgType.CLOSE:
                    raise ConnectionError("twelvedata websocket closed")
                else:
                    continue
                for event in payload.get("data", []):
                    if event.get("type") not in ("price", "heartbeat"):
                        continue
                    await self.broadcast({
                        "type": "quote",
                        "symbol": event.get("symbol"),
                        "price": event.get("price"),
                        "volume": (event.get("volume") or 0),
                        "time": event.get("timestamp") or int(datetime.now(timezone.utc).timestamp()),
                        "provider": "twelvedata",
                        "realtime": True,
                        "delayed": False,
                    })

    async def _poll_loop(self):
        """No-key mode: push manager quotes every POLL_SECONDS. Real data, delayed."""
        await self.broadcast({"type": "status", "feed": "polling", "provider": "engine", "realtime": False})
        while self.clients and self.upstream_wanted:
            for symbol in list(self.upstream_wanted):
                source = {"provider": "engine"}
                try:
                    summary, source = await self.manager.summary(symbol)
                    await self.broadcast({
                        "type": "quote",
                        "symbol": symbol,
                        "price": summary.get("current_price"),
                        # The summary carries the session's cumulative volume,
                        # not this tick's; clients add tick volume to the last
                        # candle, so report none rather than inflate it.
                        "volume": 0,
                        "time": _iso_to_epoch(summary.get("regular_market_time")),
                        "provider": source.get("provider"),
                        "realtime": bool(source.get("realtime")),
                        "delayed": True,
                        "summary": summary,
                    })
                except Exception:
                    await self.broadcast({"type": "status", "feed": "degraded", "provider": source.get("provider", "engine")})
            await asyncio.sleep(self.POLL_SECONDS)

    async def client_session(self, websocket):
        await self.add_client(websocket)
        try:
            async with asyncio.TaskGroup() as group:
                group.create_task(self._client_sender(websocket))
                group.create_task(self._client_receiver(websocket))
                group.create_task(self._client_heartbeat(websocket))
        except (WebSocketDisconnect, ExceptionGroup, asyncio.CancelledError):
            pass
        finally:
            await self.remove_client(websocket)

    async def _client_sender(self, websocket):
        state = self.clients.get(websocket)
        if state is None:
            return
        while True:
            message = await state["queue"].get()
            await websocket.send_text(json.dumps(message, default=str))

    async def _client_receiver(self, websocket):
        while True:
            raw = await websocket.receive_text()
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            if message.get("type") == "subscribe":
                await self.set_symbols(websocket, message.get("symbols") or [])
            elif message.get("type") == "pong":
                continue

    async def _client_heartbeat(self, websocket):
        while True:
            await asyncio.sleep(self.HEARTBEAT_SECONDS)
            await websocket.send_text(json.dumps({"type": "ping", "time": int(datetime.now(timezone.utc).timestamp())}))


def _iso_to_epoch(value):
    if isinstance(value, (int, float)):
        return int(value if value < 10**12 else value / 1000)
    if isinstance(value, str):
        try:
            return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp())
        except ValueError:
            pass
    return int(datetime.now(timezone.utc).timestamp())


def create_app():
    app = FastAPI()
    app.state.store = {}
    app_state = app.state.store
    quote_hub = None

    # Quantitative research & validation engine (backend only; see
    # docs/architecture/RESEARCH_ENGINE.md for the JSON contract).
    app.include_router(research_router)

    @app.on_event("startup")
    async def on_startup():
        await startup_app(app.state.store)

    @app.on_event("shutdown")
    async def on_shutdown():
        await cleanup_app(app.state.store)

    def adapt_request(request, path=None):
        return type(
            "CompatRequest",
            (),
            {
                "app": app.state.store,
                "query": request.query_params,
                "match_info": {"path": path or ""},
            },
        )()

    @app.get("/api/chart")
    async def chart(request: Request):
        return await handle_chart(adapt_request(request))

    @app.get("/api/summary")
    async def summary(request: Request):
        return await handle_summary(adapt_request(request))

    instruments = InstrumentData()

    @app.get("/api/instrument/{resource}")
    async def instrument(resource: str, symbol: str = "", asset: str = "", period: str = "annual",
                         topic: str = "", refresh: bool = False):
        return await instruments.dataset(await get_http(app_state), normalize_symbol(symbol), resource,
                                         asset=asset, period=period, topic=topic, refresh=refresh)

    @app.get("/api/symbols")
    async def symbols(request: Request):
        return await handle_symbols(adapt_request(request))

    @app.get("/api/health")
    async def health(request: Request):
        return await handle_health(adapt_request(request))

    @app.get("/api/providers")
    async def providers(request: Request):
        return await handle_providers(adapt_request(request))

    @app.get("/api/ais/status")
    async def ais_state():
        return await handle_ais_status(app.state.store)

    @app.get("/api/ais/regional")
    async def regional_positions():
        feed = app.state.store.setdefault("regional_ais", RegionalAIS())
        snapshot = await feed.snapshot()
        return JSONResponse(snapshot, status_code=503 if snapshot["failed"] and not snapshot["positions"] else 200)

    @app.get("/api/ais/positions")
    async def ais_positions(request: Request):
        return await handle_ais_positions(adapt_request(request))

    @app.get("/api/ai/status")
    async def ai_status():
        return gateway_status()

    @app.get("/api/ai/models")
    async def ai_models(request: Request):
        return await gateway_models(request)

    @app.post("/api/ai/analyze")
    async def ai_analyze(request: Request):
        return await analyze_chart(request)

    @app.websocket("/ws/quotes")
    async def ws_quotes(websocket: WebSocket):
        nonlocal quote_hub
        manager = app.state.store.setdefault("market", ProviderManager(app.state.store))
        if quote_hub is None:
            quote_hub = QuoteHub(manager)
        await websocket.accept()
        await quote_hub.client_session(websocket)

    def page(name):
        # Prefer the production build; source HTML only works under Vite.
        built = ROOT / "dist" / name
        return FileResponse(built if built.is_file() else ROOT / name, media_type="text/html")

    @app.get("/expert.html")
    @app.get("/terminal")
    async def terminal():
        return page("terminal.html")

    @app.get("/backtest")
    async def backtest():
        return page("backtest.html")

    @app.get("/portfolio")
    async def portfolio():
        return page("portfolio.html")

    @app.get("/maritime")
    async def maritime():
        return page("maritime.html")

    @app.get("/")
    async def root(request: Request):
        return await handle_static(adapt_request(request))

    @app.get("/{path:path}")
    async def static_file(request: Request, path: str):
        return await handle_static(adapt_request(request, path))

    return app


app = create_app()


def main():
    import uvicorn

    # Same port as `npm run backend`; Vite (4173) proxies /api and /ws here.
    port = int(os.getenv("PORT", "4185"))
    uvicorn.run(app, host=os.getenv("HOST", "127.0.0.1"), port=port)


if __name__ == "__main__":
    main()
