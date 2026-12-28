/* Shared geodesic ROI area calculation and formatting across all ROI modes. */
(() => {
  'use strict';
  const EARTH_RADIUS_M = 6378137;
  const RAD = Math.PI / 180;
  const adminAreaCache = new Map();
  const pendingAdminFetches = new Map();
  const get = id => document.getElementById(id);

  function ringAreaM2(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return 0;
    let total = 0;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p1 = ring[i];
      const p2 = ring[(i + 1) % n];
      if (!Array.isArray(p1) || !Array.isArray(p2)) continue;
      const lon1 = Number(p1[0]), lat1 = Number(p1[1]);
      const lon2 = Number(p2[0]), lat2 = Number(p2[1]);
      if (![lon1, lat1, lon2, lat2].every(Number.isFinite)) continue;
      total += (lon2 - lon1) * RAD * (2 + Math.sin(lat1 * RAD) + Math.sin(lat2 * RAD));
    }
    return Math.abs(total * EARTH_RADIUS_M * EARTH_RADIUS_M / 2);
  }

  function polygonAreaM2(coords) {
    if (!Array.isArray(coords) || !coords.length) return 0;
    let area = ringAreaM2(coords[0]);
    for (let i = 1; i < coords.length; i++) area -= ringAreaM2(coords[i]);
    return Math.max(0, area);
  }

  function geometryAreaM2(geom) {
    if (!geom || typeof geom !== 'object') return null;
    if (geom.type === 'Feature' || (!geom.type && geom.geometry)) return geometryAreaM2(geom.geometry);
    if (geom.type === 'FeatureCollection') {
      let sum = 0;
      let found = false;
      for (const feature of geom.features || []) {
        const a = geometryAreaM2(feature);
        if (a != null) { sum += a; found = true; }
      }
      return found ? sum : null;
    }
    if (geom.type === 'Polygon') return polygonAreaM2(geom.coordinates);
    if (geom.type === 'MultiPolygon') {
      let sum = 0;
      for (const poly of geom.coordinates || []) sum += polygonAreaM2(poly);
      return sum;
    }
    return null;
  }

  function geometryAreaKm2(geom) {
    const m2 = geometryAreaM2(geom);
    return m2 != null && Number.isFinite(m2) && m2 > 0 ? m2 / 1e6 : null;
  }

  function formatKm2(km2) {
    if (!Number.isFinite(km2) || km2 <= 0) return '';
    if (km2 >= 100) return `${km2.toLocaleString('vi-VN', {maximumFractionDigits: 1})} km²`;
    if (km2 >= 1) return `${km2.toLocaleString('vi-VN', {maximumFractionDigits: 2})} km²`;
    return `${km2.toLocaleString('vi-VN', {maximumFractionDigits: 4})} km²`;
  }

  function rememberAdminGeometry(mode, id, geom) {
    if (!mode || !id) return null;
    const area = geometryAreaKm2(geom);
    if (area != null) adminAreaCache.set(`${mode}:${id}`, area);
    return area;
  }

  function adminLayerAreaKm2(mode, id) {
    if (!id) return null;
    const key = `${mode}:${id}`;
    if (adminAreaCache.has(key)) return adminAreaCache.get(key);
    if (mode === 'province' && typeof provinceLayer !== 'undefined' && provinceLayer) {
      let found = null;
      provinceLayer.eachLayer(layer => {
        if (layer.feature?.properties?.id === id) found = layer.feature;
      });
      if (found) return rememberAdminGeometry(mode, id, found);
    }
    if (mode === 'commune' && typeof communeLayer !== 'undefined' && communeLayer) {
      const geo = typeof communeLayer.toGeoJSON === 'function' ? communeLayer.toGeoJSON() : null;
      if (geo) {
        const firstId = geo.features?.[0]?.properties?.id || geo.properties?.id;
        if (!firstId || firstId === id) return rememberAdminGeometry(mode, id, geo);
      }
    }
    return null;
  }

  function currentKm2() {
    const mode = get('selection_mode')?.value;
    if (!mode) return null;
    if (mode === 'point') {
      if (typeof pointRoiPolygon === 'function' && pointRoiPolygon()) {
        const r = parseFloat(get('radius_m')?.value);
        if (Number.isFinite(r) && r > 0) return ((2 * r) * (2 * r)) / 1e6;
      }
      return null;
    }
    if (mode === 'reference' || (mode === 'rectangle' && window.SelectionState?.getSource?.() === 'reference')) {
      const ref = window.SelectionState?.getReferenceDraft?.();
      return geometryAreaKm2(ref?.footprint_geojson);
    }
    if (mode === 'rectangle') {
      try {
        const rect = rectangleEditor.get();
        if (rect && rect.width_m > 0 && rect.height_m > 0) return (rect.width_m * rect.height_m) / 1e6;
      } catch { /* incomplete rectangle */ }
      return null;
    }
    if (mode === 'province' || mode === 'commune') {
      const id = get(`${mode}_id`)?.value;
      return adminLayerAreaKm2(mode, id);
    }
    if (mode === 'vector') {
      const roi = window.VectorLayers?.getRoi?.();
      return geometryAreaKm2(roi?.geometry);
    }
    return null;
  }

  function ensureAdminArea(mode, id, onReady) {
    if (!id || (mode !== 'province' && mode !== 'commune')) return;
    const key = `${mode}:${id}`;
    if (adminAreaCache.has(key) || pendingAdminFetches.has(key)) return;
    const url = `/api/admin/${mode === 'province' ? 'provinces' : 'communes'}/${encodeURIComponent(id)}`;
    const req = fetch(url)
      .then(res => (res.ok ? res.json() : null))
      .then(feature => {
        if (feature && rememberAdminGeometry(mode, id, feature) != null) onReady?.();
      })
      .catch(() => {})
      .finally(() => pendingAdminFetches.delete(key));
    pendingAdminFetches.set(key, req);
  }

  window.RoiArea = Object.freeze({
    ringAreaM2,
    geometryAreaM2,
    geometryAreaKm2,
    formatKm2,
    rememberAdminGeometry,
    currentKm2,
    ensureAdminArea,
  });
})();
