const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ROI = require('../static/rectangle.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'static', 'index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(code => code.includes('const $ ='));
const esri = fs.readFileSync(path.join(__dirname, '..', 'static', 'esri.js'), 'utf8');
const footprints = fs.readFileSync(path.join(__dirname, '..', 'static', 'scene-footprints.js'), 'utf8');
const thumbnails = fs.readFileSync(path.join(__dirname, '..', 'static', 'scene-thumbnails.js'), 'utf8');
const base = {center_lon:105, center_lat:12, width_m:8000, height_m:2000, rotation_deg:30};
const plain = value => JSON.parse(JSON.stringify(value));
function close(a,b,tolerance=1e-8) { assert.ok(Math.abs(a-b) < tolerance, `${a} != ${b}`); }

test('copy footprint preserves a rotated rectangle and detaches its coordinates', () => {
  const footprint = ROI.geometry(base), before = plain(footprint);
  const copied = ROI.fromFootprint(footprint);
  for (const key of ROI.fields) close(copied[key],base[key]);
  assert.deepEqual(footprint,before);
  footprint.coordinates[0][0][0] = 0;
  close(copied.center_lon,base.center_lon);
});

test('copy contains every densified or sheared footprint vertex without discarding rotation', () => {
  const corners = ROI.geometry(base).coordinates[0];
  const ring = corners.slice(0,4).flatMap((p,i) => Array.from({length:32}, (_,j) => {
    const q = corners[i+1], t = j/32;
    return [p[0]*(1-t)+q[0]*t + 0.002*Math.sin(Math.PI*t),p[1]*(1-t)+q[1]*t];
  }));
  ring.push([...ring[0]]);
  const copied = ROI.fromFootprint({type:'Polygon',coordinates:[ring]});
  assert.ok(copied.rotation_deg > 1 && copied.rotation_deg < 89);
  for (const [lon,lat] of ring) {
    const [x,y] = ROI.local(copied,lon,lat);
    assert.ok(Math.abs(x) <= copied.width_m/2 + 1e-6);
    assert.ok(Math.abs(y) <= copied.height_m/2 + 1e-6);
  }
});

test('copy rejects missing, invalid, degenerate and oversized footprints', () => {
  for (const footprint of [null, {type:'Point',coordinates:[105,12]},
    {type:'Polygon',coordinates:[[[105,12],[NaN,12],[105,13],[105,12]]]},
    {type:'Polygon',coordinates:[[[105,12],[105,12],[105,12],[105,12]]]},
    {type:'Polygon',coordinates:[[[105,12],[107,12],[107,14],[105,14],[105,12]]]}]) {
    assert.throws(() => ROI.fromFootprint(footprint));
  }
});

test('copy accepts the 90 km boundary without accepting genuinely larger frames', () => {
  for (const rotation_deg of [0,10,30,90,180,270,359]) {
    for (const sizes of [{width_m:90000,height_m:2000},{width_m:2000,height_m:90000}]) {
      const rect = {...base,...sizes,rotation_deg};
      const copied = ROI.fromFootprint(ROI.geometry(rect));
      close(copied.width_m,sizes.width_m,1e-6);
      close(copied.height_m,sizes.height_m,1e-6);
    }
  }
  assert.throws(() => ROI.fromFootprint(ROI.geometry({...base,width_m:90000.01})));
});

class Element {
  constructor(id = '') {
    this.id = id; this.value = ''; this.checked = false; this.hidden = false; this.disabled = false;
    this.style = {}; this.dataset = {}; this.children = []; this.listeners = {}; this.textContent = '';
    this.classList = {toggle() {}, add() {}, remove() {}};
  }
  addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); }
  removeEventListener(type, callback) { this.listeners[type] = (this.listeners[type] || []).filter(fn => fn !== callback); }
  async fire(type, extra = {}) {
    const event = {target:this, type, preventDefault() {}, stopImmediatePropagation() {}, ...extra};
    for (const fn of this.listeners[type] || []) await fn(event);
    await new Promise(setImmediate);
  }
  dispatchEvent(event) { this.fire(event.type); return true; }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  add(child) { this.children.push(child); }
  closest() { return new Element(); }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  querySelectorAll() { return []; }
  set innerHTML(value) { this.children = []; this._html = value; }
  get innerHTML() { return this._html || ''; }
}
function fixture(fetchHandler = async () => response({})) {
  const elements = new Map(), requests = [], fits = [], visible = new Set();
  const mapEvents = new Map();
  const el = id => { if (!elements.has(id)) elements.set(id,new Element(id)); return elements.get(id); };
  for (const match of html.matchAll(/id="([^"]+)"[^>]*>/g)) {
    const element = el(match[1]);
    element.value = (match[0].match(/\bvalue="([^"]*)"/) || [,''])[1];
    element.checked = /\bchecked\b/.test(match[0]);
  }
  el('selection_mode').value = 'point'; el('dataset').value = 'sentinel2';
  el('esriMode').value = 'point'; el('s2_source').value = 'cdse'; el('slc_mode').value = 'scenes';
  const inputIds = [...html.matchAll(/<(?:input|select)\b[^>]*id="([^"]+)"/g)].map(match => match[1]);
  const doc = Object.assign(new Element(), {body:new Element(), getElementById:el, querySelectorAll:selector => inputIds.filter(id => !selector.includes(':not(#time_series_enabled)') || id !== 'time_series_enabled').map(el), createElement:() => new Element(), activeElement:null});
  const container = new Element(); container.ownerDocument = doc;
  container.setPointerCapture = id => { container.captured = id; };
  container.hasPointerCapture = id => container.captured === id;
  container.releasePointerCapture = () => { container.captured = null; };
  const map = {getContainer:() => container, createPane:() => new Element(), setView() { return this; },
    on(event, handler) { mapEvents.set(event, handler); }, off() {},
    fire(event, value) { mapEvents.get(event)?.(value); },
    fitBounds:bounds => fits.push(bounds), hasLayer:layer => visible.has(layer), removeLayer:layer => visible.delete(layer),
    mouseEventToLatLng:event => event.latlng, getCenter:() => ({lat:12,lng:105}),
    latLngToContainerPoint:([lat,lng]) => ({x:lng*100,y:-lat*100}),
    containerPointToLatLng:([x,y]) => ({lat:-y/100,lng:x/100})};
  for (const key of ['dragging','doubleClickZoom','scrollWheelZoom','boxZoom','keyboard','touchZoom']) {
    map[key] = {state:key !== 'scrollWheelZoom', enabled() { return this.state; }, enable() { this.state = true; }, disable() { this.state = false; }};
  }
  function layer() { return {children:[], eachLayer() {}, addTo(target) { if (target.children) target.children.push(this); else visible.add(this); return this; }, clearLayers() { this.children = []; }, getElement:() => ({dataset:{},style:{}}), getBounds:() => [], setLatLng() {}, bindTooltip() {}, on() {}, bringToFront() {}}; }
  const L = {map:() => map, tileLayer:layer, layerGroup:layer, featureGroup:layer, polygon:layer, polyline:layer, marker:layer, divIcon:x => x,
    geoJSON:layer, control:{layers:() => ({addTo() { return this; }, addOverlay() {}})}, DomEvent:{stopPropagation() {}}};
  const context = vm.createContext({document:doc, window:{addEventListener() {}}, L, RectangleROI:ROI, console,
    fetch:async (url, options = {}) => {
      if (String(url).startsWith('/api/admin/')) return response(url.includes('geojson') ? {type:'FeatureCollection',features:[]} : {provinces:[],communes:[]});
      requests.push({url,options,body:options.body ? JSON.parse(options.body) : undefined});
      return fetchHandler(url,options);
    }, localStorage:{getItem:() => null,setItem() {},removeItem() {}}, Event:class {constructor(type) {this.type = type;}},
    AbortController, URL, URLSearchParams, encodeURIComponent, Option:class {},
    performance:{now:() => 100}, location:{origin:'http://localhost'},
    setTimeout:() => 1, clearTimeout() {}, requestAnimationFrame:fn => { fn(); return 1; }, cancelAnimationFrame() {}});
  vm.runInContext(footprints,context);
  vm.runInContext(thumbnails,context);
  vm.runInContext(inline,context);
  const run = code => vm.runInContext(code,context);
  return {context,run,el,map,container,requests,fits,visible,
    editor:run('rectangleEditor'), async rectangle(rect=base) {
      el('selection_mode').value = 'rectangle'; await el('selection_mode').fire('change');
      run('rectangleEditor').cancel(); run('rectangleEditor').set(rect);
    }, loadEsri() { vm.runInContext(esri,context); }};
}
function response(data,ok=true) { return {ok, headers:{get:() => ''}, json:async () => data}; }
function scene() { return {scene_id:'scene',dataset:'sentinel2',date:'2026-10-01',cloud_pct:1,scale_m:10,bands:['B02'],selection_mode:'rectangle',roi_geometry:ROI.geometry(base),download_url:'/download?snapshot=1'}; }
function pointer(f,type,id,latlng,handle) {
  return f.container.fire(type,{pointerId:id,button:0,latlng,target:{closest:selector => selector === '[data-roi-handle]' && handle ? {dataset:{roiHandle:handle}} : null}});
}

test('geometry matches backend clockwise non-square local-metre formula', () => {
  const geometry = ROI.geometry(base), [lon,lat] = geometry.coordinates[0][0];
  const a = Math.PI/6, x=-4000,y=-1000;
  close(lon,105+(x*Math.cos(a)+y*Math.sin(a))/(111320*Math.cos(12*Math.PI/180)));
  close(lat,12+(-x*Math.sin(a)+y*Math.cos(a))/111320);
  assert.deepEqual(geometry.coordinates[0][0],geometry.coordinates[0][4]);
  const [lx,ly] = ROI.local(base,lon,lat); close(lx,x); close(ly,y);
  const box = ROI.bbox(base);
  assert.ok(geometry.coordinates[0].every(([x,y]) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]));
});
test('0 and 360 agree; 90 degree rotation does not square the ROI', () => {
  assert.deepEqual(ROI.geometry({...base,rotation_deg:0}),ROI.geometry({...base,rotation_deg:360}));
  const box = ROI.bbox({...base,rotation_deg:90});
  close((box[2]-box[0])*111320*Math.cos(base.center_lat*Math.PI/180),base.height_m);
  close((box[3]-box[1])*111320,base.width_m);
});
test('reject invalid, blank, excessive, dateline and polar rectangles', () => {
  for (const changes of [{width_m:0},{height_m:-1},{width_m:90001},{rotation_deg:361},{rotation_deg:-1},
    {center_lon:NaN},{center_lat:Infinity},{center_lon:''},{center_lon:181},{center_lat:86},{center_lon:179.999},{center_lat:85.051}]) {
    assert.ok(ROI.validate({...base,...changes}),JSON.stringify(changes));
    assert.throws(() => ROI.snapshot({...base,...changes}));
  }
  assert.equal(ROI.validate({...base,width_m:90000,height_m:90000}), '');
});
test('draw, translate, symmetric corner/edge resize and rotate are deterministic', () => {
  const drawn = ROI.draw({lat:12,lng:105},{lat:12.01,lng:105.02});
  close(drawn.height_m,1113.2); assert.notEqual(drawn.width_m,drawn.height_m);
  const moved = ROI.edit(base,'move',{lng:105,lat:12},{lng:106,lat:13});
  assert.equal(moved.center_lon,106); assert.equal(moved.center_lat,13); assert.equal(moved.width_m,8000);
  const [lng,lat] = ROI.point(base,5000,1800);
  const corner = ROI.edit(base,'ne',{}, {lng,lat}); close(corner.width_m,10000); close(corner.height_m,3600);
  const edge = ROI.edit(base,'e',{}, {lng,lat}); close(edge.width_m,10000); assert.equal(edge.height_m,2000);
  const rotated = ROI.edit(base,'rotate',{}, {lng:105.1,lat:12}); close(rotated.rotation_deg,90);
});
test('flat request body/query preserve dimensions and reject mixed point/admin selections', () => {
  const input = {...base}, body = ROI.body({dataset:'sentinel2',lon:1,lat:2,radius_m:4,province_id:'a',commune_id:'b'},input);
  assert.deepEqual(body,{dataset:'sentinel2',selection_mode:'rectangle',...base});
  input.width_m=1; assert.equal(body.width_m,8000);
  const query = new URLSearchParams(ROI.query(base));
  for (const key of ROI.fields) assert.equal(Number(query.get(key)),base[key]);
  assert.ok(!query.has('radius_m'));
});
test('controller draws, restores only previously enabled map interactions, fits and clears', async () => {
  const f = fixture(); await f.rectangle();
  f.editor.arm(); assert.equal(f.map.dragging.enabled(),false);
  await pointer(f,'pointerdown',1,{lat:12,lng:105});
  await pointer(f,'pointermove',1,{lat:12.01,lng:105.02});
  await pointer(f,'pointerup',1,{lat:12.01,lng:105.02});
  close(f.editor.get().height_m,1113.2);
  assert.equal(f.map.dragging.enabled(),true); assert.equal(f.map.scrollWheelZoom.enabled(),false);
  await f.el('rectangleFit').fire('click'); assert.equal(f.fits.length,1);
  await f.el('rectangleClear').fire('click'); assert.throws(() => f.editor.get());
  assert.equal(f.editor.group.children.length,0);
});
test('pointer cancel rolls back editing, ignores other pointers and restores interaction state', async () => {
  const f = fixture(); await f.rectangle();
  await pointer(f,'pointerdown',7,{lat:12,lng:105},'move');
  await pointer(f,'pointermove',8,{lat:13,lng:106},'move'); assert.equal(f.editor.get().center_lon,105);
  await pointer(f,'pointermove',7,{lat:13,lng:106},'move'); assert.equal(f.editor.get().center_lon,106);
  await pointer(f,'pointercancel',7,{lat:13,lng:106},'move');
  assert.deepEqual(f.editor.get(),base); assert.equal(f.map.dragging.enabled(),true); assert.equal(f.map.scrollWheelZoom.enabled(),false);
});
test('mode switching cancels drawing/editing without losing rectangle and preserves admin layers', async () => {
  const f = fixture(); await f.rectangle(); const boundary = {}; f.visible.add(boundary);
  await pointer(f,'pointerdown',1,{lat:12,lng:105},'move');
  await pointer(f,'pointermove',1,{lat:12.1,lng:105.1},'move');
  f.el('selection_mode').value = 'point'; await f.el('selection_mode').fire('change');
  assert.equal(f.editor.active,false); assert.equal(f.map.dragging.enabled(),true); assert.deepEqual(f.editor.get(),base);
  assert.ok(f.visible.has(boundary));
  f.el('selection_mode').value='rectangle'; await f.el('selection_mode').fire('change');
  assert.equal(f.editor.active,true); assert.ok(f.editor.group.children.length >= 11);
});
test('invalid numeric edits suppress geometry and requests; 360 remains a valid input', async () => {
  const f = fixture(); await f.rectangle();
  f.el('rect_center_lon').value='181'; await f.el('rect_center_lon').fire('input');
  assert.throws(() => f.editor.get()); assert.equal(f.editor.group.children.length,0);
  await f.el('btnSearch').fire('click'); assert.equal(f.requests.length,0);
  f.editor.set({...base,rotation_deg:360}); assert.equal(f.editor.get().rotation_deg,360);
});
test('scene and S1 GEE requests contain rectangle only; response cannot replace handles', async () => {
  const f = fixture(async () => response(scene())); await f.rectangle();
  await f.el('btnSearch').fire('click');
  assert.equal(f.requests[0].url,'/api/scene');
  for (const key of ROI.fields) assert.equal(f.requests[0].body[key],base[key]);
  for (const key of ['lon','lat','radius_m','province_id','commune_id']) assert.ok(!(key in f.requests[0].body));
  assert.equal(f.el('result').style.display,'block'); assert.ok(f.editor.group.children.length >= 11);
  f.el('dataset').value='s1gee'; await f.el('dataset').fire('change'); await f.el('btnSearch').fire('click');
  assert.equal(f.requests[1].url,'/api/s1gee/scene'); assert.equal(f.requests[1].body.height_m,2000);
  assert.equal(f.requests[1].body.group_by_orbit,true);
  assert.equal(f.requests[1].body.list_scenes,true);
  assert.ok(!('radius_m' in f.requests[1].body));
});

test('point and rectangle selections from a repeated map world use canonical longitude', async () => {
  const f = fixture();
  f.map.fire('click', {latlng:{lat:10.8165,lng:466.6736}});
  assert.equal(f.el('lon').value, '106.67360');
  assert.equal(f.el('lat').value, '10.81650');
  await f.rectangle();
  f.editor.arm();
  await pointer(f,'pointerdown',1,{lat:12,lng:465});
  await pointer(f,'pointerup',1,{lat:12.01,lng:465.02});
  const drawn = f.editor.get();
  close(drawn.center_lon,105.01);
  close(drawn.width_m,ROI.draw({lat:12,lng:105},{lat:12.01,lng:105.02}).width_m,1e-6);
  const [lon,lat] = ROI.point(drawn,1000,0);
  const resized = ROI.edit(drawn,'e',{}, {lng:lon-360,lat});
  close(resized.width_m,2000,1e-6);
  const crossing = ROI.draw({lat:12,lng:179.99},{lat:12.01,lng:180.02});
  assert.match(ROI.validate(crossing), /đường đổi ngày/);
});

test('choosing any SAR scene within an orbit changes preview, source details and download together', async () => {
  const up = {...scene(), orbit_pass:'ASCENDING', scene_id:'up', coverage_pct:99.995,
    preview_url:'/up.png', download_url:'/download?orbit_pass=ASCENDING',
    full_scene_download_url:'/api/s1gee/download?extent=scene&scene_ids=up'};
  const down = {...up, orbit_pass:'DESCENDING', scene_id:'down', coverage_pct:69.01, composite:true, scene_count:2,
    preview_url:null, download_url:'/download?orbit_pass=DESCENDING'};
  const earlier = {...up, scene_id:'earlier', coverage_pct:94, preview_url:'/earlier.png',
    download_url:'/download?orbit_pass=ASCENDING&scene_ids=earlier',
    full_scene_download_url:'/api/s1gee/download?extent=scene&scene_ids=earlier'};
  const f = fixture(async () => response({results:[up, earlier, down]}));
  await f.rectangle();
  f.el('dataset').value='s1gee'; await f.el('dataset').fire('change'); await f.el('btnSearch').fire('click');
  const [options, details] = f.el('meta').children;
  const [upGroup, downGroup] = options.children;
  const [upTitle, first, other] = upGroup.children;
  const [downTitle, downRow] = downGroup.children;
  const ascending = first.children[0];
  const alternate = other.children[0];
  const descending = downRow.children[0];
  const selectedPanel = () => [first, other, downRow].flatMap(row => row.children).find(child => child.className === 'scene-inline-details');
  assert.ok(selectedPanel(), 'the selected scene must own its preview and download controls');
  assert.ok(selectedPanel().children.includes(f.el('preview')));
  assert.ok(first.children.includes(selectedPanel()));
  assert.match(upTitle.textContent, /ASCENDING.*2/);
  assert.match(downTitle.textContent, /DESCENDING.*1/);
  assert.match(descending.textContent, /69\.01%/);
  assert.equal(f.el('preview').src, '/up.png');
  const fullLink = () => details.children.find(child => child.href?.includes('extent=scene'));
  assert.equal(fullLink().href, up.full_scene_download_url);
  await alternate.fire('click');
  assert.ok(other.children.includes(selectedPanel()));
  assert.equal(f.el('dl').href, earlier.download_url);
  assert.equal(f.el('preview').src, '/earlier.png');
  assert.equal(fullLink().href, earlier.full_scene_download_url);
  await descending.fire('click');
  assert.ok(downRow.children.includes(selectedPanel()));
  assert.equal(descending['aria-pressed'], 'true');
  assert.equal(ascending['aria-pressed'], 'false');
  assert.equal(f.el('dl').href, down.download_url);
  assert.equal(f.el('preview').src, undefined);
  assert.equal(fullLink(), undefined);
  assert.match(details.children[0].textContent, /^down/);
});

test('optical point and rectangle merge requests explicitly select RAW', async () => {
  const f = fixture();
  f.el('merge_scenes').checked = true;
  let body = f.run("opticalSceneBody('point', '', '', 105, 12)");
  assert.equal(body.composite_method, 'raw');
  await f.rectangle();
  body = f.run("opticalSceneBody('rectangle', '', '', null, null)");
  assert.equal(body.composite_method, 'raw');
});
test('old in-flight scene response cannot restore results after a rectangle edit', async () => {
  let resolve; const f = fixture(() => new Promise(done => resolve=done)); await f.rectangle();
  const pending = f.el('btnSearch').fire('click');
  f.editor.set({...base,width_m:1000}); resolve(response(scene())); await pending;
  assert.equal(f.el('result').style.display,'none'); assert.equal(f.el('dl').href,undefined);
  assert.equal(f.el('searchTiming').textContent,'');
});
test('rectangle catalogue searches use envelope endpoint, retain cloud controls and immutable crop links', async () => {
  let saved;
  const f = fixture(async (_url,options) => {
    saved = JSON.parse(options.body);
    return response({search_id:'catalog1',total:1,offset:0,parameters:{...saved,rectangle:{...base}},scenes:[{id:'product',name:'name',cloud_pct:2,download_url:'/snapshot/download'}]});
  });
  await f.rectangle(); f.el('dataset').value='s2aws'; await f.el('dataset').fire('change');
  await f.el('btnSearch').fire('click');
  assert.equal(f.requests[0].url,'/api/scene-catalog'); assert.equal(saved.source,'aws'); assert.equal(saved.cloud_min,0); assert.equal(saved.cloud_max,100);
  assert.equal(saved.width_m,8000); assert.ok(!('radius_m' in saved));
  const row = f.el('sceneCatalogRows').children[0];
  const crop = row.children[1].children.find(child => String(child.href).startsWith('/api/s2/aws/download?'));
  const original = crop.href; assert.equal(new URL(crop.href,'http://localhost').searchParams.get('height_m'),'2000');
  f.editor.set({...base,height_m:5000}); assert.equal(crop.href,original); assert.equal(f.el('sceneCatalogResults').hidden,true);
  f.el('least_cloud_enabled').checked=false; f.el('cloud_min').value='12'; f.el('cloud_max').value='48';
  await f.el('btnSearch').fire('click'); assert.equal(saved.cloud_min,12); assert.equal(saved.cloud_max,48);
});
test('catalogue explains when result metadata predates footprint support', () => {
  const f = fixture();
  f.context.cataloguePage = {
    search_id: 'old-search', offset: 0, total: 1,
    parameters: {source: 'gee', dataset: 'sentinel2', selection_mode: 'point', cloud_min: 0, cloud_max: 100},
    scenes: [{asset_id: 'scene', cloud_pct: 20}],
  };
  f.run('renderSceneCatalog(cataloguePage)');
  assert.match(f.el('sceneCatalogFootprintSummary').textContent, /backend.*tìm lại/i);

  f.context.cataloguePage.scenes[0].footprint = null;
  f.run('renderSceneCatalog(cataloguePage)');
  assert.match(f.el('sceneCatalogFootprintSummary').textContent, /nguồn dữ liệu/i);
});
test('catalogue rows lazily load only thumbnail URLs for their own snapshot position', () => {
  const f = fixture();
  f.context.cataloguePage = {
    search_id: 'search', offset: 2, total: 4,
    parameters: {source: 'gee', dataset: 'sentinel2', selection_mode: 'point', cloud_min: 0, cloud_max: 100},
    scenes: [
      {asset_id: 'one', thumbnail_url: '/api/scene-catalog/search/thumbnail/2'},
      {asset_id: 'two', thumbnail_url: '/api/scene-catalog/search/thumbnail/2'},
    ],
  };
  f.run('renderSceneCatalog(cataloguePage)');
  const [first, second] = f.el('sceneCatalogRows').children;
  const thumbnail = first.children[0].children.find(node => node.className === 'scene-catalog-thumbnail');
  assert.ok(thumbnail);
  assert.equal(thumbnail.children[0].loading, 'lazy');
  assert.equal(thumbnail.children[0].src, '/api/scene-catalog/search/thumbnail/2');
  assert.equal(second.children[0].children[0].children.length, 0);
});

test('GEE catalogue offers both download extents for the correct page row', () => {
  const f = fixture();
  const url = '/api/scene-catalog/search/download/2';
  const scenes = [
    {asset_id:'correct', download_url:url, full_scene_download_url:url + '?extent=scene'},
    {asset_id:'other', download_url:url.replace('/2','/3'), full_scene_download_url:url + '?extent=scene'},
  ];
  f.context.cataloguePage = {search_id:'search', offset:2, total:4, scenes,
    parameters:{source:'gee', dataset:'sentinel2', selection_mode:'point', cloud_min:0, cloud_max:100}};
  f.run('renderSceneCatalog(cataloguePage)');
  const [correct, other] = f.el('sceneCatalogRows').children;
  assert.ok(correct.children[1].children.some(node => node.href === url && /ROI/.test(node.textContent)));
  assert.ok(correct.children[1].children.some(node => node.href === url + '?extent=scene' && /nguyên cảnh/i.test(node.textContent)));
  assert.ok(other.children[1].children.every(node => node.href !== url + '?extent=scene'));
});
test('time series rectangle body omits radius and survives page/download snapshot flow', async () => {
  const f = fixture(async url => response(url === '/api/timeseries/jobs'
    ? {status:'completed',job_id:'job',total:1,processed:1,succeeded:1,failed:0}
    : {search_id:'series',total:1,scenes:[{asset_id:'asset',date:'2026-10-01'}],parameters:{rectangle:base}}));
  await f.rectangle(); f.el('time_series_enabled').checked=true; await f.el('time_series_enabled').fire('change');
  await f.el('btnSearch').fire('click');
  assert.equal(f.requests[0].url,'/api/timeseries/search'); assert.equal(f.requests[0].body.width_m,8000); assert.ok(!('radius_m' in f.requests[0].body));
  await f.el('timeSeriesDownload').fire('click'); assert.equal(f.el('timeSeriesZip').href,'/api/timeseries/jobs/job/download');
  f.editor.set({...base,rotation_deg:90}); assert.equal(f.el('timeSeriesZip').hidden,true);
});
test('unsupported rectangle S1/SLC pairs/S3 searches never silently send point requests', async () => {
  const f = fixture(); await f.rectangle();
  for (const dataset of ['s1','s1slc','s3']) {
    f.el('dataset').value=dataset; f.el('slc_mode').value='pairs'; await f.el('dataset').fire('change');
    await f.el('btnSearch').fire('click'); assert.match(f.el('status').textContent,/chưa hỗ trợ/);
  }
  assert.equal(f.requests.length,0);
});
test('known GRD IDs create rectangle crop/mosaic snapshot links and reject invalid IDs', async () => {
  const f = fixture(); await f.rectangle(); f.el('dataset').value='s1'; await f.el('dataset').fire('change');
  const id='01234567-89ab-cdef-0123-456789abcdef'; f.el('rectangleGrdIds').value=id;
  await f.el('rectangleGrdCrop').fire('click');
  const link=f.el('rectangleGrdDownload'); assert.match(link.href,/^\/api\/s1\/crop\?/); assert.equal(new URL(link.href,'http://localhost').searchParams.get('width_m'),'8000');
  f.el('rectangleGrdIds').value=id+','+id; await f.el('rectangleGrdCrop').fire('click'); assert.match(link.href,/crop-mosaic/);
  const saved=link.href; f.editor.set({...base,width_m:1000}); assert.equal(link.href,saved); assert.equal(link.hidden,true);
  f.el('rectangleGrdIds').value='bad'; await f.el('rectangleGrdCrop').fire('click'); assert.match(f.el('status').textContent,/UUID/);
});
test('Esri submits rectangle snapshot, switches modes and labels persisted job dimensions', async () => {
  const f = fixture(async (_url,options) => response({status:'completed',job_id:'esri1',request:JSON.parse(options.body)}));
  f.loadEsri(); f.el('esriMode').value='rectangle'; await f.el('esriMode').fire('change'); f.editor.set(base);
  await f.el('esriStart').fire('click');
  assert.equal(f.requests[0].url,'/api/esri/jobs'); assert.deepEqual(f.requests[0].body,{zoom:18,workers:4,max_tiles:4000,selection_mode:'rectangle',...base});
  assert.match(f.el('esriStatus').textContent,/8000 × 2000/);
  const href=f.el('esriDownload').href; f.editor.set({...base,width_m:9000}); assert.equal(f.el('esriDownload').href,href);
  f.el('selection_mode').value='point'; await f.el('selection_mode').fire('change'); assert.equal(f.el('esriMode').value,'point');
});
test('CDSE rectangle catalogue offers band crop and explicitly uncropped ZIP without point fields', async () => {
  const f = fixture(async (_url,options) => {
    const body=JSON.parse(options.body);
    return response({search_id:'cdse',total:1,offset:0,parameters:{...body,rectangle:base},scenes:[{id:'id',name:'scene',cloud_pct:12,download_url:'/snapshot/cdse'}]});
  });
  await f.rectangle(); f.el('dataset').value='s2'; f.el('s2_source').value='cdse'; await f.el('dataset').fire('change');
  await f.el('btnSearch').fire('click');
  const children=f.el('sceneCatalogRows').children[0].children[1].children;
  const bands=children.find(child => String(child.href).startsWith('/api/s2/bands?'));
  const query=new URL(bands.href,'http://localhost').searchParams;
  assert.equal(query.get('selection_mode'),'rectangle'); assert.equal(query.get('action'),'download');
  assert.equal(query.get('width_m'),'8000'); assert.ok(!query.has('lon')); assert.ok(!query.has('radius_m'));
  const raw=children.find(child => String(child.href).startsWith('/api/s2/download?'));
  assert.match(raw.textContent,/không cắt ROI/); assert.ok(!raw.href.includes('selection_mode'));
});
test('stale failures and catalogue responses do not overwrite edited ROI UI', async () => {
  let reject,resolve;
  const f=fixture(() => new Promise((_resolve,_reject) => {reject=_reject;resolve=_resolve;}));
  await f.rectangle(); const pending=f.el('btnSearch').fire('click');
  f.editor.set({...base,rotation_deg:45}); f.el('status').textContent='current'; reject(new Error('old request failed')); await pending;
  assert.equal(f.el('status').textContent,'current'); assert.equal(f.el('result').style.display,'none');
  f.el('dataset').value='s2aws'; await f.el('dataset').fire('change');
  const listing=f.el('btnSearch').fire('click'); f.editor.set({...base,height_m:4000});
  resolve(response({total:1,offset:0,parameters:{cloud_min:0,cloud_max:100},scenes:[]})); await listing;
  assert.equal(f.el('sceneCatalogResults').hidden,true);
});
test('blank initial numeric form can be completed without drawing, with default zero rotation', async () => {
  const f=fixture(); f.el('selection_mode').value='rectangle'; await f.el('selection_mode').fire('change');
  for (const [key,value] of Object.entries({...base,rotation_deg:0})) {
    f.el('rect_'+key).value=String(value); await f.el('rect_'+key).fire('input');
  }
  assert.deepEqual(f.editor.get(),{...base,rotation_deg:0}); assert.equal(f.map.dragging.enabled(),true);
});
test('resize and rotate gestures support cancellation, pointer capture loss and keyboard Escape', async () => {
  const f=fixture(); await f.rectangle();
  const [lng,lat]=ROI.point(base,7000,3000);
  await pointer(f,'pointerdown',2,{lat:12,lng:105},'ne'); await pointer(f,'pointermove',2,{lat,lng},'ne');
  close(f.editor.get().width_m,14000); close(f.editor.get().height_m,6000);
  await pointer(f,'pointerup',2,{lat,lng},'ne');
  await pointer(f,'pointerdown',3,{lat:12,lng:105},'rotate');
  await pointer(f,'pointermove',3,{lat:12,lng:105.1},'rotate'); close(f.editor.get().rotation_deg,90);
  await pointer(f,'lostpointercapture',3,{lat:12,lng:105.1},'rotate'); close(f.editor.get().rotation_deg,30);
  assert.equal(f.map.dragging.enabled(),true);
  f.editor.arm(); await f.container.ownerDocument.fire('keydown',{key:'Escape'});
  assert.equal(f.editor.armed,false); assert.equal(f.map.dragging.enabled(),true);
  f.editor.arm(); f.container.ownerDocument.hidden=true; await f.container.ownerDocument.fire('visibilitychange');
  assert.equal(f.editor.armed,false); assert.equal(f.map.scrollWheelZoom.enabled(),false);
});
test('point and administrative request shapes remain unchanged when switching away from rectangle', async () => {
  const f=fixture(); await f.rectangle();
  f.el('selection_mode').value='point'; f.el('lon').value='105'; f.el('lat').value='12'; await f.el('selection_mode').fire('change');
  let body=f.run("opticalSceneBody('point', '', '', 105, 12)");
  assert.equal(body.lon,105); assert.equal(body.radius_m,2000); assert.ok(!('width_m' in body));
  f.el('rotation_deg').value='30'; f.el('selection_mode').value='province'; await f.el('selection_mode').fire('change');
  body=f.run("opticalSceneBody('province', 'VN', '', null, null)");
  assert.equal(body.province_id,'VN'); assert.equal(body.rotation_deg,0); assert.ok(!('width_m' in body));
  f.el('selection_mode').value='commune'; f.el('commune_id').value=''; await f.el('selection_mode').fire('change');
  body=f.run("opticalSceneBody('commune', '', '001', null, null)");
  assert.equal(body.commune_id,'001'); assert.equal(body.rotation_deg,0); assert.ok(!('width_m' in body));
});
test('Esri invalid rectangle cannot create a job and explicit bbox remains a separate mode', async () => {
  const f=fixture(); f.loadEsri(); await f.rectangle({...base,center_lon:180});
  await f.el('esriStart').fire('click'); assert.equal(f.requests.length,0); assert.match(f.el('esriStatus').textContent,/ROI/);
  f.el('esriMode').value='bbox'; await f.el('esriMode').fire('change');
  for (const [key,value] of Object.entries({esriWest:104,esriSouth:11,esriEast:106,esriNorth:13})) f.el(key).value=String(value);
  await f.el('esriStart').fire('click');
  assert.deepEqual(f.requests[0].body.bbox,[104,11,106,13]); assert.ok(!('width_m' in f.requests[0].body));
});
test('destroy cancels pending gesture, restores map and removes all controller listeners', async () => {
  const f=fixture(); await f.rectangle(); f.editor.arm();
  await pointer(f,'pointerdown',1,{lat:12,lng:105}); await pointer(f,'pointermove',1,{lat:12.01,lng:105.01});
  f.editor.destroy(); assert.equal(f.map.dragging.enabled(),true); assert.equal(f.map.scrollWheelZoom.enabled(),false);
  assert.equal(f.visible.has(f.editor.group),false); assert.equal(f.container.listeners.pointerdown.length,0);
  assert.deepEqual(f.editor.get(),base);
});
test('drawing leaves Leaflet controls usable and ignores non-primary/right pointer events', async () => {
  const f=fixture(); await f.rectangle(); f.editor.arm();
  await f.container.fire('pointerdown',{pointerId:2,button:0,latlng:{lat:12,lng:105},target:{closest:selector => selector === '.leaflet-control' ? {} : null}});
  assert.equal(f.editor.gesture,null);
  await f.container.fire('pointerdown',{pointerId:3,button:2,latlng:{lat:12,lng:105}}); assert.equal(f.editor.gesture,null);
  await f.container.fire('pointerdown',{pointerId:4,button:0,isPrimary:false,latlng:{lat:12,lng:105}}); assert.equal(f.editor.gesture,null);
  f.editor.cancel();
});
test('whole ZIP links explicitly disclose no ROI crop and no new CDN/package dependency is added', () => {
  assert.ok(!/textContent = '(?:Tải ZIP|S3|Tải SLC ZIP)'/.test(html));
  assert.match(html,/ZIP nguyên sản phẩm \(không cắt ROI\)/);
  assert.match(html,/src="\/rectangle.js/);
  assert.ok(!fs.readFileSync(path.join(__dirname,'..','static','rectangle.js'),'utf8').includes('https://'));
});

test('RAW color balance defaults on in HTML and follows point/rectangle/admin/vector requests', async () => {
  assert.match(html, /id="color_balance"[^>]*checked/);
  const f = fixture();
  f.el('color_balance').checked = true; f.el('merge_scenes').checked = true;
  f.el('composite_method').value = 'raw';
  assert.equal(f.run("opticalSceneBody('point', null, null, 105, 12)").color_balance, true);
  await f.rectangle();
  assert.equal(f.run("opticalSceneBody('rectangle', null, null, null, null)").color_balance, true);
  for (const mode of ['province', 'commune']) {
    f.el('selection_mode').value = mode;
    assert.equal(f.run(`opticalSceneBody('${mode}', 'VN01', '001', null, null)`).color_balance, true);
  }
  f.run("window.VectorLayers = {request:() => ({selection_mode:'vector',vector_roi_id:'roi'})}");
  f.el('selection_mode').value = 'vector';
  assert.equal(f.run("opticalSceneBody('vector')").color_balance, true);
});

test('color balance is excluded from unmerged, non-RAW, SAR and time-series requests', () => {
  const f = fixture(); f.el('color_balance').checked = true;
  const body = () => f.run("opticalSceneBody($('selection_mode').value, 'VN01', '001', 105, 12)");
  assert.equal(body().color_balance, undefined);
  f.el('selection_mode').value = 'province'; f.el('composite_method').value = 'median';
  assert.equal(body().color_balance, undefined);
  f.el('composite_method').value = 'raw'; f.el('dataset').value = 's1gee';
  assert.equal(body().color_balance, undefined);
  f.el('dataset').value = 'sentinel2'; f.el('time_series_enabled').checked = true;
  assert.equal(body().color_balance, undefined);
});

test('changing color balance invalidates the displayed result and updates visibility', async () => {
  const f = fixture(); f.el('merge_scenes').checked = true;
  f.el('result').style.display = ''; f.el('color_balance').checked = false;
  await f.el('color_balance').fire('change');
  assert.equal(f.el('result').style.display, 'none');
  assert.equal(f.el('colorBalanceSelection').hidden, false);
  f.el('merge_scenes').checked = false; await f.el('merge_scenes').fire('change');
  assert.equal(f.el('colorBalanceSelection').hidden, true);
});

test('color balance status reports partial/skipped calibration and its reason', () => {
  const f = fixture();
  const text = f.run(`colorBalanceSummary({scenes:[{status:'reference'}, {status:'applied'},
    {status:'skipped',reason:'insufficient_overlap'}, {status:'partial',bands:{B2:{status:'skipped',reason:'flat_overlap'}}}]})`);
  assert.match(text, /RAW \+ cân bằng màu/);
  assert.match(text, /chồng lấp/);
  assert.match(text, /từng băng/);
});

test('coherent RAW and stable mosaics carry independent grouping and cloud-mask choices', async () => {
  const f=fixture(); f.el('merge_scenes').checked=true;
  f.el('scene_grouping').value='near_date'; f.el('max_scene_span_days').value='3';
  f.el('composite_method').value='mosaic'; f.el('mosaic_mask_clouds').value='false';
  let body=f.run("opticalSceneBody('point',null,null,105,12)");
  assert.equal(body.composite_method,'mosaic'); assert.equal(body.scene_grouping,'near_date');
  assert.equal(body.max_scene_span_days,3); assert.equal(body.mosaic_mask_clouds,false);
  assert.equal(body.color_balance,undefined);
  await f.rectangle();
  body=f.run("opticalSceneBody('rectangle',null,null,null,null)");
  assert.equal(body.mosaic_mask_clouds,false);
  f.el('composite_method').value='raw'; f.el('color_balance').checked=true;
  body=f.run("opticalSceneBody('rectangle',null,null,null,null)");
  assert.equal(body.color_balance,true); assert.equal(body.scene_grouping,'near_date');
  assert.equal(body.mosaic_mask_clouds,undefined);
});

test('mosaic options disappear for time series, single scenes and unrelated composites', () => {
  const f=fixture(); f.el('scene_grouping').value='near_date'; f.el('max_scene_span_days').value='3';
  assert.deepEqual(plain(f.run("mosaicOptionsRequest('point')")),{});
  f.el('merge_scenes').checked=true; f.el('composite_method').value='mosaic';
  f.el('time_series_enabled').checked=true;
  assert.deepEqual(plain(f.run("mosaicOptionsRequest('point')")),{});
  f.el('time_series_enabled').checked=false; f.el('composite_method').value='median';
  assert.deepEqual(plain(f.run("mosaicOptionsRequest('province')")),{});
});

test('group/day/mask changes invalidate old results and update visible controls', async () => {
  const f=fixture(); f.el('merge_scenes').checked=true; f.el('composite_method').value='mosaic';
  f.el('scene_grouping').value='near_date';
  for (const id of ['scene_grouping','max_scene_span_days','mosaic_mask_clouds']) {
    f.el('result').style.display='block'; await f.el(id).fire('change');
    assert.equal(f.el('result').style.display,'none');
  }
  assert.equal(f.el('mosaicMaskSelection').hidden,false);
  assert.equal(f.el('sceneGroupingSelection').hidden,false);
  assert.equal(f.el('colorBalanceSelection').hidden,true);
});
