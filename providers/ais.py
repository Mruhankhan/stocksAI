"""AIS vessel tracking (aisstream.io) — optional live maritime layer.

Data honesty contract:
- Without AISSTREAM_API_KEY the maritime map stays EMPTY. StocksAI never
  fabricates ship positions; there is no demo fleet and no synthetic traffic.
- With a key, positions come exclusively from the aisstream.io WebSocket
  (wss://stream.aisstream.io/v0/stream) PositionReport / ShipStaticData
  messages, cached in memory with a 6-hour TTL and a 500-point history cap.
"""
import asyncio
import json
import os
import time
from datetime import datetime, timezone

POSITION_TTL = 6 * 3600          # seconds a position stays in the cache
POSITION_HISTORY_CAP = 500       # max retained positions per vessel

# AIS ship-type codes (transmitting class A). 80-89 are tankers.
SHIP_CATEGORIES = [
    ((0, 19), "other"), ((20, 29), "wing-in-ground"), ((30, 39), "fishing"),
    ((40, 49), "tug"), ((50, 59), "pilot"), ((60, 69), "passenger"),
    ((70, 79), "cargo"), ((80, 89), "tanker"), ((90, 99), "other"),
]


def _category(ship_type):
    try:
        value = int(ship_type)
    except (TypeError, ValueError):
        return "unknown"
    for (low, high), name in SHIP_CATEGORIES:
        if low <= value <= high:
            return name
    return "unknown"


def ais_configured():
    return bool(os.getenv("AISSTREAM_API_KEY", ""))


def ais_status():
    configured = ais_configured()
    return {
        "configured": configured,
        "mode": "live-websocket" if configured else "unavailable",
        "capabilities": {"livePositions": configured, "staticData": configured, "history": configured},
        "message": (
            "Live AIS vessel positions stream from aisstream.io using AISSTREAM_API_KEY."
            if configured else
            "Set AISSTREAM_API_KEY to stream live vessel positions from aisstream.io. "
            "StocksAI never fabricates ship traffic; without a key the maritime map stays empty."
        ),
    }


class AisCache:
    """In-memory store of recent AIS positions and vessel static data."""

    def __init__(self, ttl=POSITION_TTL, history_cap=POSITION_HISTORY_CAP):
        self.ttl = ttl
        self.history_cap = history_cap
        self.vessels = {}  # mmsi(str) -> {"static": {...}?, "positions": [...]}
        self.messages_received = 0
        self.connection = "idle"

    # ---------------------------------------------------------------- parsing
    def _parse_timestamp(self, raw, now):
        if raw:
            try:
                parsed = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
                if parsed.tzinfo is None:
                    parsed = parsed.replace(tzinfo=timezone.utc)
                return parsed.timestamp()
            except ValueError:
                pass
        return now

    def apply_position_report(self, message, now=None):
        now = time.time() if now is None else now
        meta = (message or {}).get("MetaData") or {}
        report = ((message or {}).get("Message") or {}).get("PositionReport") or {}
        mmsi = str(meta.get("MMSI") or report.get("UserID") or "").strip()
        latitude = meta.get("latitude")
        longitude = meta.get("longitude")
        try:
            latitude = float(latitude)
            longitude = float(longitude)
        except (TypeError, ValueError):
            return None
        if not mmsi or not (-90 <= latitude <= 90) or not (-180 <= longitude <= 180):
            return None
        self.messages_received += 1
        entry = {
            "latitude": latitude,
            "longitude": longitude,
            "sog": _optional_float(report.get("Sog")),
            "cog": _optional_float(report.get("Cog")),
            "heading": _optional_float(report.get("TrueHeading")),
            "navigational_status": report.get("NavigationalStatus"),
            "timestamp": self._parse_timestamp(meta.get("time_utc"), now),
        }
        vessel = self.vessels.setdefault(mmsi, {"positions": []})
        vessel["positions"] = [point for point in vessel["positions"] if point["timestamp"] <= entry["timestamp"]]
        vessel["positions"].append(entry)
        if len(vessel["positions"]) > self.history_cap:
            vessel["positions"] = vessel["positions"][-self.history_cap:]
        return vessel

    def apply_vessel_static(self, message):
        meta = (message or {}).get("MetaData") or {}
        static = ((message or {}).get("Message") or {}).get("ShipStaticData") or {}
        mmsi = str(meta.get("MMSI") or static.get("UserID") or "").strip()
        if not mmsi:
            return None
        self.messages_received += 1
        vessel = self.vessels.setdefault(mmsi, {"positions": []})
        ship_type = static.get("Type")
        vessel["static"] = {
            "name": (static.get("Name") or "").strip(),
            "callsign": (static.get("CallSign") or "").strip(),
            "type": ship_type,
            "category": _category(ship_type),
            "destination": (static.get("Destination") or "").strip(),
            "dimension": static.get("Dimension") or {},
        }
        return vessel

    # --------------------------------------------------------------- snapshot
    def _live_positions(self, vessel, now):
        cutoff = now - self.ttl
        return [point for point in vessel.get("positions", []) if point["timestamp"] >= cutoff]

    def snapshot(self, bbox=None, mmsi=None):
        now = time.time()
        results = []
        for key, vessel in self.vessels.items():
            if mmsi and key != str(mmsi).strip():
                continue
            positions = self._live_positions(vessel, now)
            if not positions:
                continue
            latest = positions[-1]
            if bbox and not _in_bbox(latest, bbox):
                continue
            record = {
                "mmsi": key,
                "latest": {
                    "latitude": latest["latitude"],
                    "longitude": latest["longitude"],
                    "sog": latest["sog"],
                    "cog": latest["cog"],
                    "heading": latest["heading"],
                    "timestamp": latest["timestamp"],
                },
                "positions": positions,
            }
            if vessel.get("static"):
                record["static"] = vessel["static"]
            results.append(record)
        results.sort(key=lambda item: item["latest"]["timestamp"], reverse=True)
        return results


def _optional_float(value):
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result


def _in_bbox(point, bbox):
    west = float(bbox.get("west", -180))
    east = float(bbox.get("east", 180))
    south = float(bbox.get("south", -90))
    north = float(bbox.get("north", 90))
    return west <= point["longitude"] <= east and south <= point["latitude"] <= north


class AisStreamClient:
    """Background WebSocket client for aisstream.io.

    Subscribes to PositionReport + ShipStaticData worldwide (server-side bbox
    filtering happens per API request). Reconnects with exponential backoff;
    connection state is mirrored onto the cache for /api/ais/status.
    """

    STREAM_URL = "wss://stream.aisstream.io/v0/stream"
    MAX_BACKOFF = 60.0

    def __init__(self, cache, api_key=None):
        self.cache = cache
        self.api_key = api_key if api_key is not None else os.getenv("AISSTREAM_API_KEY", "")
        self._task = None
        self._stopping = False

    @property
    def running(self):
        return self._task is not None and not self._task.done()

    def ensure_started(self):
        if self._stopping or self.running:
            return
        if not self.api_key:
            self.cache.connection = "unconfigured"
            return
        self.cache.connection = "starting"
        self._task = asyncio.create_task(self._run())

    def stop(self):
        self._stopping = True
        if self._task:
            self._task.cancel()
        self.cache.connection = "stopped"

    async def _run(self):
        from aiohttp import ClientSession, ClientTimeout, WSMsgType

        backoff = 1.0
        while not self._stopping:
            try:
                self.cache.connection = "connecting"
                async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=15, sock_receive=90), trust_env=True) as session:
                    async with session.ws_connect(self.STREAM_URL) as ws:
                        await ws.send_json({
                            "APIKey": self.api_key,
                            "BoundingBoxes": [[[-90, -180], [90, 180]]],
                            "FilterMessageTypes": ["PositionReport", "ShipStaticData"],
                        })
                        self.cache.connection = "live"
                        backoff = 1.0
                        async for message in ws:
                            if self._stopping:
                                break
                            if message.type == WSMsgType.TEXT:
                                try:
                                    payload = json.loads(message.data)
                                except ValueError:
                                    continue
                                kind = (payload.get("Message") or {})
                                if "PositionReport" in kind:
                                    self.cache.apply_position_report(payload)
                                elif "ShipStaticData" in kind:
                                    self.cache.apply_vessel_static(payload)
                            elif message.type == WSMsgType.ERROR:
                                break
            except asyncio.CancelledError:
                raise
            except Exception:
                if self._stopping:
                    break
                self.cache.connection = "reconnecting"
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, self.MAX_BACKOFF)
        if not self._stopping:
            self.cache.connection = "disconnected"
