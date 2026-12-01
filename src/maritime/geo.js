/**
 * Maritime geo helpers: equirectangular projection, great-circle distance and
 * track building from timestamped positions. Pure functions; no data source.
 */

export const WORLD_BOUNDS = { west: -180, east: 180, south: -70, north: 80 };

/** Equirectangular projection into canvas pixels. */
export function createProjection(bounds = WORLD_BOUNDS, width = 1000, height = 500) {
  const { west, east, south, north } = bounds;
  const spanX = east - west;
  const spanY = north - south;
  return {
    bounds,
    width,
    height,
    x: longitude => (longitude - west) / spanX * width,
    y: latitude => (north - latitude) / spanY * height,
    unproject: (x, y) => ({ longitude: west + x / width * spanX, latitude: north - y / height * spanY }),
  };
}

/** Great-circle distance in nautical miles (haversine). */
export function haversineNm(from, to) {
  const R = 3440.065; // Earth radius in NM
  const toRad = value => value * Math.PI / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Sort AIS position reports by time and drop malformed rows. */
export function buildTrack(positions) {
  return (positions || [])
    .filter(position => Number.isFinite(position.latitude) && Number.isFinite(position.longitude) && Number.isFinite(position.timestamp))
    .filter(position => Math.abs(position.latitude) <= 90 && Math.abs(position.longitude) <= 180)
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** Data-freshness classification for AIS timestamps. */
export function positionFreshness(timestamp, nowSeconds = Date.now() / 1000) {
  if (!Number.isFinite(timestamp)) return { label: 'unknown', ageSeconds: null, stale: true };
  const ageSeconds = Math.max(0, nowSeconds - timestamp);
  if (ageSeconds < 120) return { label: 'live', ageSeconds, stale: false };
  if (ageSeconds < 3600) return { label: 'delayed', ageSeconds, stale: false };
  if (ageSeconds < 86400) return { label: 'cached', ageSeconds, stale: true };
  return { label: 'stale', ageSeconds, stale: true };
}

/** Total track distance in nautical miles. */
export function trackDistanceNm(track) {
  let total = 0;
  for (let index = 1; index < track.length; index += 1) {
    total += haversineNm(track[index - 1], track[index]);
  }
  return total;
}

/** Ship-type classification per AIS message 5/19 ship_type codes (ITU-R M.1371). */
export function vesselCategory(shipType) {
  const value = Number(shipType);
  if (!Number.isInteger(value) || value < 0) return 'unclassified';
  if (value === 30) return 'fishing';
  if (value >= 60 && value < 70) return 'passenger';
  if (value >= 70 && value < 80) return 'cargo';
  if (value >= 80 && value < 90) return 'tanker';
  return 'other';
}
