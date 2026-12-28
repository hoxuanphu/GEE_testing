const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/source-choices.js', 'utf8');

function fixture() {
  const byId = new Map();

  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.listeners = {};
      this.dataset = {};
      this.hidden = false;
      this.parentElement = null;
      this.classList = {
        set: new Set(),
        add(...names) { names.forEach(n => this.set.add(n)); },
        contains(name) { return this.set.has(name); },
      };
      this._value = '';
      this.textContent = '';
    }
    get firstElementChild() { return this.children[0] || null; }
    get options() { return this.children.flatMap(c => c.tagName === 'OPTGROUP' ? c.children : c.tagName === 'OPTION' ? [c] : []); }
    get selectedOptions() {
      const opts = this.options;
      return [opts.find(o => o.value === this._value) || opts[0]].filter(Boolean);
    }
    get value() {
      if (this.tagName === 'SELECT' && !this._value) return this.options[0]?.value || '';
      return this._value;
    }
    set value(v) { this._value = String(v); }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') continue;
        n.parentElement = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    before(...nodes) {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      for (const n of nodes) n.parentElement = this.parentElement;
      this.parentElement.children.splice(idx, 0, ...nodes);
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (selector.startsWith('.') && cur.classList.contains(selector.slice(1))) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = node => {
        for (const c of node.children) {
          if (c.tagName === selector.toUpperCase()) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatchEvent(event) {
      const payload = event.target ? event : {type: event.type, bubbles: Boolean(event.bubbles), target: this};
      for (const fn of this.listeners[payload.type] || []) fn(payload);
      if (payload.bubbles && this.parentElement) this.parentElement.dispatchEvent(payload);
    }
  }

  function el(tag, id, attrs = {}) {
    const node = new Element(tag);
    if (id) { node.id = id; byId.set(id, node); }
    Object.assign(node, attrs);
    return node;
  }

  const panel = el('section');
  panel.classList.add('workspace-group');
  const datasetBlock = el('div');
  const datasetLabel = el('label');
  const dataset = el('select', 'dataset');
  dataset.labels = [datasetLabel];
  datasetBlock.append(datasetLabel, dataset);
  panel.append(datasetBlock);

  const groups = [
    ['optical', 'Quang học', [
      ['sentinel2', 'Sentinel-2 GEE (10 m)'],
      ['landsat', 'Landsat 8/9 SR (30 m)'],
      ['nicfi', 'Planet NICFI (4.77 m)'],
      ['s2', 'Sentinel-2 L2A CDSE'],
      ['s2aws', 'Sentinel-2 L2A AWS'],
      ['s3', 'Sentinel-3 CDSE'],
    ]],
    ['sar', 'Radar (SAR)', [
      ['s1gee', 'Sentinel-1 SAR GEE'],
      ['s1', 'Sentinel-1 GRD CDSE'],
      ['s1slc', 'Sentinel-1 SLC CDSE'],
      ['s1ocn', 'Sentinel-1 OCN CDSE'],
      ['s1raw', 'Sentinel-1 IW RAW Level-0 CDSE'],
      ['iceye', 'ICEYE Open Data'],
      ['umbra', 'Umbra Open Data'],
    ]],
    ['environment', 'Lớp phủ và khí quyển', [
      ['dynamic_world', 'Dynamic World'],
      ['s5p', 'Sentinel-5P OFFL'],
    ]],
    ['elevation', 'Độ cao (DEM)', [
      ['dem_alos', 'ALOS'],
      ['dem_srtm', 'SRTM'],
      ['dem_copernicus', 'Copernicus'],
    ]],
  ];

  for (const [kind, title, opts] of groups) {
    const og = el('optgroup');
    og.dataset.kind = kind;
    og.dataset.title = title;
    for (const [value, text] of opts) {
      const opt = el('option');
      opt.value = value;
      opt.text = text;
      og.append(opt);
    }
    dataset.append(og);
  }
  dataset.value = 'sentinel2';

  el('div', 's2SourceSelection');
  el('select', 's2_source');

  for (const [id, opts] of [
    ['s2ProcessingLevel', [['l2a', 'L2A · SR'], ['l1c', 'L1C · TOA']]],
    ['mfPlatform', [['', 'Tất cả'], ['A', 'Sentinel-1A']]],
    ['slc_mode', [['scenes', 'Danh sách SLC'], ['pairs', 'Gợi ý cặp InSAR']]],
    ['s3_product_type', [['OL_2_LFR', 'OLCI Land']]],
    ['s5p_product', [['NO2', 'NO2'], ['AAI', 'Absorbing aerosol index']]],
    ['iceyeProduct', [['GRD', 'GRD (ảnh cường độ)']]],
    ['umbraProduct', [['GEC', 'GEC (GeoTIFF)']]],
  ]) {
    const wrap = el('div');
    const label = el('label');
    const select = el('select', id);
    select.labels = [label];
    for (const [value, text] of opts) {
      const opt = el('option');
      opt.value = value;
      opt.text = text;
      select.append(opt);
    }
    select.value = opts[0][0];
    wrap.append(label, select);
  }

  class MutationObserver { observe() {} }
  const document = {
    getElementById: id => byId.get(id),
    createElement: tag => new Element(tag),
  };
  const window = {};
  const context = {document, window, Event, MutationObserver};
  vm.createContext(context);
  vm.runInContext(source, context);

  const fieldset = name => panel.querySelectorAll('fieldset').find(f => f.dataset.choices === name);
  const pick = (name, value) => {
    const input = fieldset(name).querySelectorAll('input').find(i => i.value === value);
    assert.ok(input, `radio ${name}=${value} must exist`);
    input.checked = true;
    input.dispatchEvent({type: 'change', bubbles: true, target: input});
  };
  const values = name => fieldset(name).querySelectorAll('input').map(i => i.value);
  const checked = name => fieldset(name).querySelectorAll('input').find(i => i.checked)?.value;

  return {dataset, fieldset, pick, values, checked, api: window.SourceChoices, get: id => byId.get(id)};
}

test('Radar Sentinel-1 consolidates into one source card and reveals GEE, CDSE, S3 CDSE download options', () => {
  const f = fixture();
  f.pick('imageKind', 'sar');
  assert.deepEqual(f.values('imageSource'), ['sentinel1', 'iceye', 'umbra']);
  assert.equal(f.checked('imageSource'), 'sentinel1');
  assert.equal(f.fieldset('downloadSource').hidden, false);
  assert.deepEqual(f.values('downloadSource'), ['gee', 'cdse', 's3']);
  assert.equal(f.checked('downloadSource'), 'gee');
  assert.equal(f.dataset.value, 's1gee');
  assert.equal(f.fieldset('radarLevel').hidden, true);

  f.pick('downloadSource', 'cdse');
  assert.equal(f.dataset.value, 's1');
  assert.equal(f.api.getCdseTransport('sentinel1'), 'cdse');
  assert.equal(f.fieldset('radarLevel').hidden, false);
  assert.deepEqual(f.values('radarLevel'), ['s1', 's1slc', 's1ocn']);

  f.pick('radarLevel', 's1ocn');
  assert.equal(f.dataset.value, 's1ocn');

  f.pick('downloadSource', 's3');
  assert.equal(f.dataset.value, 's1ocn');
  assert.equal(f.api.getCdseTransport('sentinel1'), 's3');
  assert.deepEqual(f.values('radarLevel'), ['s1', 's1slc', 's1ocn', 's1raw']);

  f.pick('radarLevel', 's1raw');
  assert.equal(f.dataset.value, 's1raw');
  assert.equal(f.checked('downloadSource'), 's3');

  // Switching from S3 RAW back to CDSE falls back cleanly to last CDSE radar level (OCN) since RAW is S3-only.
  f.pick('downloadSource', 'cdse');
  assert.equal(f.dataset.value, 's1ocn');
  assert.equal(f.checked('radarLevel'), 's1ocn');

  // Non-Sentinel SAR sources hide the download source group.
  f.pick('imageSource', 'iceye');
  assert.equal(f.dataset.value, 'iceye');
  assert.equal(f.fieldset('downloadSource').hidden, true);
  assert.equal(f.fieldset('radarLevel').hidden, true);
});

test('Optical Sentinel-2 and Sentinel-3 expose download sources including S3 CDSE while Landsat/NICFI hide them', () => {
  const f = fixture();
  assert.deepEqual(f.values('imageSource'), ['sentinel2', 'landsat', 'nicfi', 's3']);
  assert.equal(f.fieldset('downloadSource').hidden, false);
  assert.deepEqual(f.values('downloadSource'), ['gee', 'cdse', 's3', 'aws']);
  assert.equal(f.checked('downloadSource'), 'gee');

  f.pick('downloadSource', 's3');
  assert.equal(f.dataset.value, 's2');
  assert.equal(f.get('s2_source').value, 'cdse');
  assert.equal(f.api.getCdseTransport('sentinel2'), 's3');

  f.pick('downloadSource', 'aws');
  assert.equal(f.dataset.value, 's2aws');
  assert.equal(f.get('s2_source').value, 'aws');

  f.pick('imageSource', 'landsat');
  assert.equal(f.fieldset('downloadSource').hidden, true);

  f.pick('imageSource', 's3');
  assert.equal(f.dataset.value, 's3');
  assert.equal(f.fieldset('downloadSource').hidden, false);
  assert.deepEqual(f.values('downloadSource'), ['cdse', 's3']);
  f.pick('downloadSource', 's3');
  assert.equal(f.api.getCdseTransport('s3'), 's3');
});

test('programmatic dataset change to s1raw synchronizes S3 CDSE download source and RAW level', () => {
  const f = fixture();
  f.dataset.value = 's1raw';
  f.dataset.dispatchEvent({type: 'change', bubbles: true});
  assert.equal(f.checked('imageKind'), 'sar');
  assert.equal(f.checked('imageSource'), 'sentinel1');
  assert.equal(f.checked('downloadSource'), 's3');
  assert.equal(f.checked('radarLevel'), 's1raw');
  assert.equal(f.api.getCdseTransport('sentinel1'), 's3');
});
