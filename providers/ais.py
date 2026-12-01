"""AIS (Automatic Identification System) provider.

Data honesty contract:
- Live vessel positions are ONLY available when AISSTREAM_API_KEY is set.
- Without a key every endpoint answers with an explicit "not configured"
  payload (HTTP 501) describing exactly what to configure. No synthetic
  vessels are ever returned by this module.
- With a key, positions are cached in server memory with their original AIS
  timestamps. History is limited to this process's lifetime: there is no
  historical track database, and responses state that fact.
"""

import asyncio
import json
import logging
import os
import time
from datetime import datetime, timezone

logger = logging.getLogger("stocksai.ais")

AISSTREAM_WS = "wss://stream.aisstream.io/v0/stream"
MAX_HISTORY_PER_VESSEL = 500
CACHE_TTL_SECONDS = 6 * 3600

VESSEL_TYPE_RANGES = {
    "fishing": (30, 31),
    "tug": (31, 33),
    "pilot": (35, 36),
    "search_rescue": (50, 52),
    "passenger": (60, 70),
    "cargo": (70, 80),
    "tanker": (80, 90),
}


def ais_configured():
    return bool(os.getenv("AISSTREAM_API_KEY", "").strip())


def ais_status():
    configured = ais_configured()
    return {
        "provider": "aisstream.io",
        "configured": configured,
        "mode": "live-websocket" if configured else "unavailable",
        "capabilities": {
            "livePositions": configured,
            "positionHistory": "session-cache only (server memory, lost on restart)" if configured else False,
            "vesselStaticData": configured,
            "portActivity": "derived from live positions only" if configured else False,
            "historicalTracks": False,
            "simulatedFeed": "available client-side, clearly labeled, never mixed with live data",
        },
        "message": None if configured else (
            "AIS data is not configured. Set AISSTREAM_API_KEY in .env "
            "(free key at https://aisstream.io) to enable live vessel positions. "
            "StocksAI never fabricates vessel positions."
        ),
    }


def classify_vessel_type(ship_type):
    try:
        value = int(ship_type)
    except (TypeError, ValueError):
        return "unclassified"
    for name, (low, high) in VESSEL_TYPE_RANGES.items():
        if low <= value < high:
            return name
    return "other"


class AisCache:
    """In-memory AIS position store keyed by MMSI with per-vessel track history."""

    def __init__(self):
        self.vessels = {}
        self.updated_at = None
        self.messages_received = 0
        self.connection = {"connected": False, "lastError": None, "startedAt": None}

    def apply_position_report(self, message, now=None):
        """Normalize an aisstream.io `PositionReport` message into the cache."""
        now = now or time.time()
        meta = message.get("MetaData", {}) or {}
        report = message.get("Message", {}).get("PositionReport", {}) or {}
        mmsi = report.get("UserID") or meta.get("MMSI")
        latitude = meta.get("latitude")
        longitude = meta.get("longitude")
        if not mmsi or latitude is None or longitude is None:
            return None
        timestamp = meta.get("time_utc")
        if isinstance(timestamp, str):
            try:
                timestamp = datetime.fromisoformat(timestamp.replace("Z", "+00:00")).timestamp()
            except ValueError:
                timestamp = now
        else:
            timestamp = now
        entry = self.vessels.setdefault(str(mmsi), {"positions": [], "static": {}})
        entry["positions"].append({
            "timestamp": round(float(timestamp), 3),
            "latitude": float(latitude),
            "longitude": float(longitude),
            "sog": report.get("Sog"),
            "cog": report.get("Cog"),
            "heading": report.get("TrueHeading"),
            "navStatus": report.get("NavigationalStatus"),
        })
        entry["positions"] = entry["positions"][-MAX_HISTORY_PER_VESSEL:]
        self.messages_received += 1
        self.updated_at = now
        return entry

    def apply_vessel_static(self, message):
        """Normalize a `ShipStaticData`/vessel-data message for identity fields."""
        meta = message.get("MetaData", {}) or {}
        static = message.get("Message", {}).get("ShipStaticData", {}) or {}
        mmsi = static.get("UserID") or meta.get("MMSI")
        if not mmsi:
            return
        entry = self.vessels.setdefault(str(mmsi), {"positions": [], "static": {}})
        entry["static"] = {
            "name": (static.get("Name") or meta.get("ShipName") or "").strip(),
            "callSign": (static.get("CallSign") or "").strip() or None,
            "shipType": static.get("Type"),
            "category": classify_vessel_type(static.get("Type")),
            "destination": (static.get("Destination") or "").strip() or None,
            "imo": static.get("ImoNumber"),
            "dimensionA": static.get("Dimension", {}).get("A"),
            "dimensionB": static.get("Dimension", {}).get("B"),
        }
        self.updated_at = time.time()

    def prune(self, now=None):
        now = now or time.time()
        for mmsi in list(self.vessels):
            entry = self.vessels[mmsi]
            positions = [p for p in entry["positions"] if now - p["timestamp"] <= CACHE_TTL_SECONDS]
            if not positions and not entry["static"]:
                del self.vessels[mmsi]
            else:
                entry["positions"] = positions

    def snapshot(self, mmsi=None, bbox=None, limit=400):
        """Serialize latest positions (and optional tracks) for the API layer."""
        self.prune()
        result = []
        for key, entry in self.vessels.items():
            if mmsi and key != str(mmsi):
                continue
            positions = entry["positions"]
            if not positions:
                continue
            latest = positions[-1]
            if bbox and not (bbox["west"] <= latest["longitude"] <= bbox["east"] and bbox["south"] <= latest["latitude"] <= bbox["north"]):
                continue
            result.append({
                "mmsi": key,
                "name": entry["static"].get("name") or f"MMSI {key}",
                "category": entry["static"].get("category", "unclassified"),
                "shipType": entry["static"].get("shipType"),
                "destination": entry["static"].get("destination"),
                "latest": latest,
                "track": positions if mmsi else None,
                "positionCount": len(positions),
            })
            if len(result) >= limit:
                break
        return result


class AisStreamClient:
    """Background websocket subscriber for aisstream.io. Started lazily."""

    def __init__(self, cache: AisCache):
        self.cache = cache
        self.task = None

    def ensure_started(self):
        if self.task is None or self.task.done():
            self.task = asyncio.get_event_loop().create_task(self._run())

    async def _run(self):
        import aiohttp

        api_key = os.getenv("AISSTREAM_API_KEY", "").strip()
        if not api_key:
            return
        self.cache.connection = {"connected": False, "lastError": None, "startedAt": datetime.now(timezone.utc).isoformat()}
        try:
            session = aiohttp.ClientSession()
            try:
                async with session.ws_connect(AISSTREAM_WS, heartbeat=30) as ws:
                    await ws.send_str(json.dumps({
                        "APIKey": api_key,
                        "BoundingBoxes": [[[[-90, -180], [90, 180]]]],
                        "FilterMessageTypes": ["PositionReport", "ShipStaticData"],
                    }))
                    self.cache.connection["connected"] = True
                    async for message in ws:
                        if message.type == aiohttp.WSMsgType.TEXT:
                            try:
                                payload = json.loads(message.data)
                            except ValueError:
                                continue
                            kind = payload.get("MessageType")
                            if kind == "PositionReport":
                                self.cache.apply_position_report(payload)
                            elif kind in {"ShipStaticData", "VesselData"}:
                                self.cache.apply_vessel_static(payload)
                        elif message.type in (aiohttp.WSMsgType.ERROR, aiohttp.WSMsgType.CLOSED):
                            break
            finally:
                await session.close()
        except Exception as error:  # noqa: BLE001 - connection loop must record, not crash
            self.cache.connection["lastError"] = str(error)[:300]
            logger.warning("AIS stream disconnected: %s", error)
        finally:
            self.cache.connection["connected"] = False
