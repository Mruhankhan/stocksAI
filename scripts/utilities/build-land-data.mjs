// Rebuilds frontend/maritime/land.js from the Natural Earth 110m land GeoJSON
// (public domain). Quantizes to 0.1 degrees and drops tiny islands so the
// reference map stays small. Usage: node scripts/utilities/build-land-data.mjs [source.geojson]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const source = process.argv[2] || path.join(os.tmpdir(), 'ne_110m_land.geojson');
const geojson = JSON.parse(fs.readFileSync(source, 'utf8'));
const polygons = geojson.features.map(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)).flat(2);
const rings = polygons.map(ring => {
  let previous = null;
  const points = [];
  for (const [longitude, latitude] of ring) {
    const quantized = [Math.round(longitude * 10) / 10, Math.round(latitude * 10) / 10];
    if (previous && previous[0] === quantized[0] && previous[1] === quantized[1]) continue;
    points.push(quantized);
    previous = quantized;
  }
  return points.length >= 4 ? points : null;
}).filter(Boolean);
rings.sort((a, b) => b.length - a.length);
const kept = rings.filter((ring, index) => index < 8 || ring.length >= 12);
const banner = [
  '// Natural Earth 110m land polygons (public domain, nvkelso/natural-earth-vector).',
  '// Quantized to 0.1 degree; small islands dropped. For schematic reference charts only.',
  '// Regenerate with: node scripts/utilities/build-land-data.mjs',
  'export const LAND_RINGS = ',
];
fs.writeFileSync('frontend/maritime/land.js', `${banner.join('\n')}${JSON.stringify(kept)};\n`);
console.log(`rings kept ${kept.length} of ${rings.length}`);
