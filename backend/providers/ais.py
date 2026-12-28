"""AIS capability discovery and position report normalization."""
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


def ais_status():
    return {
        "configured": True, "mode": "browser-stream",
        "provider": "Open Waters AIS", "snapshotProvider": "Fintraffic",
        "capabilities": {"livePositions": True, "staticData": True, "history": True},
        "message": "Browser stream follows map focus. Regional snapshots cover Finnish waters.",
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
