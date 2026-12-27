"""Regional AIS snapshots from Fintraffic / digitraffic.fi (CC BY 4.0)."""
import asyncio
import time

import aiohttp

BASE = "https://meri.digitraffic.fi/api/ais/v1/"


async def _fetch(path):
    async with aiohttp.ClientSession(
        headers={"Digitraffic-User": "StocksAI/Maritime"},
        timeout=aiohttp.ClientTimeout(total=9), trust_env=True,
    ) as session:
        async with session.get(BASE + path) as response:
            response.raise_for_status()
            return await response.json(content_type=None)


def _measurement(value, limit):
    return value if isinstance(value, (int, float)) and 0 <= value < limit else None


def observations(features, identities, previous, now):
    records = {}
    for feature in features:
        try:
            props = feature["properties"]
            mmsi = str(props["mmsi"])
            lon, lat = feature["geometry"]["coordinates"]
            # timestamp is just the AIS second of the minute.
            stamp = props["timestampExternal"] / 1000
            if not (mmsi.isdigit() and len(mmsi) == 9 and -90 <= lat <= 90
                    and -180 <= lon <= 180 and now - 3600 <= stamp <= now + 60):
                continue
        except (KeyError, TypeError, ValueError):
            continue
        point = dict(latitude=lat, longitude=lon, timestamp=stamp,
                     sog=_measurement(props.get("sog"), 102.3),
                     cog=_measurement(props.get("cog"), 360),
                     heading=_measurement(props.get("heading"), 360))
        old = records.get(mmsi) or previous.get(mmsi, {})
        track = [p for p in old.get("positions", []) if p["timestamp"] >= now - 3600]
        if not track or stamp > track[-1]["timestamp"]:
            track.append(point)
        records[mmsi] = dict(mmsi=mmsi, positions=track[-12:], static=identities.get(mmsi))
    return records


class RegionalAIS:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.records = {}
        self.identities = {}
        self.next_poll = self.next_identity = 0
        self.failed = False

    async def snapshot(self):
        async with self.lock:
            now = time.time()
            if now >= self.next_poll:
                self.next_poll = now + 60
                requests = [_fetch("locations")]
                if now >= self.next_identity:
                    self.next_identity = now + 900
                    requests.append(_fetch("vessels"))
                data, *metadata = await asyncio.gather(*requests, return_exceptions=True)
                if metadata and isinstance(metadata[0], list):
                    self.identities = {
                        str(v["mmsi"]): {k: v.get(k) for k in ("name", "shipType", "destination")}
                        for v in metadata[0] if isinstance(v, dict) and v.get("mmsi")
                    }
                self.failed = not isinstance(data, dict) or not isinstance(data.get("features"), list)
                if not self.failed:
                    self.records = observations(data["features"], self.identities, self.records, now)
            positions = [v for v in self.records.values()
                         if v["positions"][-1]["timestamp"] >= now - 3600]
            return dict(provider="Fintraffic", mode="regional", positions=positions,
                        connection="cached" if self.failed else "snapshot", failed=self.failed)
