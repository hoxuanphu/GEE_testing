const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const polygon = {type:'Polygon', coordinates:[[[105,12],[106,12],[106,13],[105,12]]]};
const multipart = {type:'MultiPolygon', coordinates:[[
  [[105,12],[106,12],[106,13],[105,12]],
  [[105.2,12.2],[105.3,12.2],[105.3,12.3],[105.2,12.2]]
], [[[107,12],[108,12],[108,13],[107,12]]]]};
function fixture(mode = 'point') {
  const elements = new Map(), requests = [], downloads = [], revoked = [];
  const el = id => {
    if (!elements.has(id)) elements.set(id, {value:'', listeners:{}, addEventListener(type, fn) {this.listeners[type] = fn;}});
    return elements.get(id);
  };
  el('selection_mode').value = mode;
  const context = vm.createContext({window:{}, document:{getElementById:el, body:{appendChild() {}},
    createElement:() => ({click() {downloads.push(this);}, remove() {}})},
    pointRoiPolygon:() => polygon.coordinates[0], rectangleEditor:{get:() => ({rotation_deg:30})},
    RectangleROI:{geometry:() => polygon}, SelectionState:{getSource:() => 'manual',
      getReferenceDraft:() => ({reference_id:'ref-1', footprint_geojson:multipart})},
    fetch:async url => {requests.push(url); return {ok:true,json:async () => ({type:'Feature',properties:{name:'Địa giới'},geometry:multipart})};},
    Blob, URL:{createObjectURL(blob) {context.blob=blob; return 'blob:roi';},revokeObjectURL:url => revoked.push(url)},
    setTimeout:fn => fn(), console});
  const file = path.resolve(__dirname, '../static/roi-export.js');
  if (fs.existsSync(file)) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
  return {context, el, requests, downloads, revoked, api:context.window.RoiExport};
}
const plain = value => JSON.parse(JSON.stringify(value));
test('ROI export downloads a WGS84 FeatureCollection and releases its blob URL', async () => {
  const f=fixture();
  assert.ok(f.api, 'ROI export must be available');
  await f.el('exportRoi').listeners.click();
  assert.deepEqual(JSON.parse(await f.context.blob.text()).features[0].geometry, polygon);
  assert.equal(f.context.blob.type, 'application/geo+json');
  assert.equal(f.downloads[0].download, 'roi_point.geojson');
  assert.deepEqual(f.revoked, ['blob:roi']);
});
test('ROI export preserves reference and vector holes and disconnected parts', async () => {
  const f=fixture('reference');
  assert.ok(f.api, 'ROI export must be available');
  assert.deepEqual(plain((await f.api.current()).features[0].geometry), multipart);
  f.el('selection_mode').value='vector';
  f.context.window.VectorLayers={getRoi:() => ({roi_id:'roi-1',geometry:multipart})};
  const result=await f.api.current();
  assert.deepEqual(plain(result.features[0].geometry), multipart);
  result.features[0].geometry.coordinates[0][0][0][0]=0;
  assert.equal(multipart.coordinates[0][0][0][0],105);
});
test('rectangle export uses current rotation and reference ROI source when active', async () => {
  const f=fixture('rectangle');
  assert.ok(f.api, 'ROI export must be available');
  assert.deepEqual(plain((await f.api.current()).features[0].geometry), polygon);
  f.context.SelectionState.getSource=() => 'reference';
  assert.deepEqual(plain((await f.api.current()).features[0].geometry), multipart);
});
test('administrative export reads only the selected boundary and missing ROI never downloads', async () => {
  const f=fixture('commune');
  assert.ok(f.api, 'ROI export must be available');
  f.el('commune_id').value='VN 1';
  assert.deepEqual(plain((await f.api.current()).features[0].geometry), multipart);
  assert.deepEqual(f.requests,['/api/admin/communes/VN%201']);
  f.el('selection_mode').value='province'; f.el('province_id').value='A';
  await f.api.current(); assert.equal(f.requests.at(-1),'/api/admin/provinces/A');
  f.el('province_id').value='';
  await f.el('exportRoi').listeners.click();
  assert.equal(f.downloads.length,0);
  assert.match(f.el('roiExportStatus').textContent,/chọn/i);
  f.el('selection_mode').value='point';f.context.pointRoiPolygon=() => null;
  await assert.rejects(f.api.current(),/ROI/);
});
