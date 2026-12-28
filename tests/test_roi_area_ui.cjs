const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadRoiArea(overrides = {}) {
  const elements = new Map();
  const makeEl = (value = '') => ({value});
  for (const [id, val] of Object.entries(overrides.elements || {})) {
    elements.set(id, typeof val === 'object' ? val : makeEl(val));
  }
  const window = {...(overrides.window || {})};
  const sandbox = {
    window,
    document: {getElementById: id => elements.get(id) || null},
    fetch: overrides.fetch || (async () => ({ok: false})),
    pointRoiPolygon: overrides.pointRoiPolygon || (() => null),
    rectangleEditor: overrides.rectangleEditor || {get() { throw new Error('empty'); }},
    provinceLayer: overrides.provinceLayer || null,
    communeLayer: overrides.communeLayer || null,
  };
  const src = fs.readFileSync(path.resolve(__dirname, '../static/roi-area.js'), 'utf8');
  vm.runInNewContext(src, sandbox);
  return {api: window.RoiArea, elements, sandbox};
}

test('RoiArea computes geodesic area for Polygon, MultiPolygon, holes, and FeatureCollection', () => {
  const {api} = loadRoiArea();
  // ~0.1 deg x 0.1 deg near equator ≈ 11.132 km x 11.057 km ≈ 123.5 km²
  const poly = {type: 'Polygon', coordinates: [[[105, 0], [105.1, 0], [105.1, 0.1], [105, 0.1], [105, 0]]]};
  const area = api.geometryAreaKm2(poly);
  assert.ok(area > 120 && area < 126, `expected ~123.5 km², got ${area}`);

  // Hole subtracts area cleanly
  const withHole = {
    type: 'Polygon',
    coordinates: [
      poly.coordinates[0],
      [[105.025, 0.025], [105.075, 0.025], [105.075, 0.075], [105.025, 0.075], [105.025, 0.025]],
    ],
  };
  const holeArea = api.geometryAreaKm2(withHole);
  assert.ok(Math.abs(holeArea - area * 0.75) < 1.5, `expected ~75% of ${area}, got ${holeArea}`);

  // MultiPolygon sums parts
  const multi = {type: 'MultiPolygon', coordinates: [poly.coordinates, poly.coordinates]};
  assert.ok(Math.abs(api.geometryAreaKm2(multi) - area * 2) < 0.01);

  // Formatting includes km² across scales
  assert.match(api.formatKm2(0.0456), /km²$/);
  assert.match(api.formatKm2(16), /16 km²/);
  assert.match(api.formatKm2(3359.84), /km²$/);
});

test('RoiArea.currentKm2 resolves area in all 6 ROI selection modes', () => {
  const square = {type: 'Polygon', coordinates: [[[105, 12], [105.02, 12], [105.02, 12.02], [105, 12.02], [105, 12]]]};

  // 1. Point mode: radius 2000m -> 4km x 4km = 16 km²
  const pt = loadRoiArea({
    elements: {selection_mode: 'point', radius_m: '2000'},
    pointRoiPolygon: () => square.coordinates[0],
  });
  assert.equal(pt.api.currentKm2(), 16);

  // 2. Rectangle mode: 3000m x 5000m = 15 km²
  const rect = loadRoiArea({
    elements: {selection_mode: 'rectangle'},
    rectangleEditor: {get: () => ({width_m: 3000, height_m: 5000})},
  });
  assert.equal(rect.api.currentKm2(), 15);

  // 3. Province mode via provinceLayer
  const prov = loadRoiArea({
    elements: {selection_mode: 'province', province_id: 'hn'},
    provinceLayer: {eachLayer: fn => fn({feature: {type: 'Feature', properties: {id: 'hn'}, geometry: square}})},
  });
  assert.ok(prov.api.currentKm2() > 4 && prov.api.currentKm2() < 6);

  // 4. Commune mode via communeLayer
  const comm = loadRoiArea({
    elements: {selection_mode: 'commune', commune_id: 'c1'},
    communeLayer: {toGeoJSON: () => ({type: 'Feature', properties: {id: 'c1'}, geometry: square})},
  });
  assert.ok(comm.api.currentKm2() > 4 && comm.api.currentKm2() < 6);

  // 5. Vector mode via VectorLayers.getRoi()
  const vec = loadRoiArea({
    elements: {selection_mode: 'vector'},
    window: {VectorLayers: {getRoi: () => ({roi_id: 'v1', geometry: square})}},
  });
  assert.ok(vec.api.currentKm2() > 4 && vec.api.currentKm2() < 6);

  // 6. Reference GeoTIFF mode via SelectionState.getReferenceDraft()
  const ref = loadRoiArea({
    elements: {selection_mode: 'reference'},
    window: {SelectionState: {getReferenceDraft: () => ({reference_id: 'r1', footprint_geojson: square})}},
  });
  assert.ok(ref.api.currentKm2() > 4 && ref.api.currentKm2() < 6);
});
