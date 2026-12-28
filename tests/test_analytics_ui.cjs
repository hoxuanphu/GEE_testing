const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadAnalyticsEngine() {
  const window = {};
  const sandbox = {
    window,
    document: {getElementById: () => null},
    Intl,
    Date,
    Math,
    Number,
    String,
    Array,
    Map,
    Set,
    Object,
  };
  const src = fs.readFileSync(path.resolve(__dirname, '../static/workspace-analytics.js'), 'utf8');
  vm.runInNewContext(src, sandbox);
  return window.WorkspaceAnalytics;
}

test('Analytics catalog defines 12 services, 6 accompanying add-on services, and 4 imagery pairings', () => {
  const api = loadAnalyticsEngine();
  assert.equal(api.CATALOG.length, 12);
  assert.equal(api.ADDON_SERVICES.length, 6);
  assert.equal(api.IMAGERY_PAIRINGS.length, 4);
  for (const service of api.CATALOG) {
    assert.ok(service.id && service.name && service.image.endsWith('.webp'));
    assert.ok(service.sampleArea && Number.isFinite(service.sampleArea.center_lon));
    assert.ok(service.simSpec && service.simSpec.classes.length >= 3);
  }
});

test('filterCatalog supports category, sensor, timeline, open tier, and diacritic-insensitive Vietnamese search', () => {
  const api = loadAnalyticsEngine();
  const floodMatches = api.filterCatalog(api.CATALOG, {query: 'ngap lut'});
  assert.ok(floodMatches.some(item => item.id === 'flood_extent'));

  const sarOnly = api.filterCatalog(api.CATALOG, {sensor: 'sar'});
  assert.ok(sarOnly.length >= 3);
  assert.ok(sarOnly.every(item => item.sensor === 'sar'));

  const openOnly = api.filterCatalog(api.CATALOG, {tier: 'open'});
  assert.ok(openOnly.length >= 4);
  assert.ok(openOnly.every(item => item.supportsOpenData));

  const futureOnly = api.filterCatalog(api.CATALOG, {timeline: 'future'});
  assert.ok(futureOnly.every(item => item.timelines.includes('future')));
});

test('computeQuote applies flexible product-specific per-km² pricing across Mono, Bi-temporal, Stereo/Tri-Stereo, and 50% open/free discount', () => {
  const api = loadAnalyticsEngine();

  // 1. Bi-temporal SAR (flood_extent): commercial analysis $4.50/km², min 10 km²
  const flood = api.CATALOG.find(item => item.id === 'flood_extent');
  assert.equal(flood.pricingProfile.acquisitionMode, 'bitemporal');
  assert.equal(flood.pricingProfile.sceneCount, 2);
  // Open data: imagery $0, analysis = 50% of ($4.50 * 20 = $90) => $45
  const floodOpen = api.computeQuote(flood, {areaKm2: 20, pairingId: 'open_data', addonIds: []});
  assert.equal(floodOpen.imageryUsd, 0);
  assert.equal(floodOpen.commercialAnalysisUsd, 90);
  assert.equal(floodOpen.analysisDiscountPct, 50);
  assert.equal(floodOpen.analysisUsd, 45);
  assert.equal(floodOpen.totalUsd, 45);

  // Free/workspace data + flat add-ons ($20 + $40 = $60)
  const floodWorkspace = api.computeQuote(flood, {
    areaKm2: 20,
    pairingId: 'workspace',
    addonIds: ['gis_vector_pack', 'exec_report'],
  });
  assert.equal(floodWorkspace.imageryUsd, 0);
  assert.equal(floodWorkspace.analysisUsd, 45);
  assert.equal(floodWorkspace.addonsUsd, 60);
  assert.equal(floodWorkspace.totalUsd, 105);

  // Bi-temporal Archive (Auto -> ICEYE Strip $7/km² × 2 scenes = $14/km² => $280 for 20 km²) + 100% analysis ($90)
  const floodArchive = api.computeQuote(flood, {areaKm2: 20, pairingId: 'archive', addonIds: []});
  assert.equal(floodArchive.imageryDetail.sceneMultiplier, 2);
  assert.equal(floodArchive.imageryDetail.effectiveRatePerKm2, 14);
  assert.equal(floodArchive.imageryUsd, 280);
  assert.equal(floodArchive.analysisUsd, 90);
  assert.equal(floodArchive.analysisUsd, floodOpen.analysisUsd * 2);

  // Bi-temporal Tasking (Auto -> ICEYE Strip: 1 baseline Archive $7*20=$140 + 1 new Tasking $14*25 minArea=$350 => $490)
  const floodTasking = api.computeQuote(flood, {areaKm2: 20, pairingId: 'tasking', addonIds: []});
  assert.equal(floodTasking.imageryUsd, 490);
  assert.equal(floodTasking.analysisUsd, 90);

  // 2. Mono VHR Optical (building_footprint): Auto -> Planet SkySat ($6.50/km² Archive, $12/km² Tasking)
  const buildings = api.CATALOG.find(item => item.id === 'building_footprint');
  const commercial = api.computeQuote(buildings, {
    areaKm2: 10,
    pairingId: 'archive',
    addonIds: ['timeseries_delta', 'qa_qc_review'],
    priority: 'rush',
  });
  // imagery: SkySat Archive $6.50 * 10 = 65; analysis: 6.5 * 10 = 65; addons: min $75 + min $180 = 255
  // subtotal = 385; rush +25% = 96.25 => total = 481.25
  assert.equal(commercial.imageryUsd, 65);
  assert.equal(commercial.analysisUsd, 65);
  assert.equal(commercial.addonsUsd, 255);
  assert.equal(commercial.rushUsd, 96.25);
  assert.equal(commercial.totalUsd, 481.25);

  // Per-km² add-ons scale above minimum on larger ROI (100 km²): timeseries_delta 3.5*100=350, qa_qc_review 4.0*100=400 => $750
  const largeAreaAddons = api.computeQuote(buildings, {
    areaKm2: 100,
    pairingId: 'archive',
    addonIds: ['timeseries_delta', 'qa_qc_review'],
  });
  assert.equal(largeAreaAddons.addonsUsd, 750);

  // 3. Stereo / Tri-Stereo 3D (stockpile_volume): Planet SkySat Tasking $12*2=$24/km² (Stereo) vs $12*3=$36/km² (Tri-Stereo)
  const stockpile = api.CATALOG.find(item => item.id === 'stockpile_volume');
  assert.equal(stockpile.pricingProfile.acquisitionMode, 'stereo');
  assert.equal(stockpile.pricingProfile.requiresStereo, true);
  const skySatStereo = api.computeQuote(stockpile, {
    areaKm2: 10,
    pairingId: 'tasking',
    imagingProviderId: 'planet_skysat',
    stereoMode: 'stereo',
    addonIds: [],
  });
  // SkySat Tasking Stereo: $12 * 25 minArea * 2 = $600 ($24/km²); analysis: $14 * 10 = $140 => $740
  assert.equal(skySatStereo.imageryDetail.effectiveRatePerKm2, 24);
  assert.equal(skySatStereo.imageryUsd, 600);
  assert.equal(skySatStereo.analysisUsd, 140);
  assert.equal(skySatStereo.totalUsd, 740);

  const skySatTriStereo = api.computeQuote(stockpile, {
    areaKm2: 10,
    pairingId: 'tasking',
    imagingProviderId: 'planet_skysat',
    stereoMode: 'tristereo',
    addonIds: [],
  });
  // SkySat Tasking Tri-Stereo: $12 * 25 minArea * 3 = $900 ($36/km²)
  assert.equal(skySatTriStereo.imageryDetail.effectiveRatePerKm2, 36);
  assert.equal(skySatTriStereo.imageryUsd, 900);

  // 4. Multispectral 3 m Auto (crop_health_ndvi) uses SuperDove ($1.80/km² Archive, $2.50/km² Tasking) instead of SkySat
  const ndvi = api.CATALOG.find(item => item.id === 'crop_health_ndvi');
  const ndviArchive = api.computeQuote(ndvi, {areaKm2: 20, pairingId: 'archive', addonIds: []});
  assert.equal(ndviArchive.imageryDetail.effectiveProvider.id, 'planet_dove');
  assert.equal(ndviArchive.imageryDetail.effectiveRatePerKm2, 1.8);
  assert.equal(ndviArchive.imageryUsd, 36);

  // 5. Manual SAR provider (ICEYE Spot Tasking $25 * 25 = $625) on maritime_vessel
  const vessel = api.CATALOG.find(item => item.id === 'maritime_vessel');
  const iceyeTasking = api.computeQuote(vessel, {
    areaKm2: 10,
    pairingId: 'tasking',
    imagingProviderId: 'iceye_spot',
    addonIds: [],
  });
  assert.equal(iceyeTasking.imagingProvider.id, 'iceye_spot');
  assert.equal(iceyeTasking.imageryUsd, 625);
  assert.equal(iceyeTasking.analysisUsd, 75);
  assert.equal(iceyeTasking.totalUsd, 700);
});

test('compatibleImagingProviders filters by sensor, pairing mode, VHR, and Stereo 3D capability', () => {
  const api = loadAnalyticsEngine();
  const buildings = api.CATALOG.find(item => item.id === 'building_footprint'); // optical VHR only
  const buildingArchive = api.compatibleImagingProviders(buildings, 'archive');
  assert.ok(buildingArchive.some(p => p.id === 'auto' && !p.disabled));
  assert.ok(buildingArchive.some(p => p.id === 'planet_skysat' && !p.disabled));
  assert.ok(buildingArchive.some(p => p.id === 'airbus_pneo' && !p.disabled));
  assert.ok(buildingArchive.some(p => p.id === 'vantor_vhr' && !p.disabled));
  assert.ok(buildingArchive.some(p => p.id === 'planet_dove' && p.disabled));
  assert.ok(!buildingArchive.some(p => p.id === 'iceye_spot'));

  const stockpile = api.CATALOG.find(item => item.id === 'stockpile_volume'); // Stereo 3D required
  const stereoProviders = api.compatibleImagingProviders(stockpile, 'tasking');
  assert.ok(stereoProviders.some(p => p.id === 'planet_skysat' && !p.disabled));
  assert.ok(stereoProviders.some(p => p.id === 'airbus_pneo' && !p.disabled));
  assert.ok(stereoProviders.some(p => p.id === 'vantor_vhr' && !p.disabled));
  assert.ok(stereoProviders.some(p => p.id === 'planet_dove' && p.disabled));

  const flood = api.CATALOG.find(item => item.id === 'flood_extent'); // SAR
  const floodOpen = api.compatibleImagingProviders(flood, 'open_data');
  assert.deepEqual(Array.from(floodOpen, p => p.id), ['auto', 'esa_sar']);
  const floodTasking = api.compatibleImagingProviders(flood, 'tasking');
  assert.ok(floodTasking.some(p => p.id === 'iceye_spot'));
  assert.ok(floodTasking.some(p => p.id === 'umbra_spot'));
  assert.ok(floodTasking.some(p => p.id === 'synspective_strip'));
  assert.equal(api.compatibleImagingProviders(flood, 'workspace').length, 0);
});

test('generateSimulationGeoJson produces deterministic bounded features for all geometry modes', () => {
  const api = loadAnalyticsEngine();
  const roi = {
    type: 'Polygon',
    coordinates: [[[106.70, 10.75], [106.76, 10.75], [106.76, 10.80], [106.70, 10.80], [106.70, 10.75]]],
  };
  for (const id of ['building_footprint', 'maritime_vessel', 'crop_health_ndvi', 'flood_extent']) {
    const svc = api.CATALOG.find(item => item.id === id);
    const run1 = api.generateSimulationGeoJson(svc, roi, {confidence: 85, areaKm2: 36});
    const run2 = api.generateSimulationGeoJson(svc, roi, {confidence: 85, areaKm2: 36});
    assert.ok(run1.geojson.features.length > 0);
    assert.deepEqual(run1.geojson.features, run2.geojson.features);
    assert.equal(run1.summary.totalDetected, run1.geojson.features.length);
    assert.ok(run1.summary.avgConfidencePct >= 85 && run1.summary.avgConfidencePct <= 99);
    for (const f of run1.geojson.features) {
      const pts = f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates[0];
      for (const [lon, lat] of pts) {
        assert.ok(lon >= 106.69 && lon <= 106.77, `lon out of ROI bounds: ${lon}`);
        assert.ok(lat >= 10.74 && lat <= 10.81, `lat out of ROI bounds: ${lat}`);
      }
    }
  }
});
