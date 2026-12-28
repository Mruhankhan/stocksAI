import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrack,
  createProjection,
  haversineNm,
  positionFreshness,
  trackDistanceNm,
  vesselCategory,
} from '../../frontend/maritime/geo.js';
import { PORTS, MARKET_INTEL, AIS_PROVIDER_INFO } from '../../frontend/maritime/reference.js';
import {focusBox,ingest} from '../../frontend/maritime/open-waters.js';

test('Open Waters retains recent open reports in the subscribed area and ignores duplicate fixes',()=>{
  const records=new Map(), box=focusBox(60,10);
  const fix={type:'event',msg_type:'PositionReport',mmsi:123456789,lat:60,lon:10,
    license:'CC0-1.0',attribution:'Fixture',source:'fixture',message:{Sog:102.3},time:new Date(5000000).toISOString()};
  for(const bad of [{license:'unspecified'},{lat:65},{time:new Date(1).toISOString()},{mmsi:null},{lat:null}]){
    ingest(records,{...fix,...bad},box,5000);
  }
  assert.equal(records.size,0);
  ingest(records,fix,box,5000);
  ingest(records,fix,box,5000);
  ingest(records,{...fix,msg_type:'ShipStaticData',message:{Name:'Fixture'}},box,5000);
  const vessel=records.get('123456789');
  assert.equal(vessel.static.name,'Fixture');
  assert.equal(vessel.positions.length,1);
  assert.equal(vessel.latest.sog,null);
  assert.equal(vessel.latest.attribution,fix.attribution);
  assert.deepEqual(focusBox(89,179),[82,172,90,180]);
});

test('equirectangular projection maps bounds corners exactly', () => {
  const projection = createProjection({ west: -180, east: 180, south: -70, north: 80 }, 1000, 500);
  assert.equal(projection.x(-180), 0);
  assert.equal(projection.x(180), 1000);
  assert.equal(projection.y(80), 0);
  assert.equal(projection.y(-70), 500);
  const roundTrip = projection.unproject(500, 250);
  assert.ok(Math.abs(roundTrip.longitude) < 1e-9);
  assert.ok(Math.abs(roundTrip.latitude - 5) < 1e-9);
});

test('haversineNm matches known great-circle distances', () => {
  // Rotterdam to New York is about 3,400 nautical miles (5,800-6,400 km band).
  const distance = haversineNm({ latitude: 51.92, longitude: 4.48 }, { latitude: 40.67, longitude: -74.04 });
  assert.ok(distance > 3000 && distance < 3250, `Rotterdam-NY ${distance} NM outside sanity band`);
  // Zero distance for the same point.
  assert.equal(haversineNm({ latitude: 10, longitude: 20 }, { latitude: 10, longitude: 20 }), 0);
});

test('buildTrack sorts by time and drops malformed positions', () => {
  const track = buildTrack([
    { timestamp: 300, latitude: 50, longitude: 5 },
    { timestamp: 100, latitude: 91, longitude: 5 },        // invalid latitude
    { timestamp: 200, latitude: 51, longitude: 200 },      // invalid longitude
    { timestamp: 100, latitude: 50.5, longitude: 5.5 },
    { timestamp: 'bad', latitude: 1, longitude: 1 },
  ]);
  assert.deepEqual(track.map(point => point.timestamp), [100, 300]);
});

test('positionFreshness classifies age honestly', () => {
  const now = 1_000_000;
  assert.equal(positionFreshness(now - 60, now).label, 'live');
  assert.equal(positionFreshness(now - 1800, now).label, 'delayed');
  assert.equal(positionFreshness(now - 7200, now).label, 'cached');
  assert.equal(positionFreshness(now - 200000, now).label, 'stale');
  assert.equal(positionFreshness(null, now).label, 'unknown');
  assert.equal(positionFreshness(now - 1800, now).stale, false);
});

test('trackDistanceNm sums great-circle legs', () => {
  const track = buildTrack([
    { timestamp: 1, latitude: 0, longitude: 0 },
    { timestamp: 2, latitude: 0, longitude: 1 },
    { timestamp: 3, latitude: 0, longitude: 2 },
  ]);
  const leg = haversineNm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 });
  assert.ok(Math.abs(trackDistanceNm(track) - 2 * leg) < 1e-9);
});

test('vesselCategory follows ITU ship-type ranges', () => {
  assert.equal(vesselCategory(30), 'fishing');
  assert.equal(vesselCategory(70), 'cargo');
  assert.equal(vesselCategory(80), 'tanker');
  assert.equal(vesselCategory(60), 'passenger');
  assert.equal(vesselCategory(99), 'other');
  assert.equal(vesselCategory(undefined), 'unclassified');
});

test('reference data is structurally valid', () => {
  assert.ok(PORTS.length >= 15);
  for (const port of PORTS) {
    assert.ok(Number.isFinite(port.latitude) && Math.abs(port.latitude) <= 90, `${port.name} latitude`);
    assert.ok(Number.isFinite(port.longitude) && Math.abs(port.longitude) <= 180, `${port.name} longitude`);
  }
  assert.ok(MARKET_INTEL.energy.length >= 3);
  assert.ok(MARKET_INTEL.tankerEquities.length >= 3);
  assert.equal(AIS_PROVIDER_INFO.websocket, 'wss://ais.openwaters.io/v1/stream');
});
