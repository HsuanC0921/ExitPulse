import { rankBadge, stationRing, RING_LIMIT } from './rank-map-link.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASEMAP_STYLES,
  FLAT_FLOW_LAYERS,
  MAP_CONTEXT_FALLBACKS,
  arcGeometry,
  buildingExtrusionColor,
  buildingLodFilter,
  dotColor,
  dotFill,
  diagnoseMapFailure,
  isBasemapStyleId,
  isWebglInitError,
  mapLightConfig,
  networkDotColor,
  nlscRasterPaint,
  nlscStyle,
  roadColor,
  shadedPaint,
  type MapPaint,
  type Point,
} from './radar-map-style.ts';

test('arcGeometry generates 49 points connecting a to b with opposite directional bend', () => {
  const a: Point = [121.5, 25.04];
  const b: Point = [121.56, 25.04];
  const forward = arcGeometry(a, b, -0.14);
  const reverse = arcGeometry(b, a, -0.14);

  assert.equal(forward.length, 49);
  assert.deepEqual(forward[0], a);
  assert.deepEqual(forward[48], b);
  assert.ok(forward[24][1] < a[1], 'eastbound with negative bend curves southward');
  assert.ok(reverse[24][1] > a[1], 'westbound with same bend curves opposite side');
});

test('shadedPaint handles endpoints and interpolates color ramps', () => {
  const simple: MapPaint = { layer: 'background', property: 'background-color', day: '#e8e4da', night: '#111619' };
  assert.equal(shadedPaint(simple, 0), '#e8e4da');
  assert.equal(shadedPaint(simple, 1), '#111619');
  assert.deepEqual(shadedPaint(simple, 0.5), ['interpolate', ['linear'], 0.5, 0, '#e8e4da', 1, '#111619']);

  const zoomRamp: MapPaint = {
    layer: 'road',
    property: 'line-color',
    day: ['interpolate', ['linear'], ['zoom'], 10, '#ffffff', 16, '#eeeeee'],
    night: '#303b43',
  };
  const mid = shadedPaint(zoomRamp, 0.4) as unknown[];
  assert.equal(mid[0], 'interpolate');
  assert.equal(mid[3], 10);
  assert.deepEqual(mid[4], ['interpolate', ['linear'], 0.4, 0, '#ffffff', 1, '#303b43']);
  assert.equal(mid[5], 16);
  assert.deepEqual(mid[6], ['interpolate', ['linear'], 0.4, 0, '#eeeeee', 1, '#303b43']);
});

test('dot and network circle paint helpers produce deterministic MapLibre expressions', () => {
  const lightDot = dotColor(false) as unknown[];
  const darkDot = dotColor(true) as unknown[];
  assert.equal(lightDot[2], '#23282d');
  assert.equal(darkDot[2], '#f1f4f6');

  const netDark = networkDotColor(true) as unknown[];
  assert.equal(netDark[0], 'match');
  assert.equal(netDark[3], '#ff8c42');
  assert.equal(netDark[5], '#4db8ff');

  const fillHalf = dotFill(0.5) as unknown[];
  assert.equal(fillHalf[0], 'case');
  assert.ok(Math.abs((fillHalf[2] as number) - 0.05) < 1e-9);
  assert.ok(Math.abs((fillHalf[3] as number) - 0.0225) < 1e-9);
});

test('basemap cartography helpers differentiate road tiers, building height ramps, and 3D lighting', () => {
  assert.ok(FLAT_FLOW_LAYERS.includes('od-streams-casing'));
  assert.equal(roadColor('highway_motorway_inner', true), '#35434e');
  assert.equal(roadColor('road_minor', true), '#253038');

  const lightBuildings = buildingExtrusionColor(false) as unknown[];
  const darkBuildings = buildingExtrusionColor(true) as unknown[];
  assert.equal(lightBuildings[0], 'interpolate');
  assert.equal(lightBuildings[10], '#f4f0e8');
  assert.equal(darkBuildings[10], '#3f515e');

  const lightCfg = mapLightConfig(false);
  const darkCfg = mapLightConfig(true);
  assert.equal(lightCfg.anchor, 'viewport');
  assert.ok(lightCfg.intensity > darkCfg.intensity);
});

test('multi-basemap switcher helpers validate IDs and build NLSC raster style', () => {
  assert.equal(isBasemapStyleId('positron'), true);
  assert.equal(isBasemapStyleId('liberty'), true);
  assert.equal(isBasemapStyleId('nlsc'), true);
  assert.equal(isBasemapStyleId('unknown'), false);
  assert.equal(isBasemapStyleId(null), false);

  assert.equal(BASEMAP_STYLES.liberty.sourceId, 'openmaptiles');
  assert.equal(BASEMAP_STYLES.liberty.vector, true);
  assert.equal(BASEMAP_STYLES.nlsc.sourceId, 'nlsc-emap');
  assert.equal(BASEMAP_STYLES.nlsc.vector, false);
  assert.equal(BASEMAP_STYLES.nlsc.url, null);

  assert.ok(nlscRasterPaint(true)['raster-brightness-max'] < nlscRasterPaint(false)['raster-brightness-max']);
  const styleDark = nlscStyle(true);
  assert.equal(styleDark.version, 8);
  assert.equal(styleDark.layers[1]?.id, 'nlsc-emap');

  const detailedLight = buildingExtrusionColor(false, true) as unknown[];
  assert.equal(detailedLight[0], 'interpolate');
  assert.equal(detailedLight[detailedLight.length - 1], '#f8f6f0');
  const lod = buildingLodFilter(true) as unknown[];
  assert.equal(lod[0], 'all');
  assert.deepEqual(lod[1], ['!', ['has', 'hide_3d']]);
});

test('station rings cap their zoom stops while the proportional network scale stays intact', () => {
  const ring = stationRing() as unknown[];
  const highlight = stationRing(5) as unknown[];
  for (const i of [4, 6, 8, 10]) {
    const branch = (ring[i] as [string, [string, unknown[]]])[1][1];
    assert.deepEqual(branch[1], ['==', ['get', 'stationMode'], true]);
    assert.deepEqual(branch[2], ['min', RING_LIMIT, branch[3]]);
    assert.deepEqual((highlight[i] as unknown[])[1], ['+', branch, 5]);
  }
  assert.equal(RING_LIMIT, 24);
  assert.deepEqual([0, 1, 7, 10].map(rankBadge), ['', 'ep-rank-1', 'ep-rank-7', 'ep-rank-10']);
});

test('isWebglInitError classifies WebGL2/ANGLE failures and fallback attributes relax powerPreference', () => {
  const gpuErr = Object.assign(new Error('WebGL2 is required to display this map.'), { name: 'GPUInitializationError' });
  assert.equal(isWebglInitError(gpuErr), true);
  assert.equal(isWebglInitError(new Error('tryANGLE (FEATURE_FAILURE_EGL_NO_CONFIG)')), true);
  assert.equal(isWebglInitError(new Error('Failed to fetch dynamically imported module')), false);
  assert.equal(isWebglInitError(null), false);

  assert.equal(MAP_CONTEXT_FALLBACKS.length, 3);
  assert.equal(MAP_CONTEXT_FALLBACKS[0], undefined);
  assert.equal(MAP_CONTEXT_FALLBACKS[1]?.['powerPreference'], 'default');
  assert.equal(MAP_CONTEXT_FALLBACKS[2]?.['powerPreference'], 'low-power');

  assert.equal(diagnoseMapFailure(gpuErr, { hasWebgl2: true, hasWorker: true, online: true }).kind, 'webgl2-disabled');
  assert.equal(diagnoseMapFailure(gpuErr, { hasWebgl2: false, hasWorker: true, online: true }).kind, 'webgl2-unsupported');
  assert.equal(diagnoseMapFailure(null, { hasWebgl2: true, hasWorker: false, online: true }).kind, 'worker-blocked');
  assert.equal(diagnoseMapFailure(new Error('Failed to construct Worker'), { hasWebgl2: true, hasWorker: true, online: true }).kind, 'worker-blocked');
  assert.equal(diagnoseMapFailure(null, { hasWebgl2: true, hasWorker: true, online: false }).kind, 'offline');
  assert.equal(diagnoseMapFailure(null, { hasWebgl2: true, hasWorker: true, online: true }).kind, 'network');
});
