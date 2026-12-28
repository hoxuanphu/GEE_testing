(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const dataset = get('dataset');
  const categories = [...dataset.querySelectorAll('optgroup')];
  const panel = dataset.closest('.workspace-group');

  const radarIds = new Set(['s1', 's1slc', 's1ocn', 's1raw']);
  const familyOf = value => {
    if (value === 's1gee' || radarIds.has(value)) return 'sentinel1';
    if (value === 'sentinel2' || value === 's2' || value === 's2aws') return 'sentinel2';
    return value;
  };

  const sources = {
    sentinel2: ['Sentinel-2', '10 m · Đa phổ'],
    landsat: ['Landsat 8/9', 'GEE · 30 m', 'SR · Phản xạ bề mặt'],
    nicfi: ['Planet NICFI', 'GEE · 4,77 m', 'Ảnh ghép theo tháng'],
    s3: ['Sentinel-3', '300 m · Quang học / Nhiệt'],
    sentinel1: ['Sentinel-1', 'SAR · C-band'],
    iceye: ['ICEYE', 'Open Data'],
    umbra: ['Umbra', 'Open Data'],
    dynamic_world: ['Dynamic World', 'GEE · 10 m', 'Phân loại lớp phủ · 9 lớp'],
    s5p: ['Sentinel-5P', 'OFFL · L3'],
    dem_alos: ['ALOS', 'AW3D30', 'DSM · 30 m'],
    dem_srtm: ['SRTM', '30 m', 'DEM · 30 m'],
    dem_copernicus: ['Copernicus', 'GLO-30', 'DSM · 30 m'],
  };

  const downloadSources = {
    sentinel1: [
      ['gee', 'GEE', '10 m · ROI'],
      ['cdse', 'CDSE', 'OData · ZIP'],
      ['s3', 'S3 CDSE', 'eodata · ZIP'],
    ],
    sentinel2: [
      ['gee', 'GEE', '10 m · ROI'],
      ['cdse', 'CDSE', 'OData · ZIP'],
      ['s3', 'S3 CDSE', 'eodata · ZIP'],
      ['aws', 'AWS', 'COG · Miễn phí'],
    ],
    s3: [
      ['cdse', 'CDSE', 'OData · ZIP'],
      ['s3', 'S3 CDSE', 'eodata · ZIP'],
    ],
  };

  const radarLevels = {
    cdse: [
      ['s1', 'GRD', 'Cấp 1 · ZIP'],
      ['s1slc', 'SLC', 'Cấp 1 · InSAR'],
      ['s1ocn', 'OCN', 'Cấp 2 · Biển'],
    ],
    s3: [
      ['s1', 'GRD', 'Cấp 1 · ZIP / Tỉnh'],
      ['s1slc', 'SLC', 'Cấp 1 · InSAR'],
      ['s1ocn', 'OCN', 'Cấp 2 · Biển'],
      ['s1raw', 'RAW', 'Cấp 0 · IW'],
    ],
  };

  const lastDataset = new Map();
  const lastFamilyDataset = new Map();
  const cdseTransport = {sentinel1: 'cdse', sentinel2: 'cdse', s3: 'cdse'};
  const lastRadar = {cdse: 's1', s3: 's1'};

  function group(name, title, onChange) {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'source-group';
    fieldset.dataset.choices = name;
    const legend = document.createElement('legend');
    legend.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'source-grid';
    fieldset.append(legend, grid);
    grid.addEventListener('change', event => onChange(event.target.value));
    function populate(items) {
      fieldset.dataset.count = String(items.length);
      grid.replaceChildren(...items.map(([value, text, detail]) => {
        const choice = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = name;
        radio.value = value;
        const caption = document.createElement('span');
        caption.textContent = text;
        choice.append(radio, caption);
        if (detail) {
          const description = document.createElement('small');
          description.textContent = detail;
          choice.append(description);
        }
        return choice;
      }));
    }
    function select(value) {
      for (const input of grid.querySelectorAll('input')) input.checked = input.value === value;
    }
    return {fieldset, populate, select};
  }

  // Existing search, validation and inventory listeners share these values.
  function change(control, value) {
    if (control.value === value) return false;
    control.value = value;
    control.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  }

  function currentDownloadSource(family, value) {
    if (family === 'sentinel1') return value === 's1gee' ? 'gee' : cdseTransport.sentinel1;
    if (family === 'sentinel2') {
      if (value === 'sentinel2') return 'gee';
      if (value === 's2aws') return 'aws';
      return cdseTransport.sentinel2;
    }
    if (family === 's3') return cdseTransport.s3;
    return null;
  }

  function productSummary(family, value, download) {
    if (family === 'sentinel1') {
      if (download === 'gee') return 'GRD · VV/VH (10 m, cắt theo ROI trên GEE)';
      const ocnPrefix = value === 's1ocn' ? 'OCN Cấp 2 (gió, sóng, dòng chảy biển) · ' : '';
      if (download === 's3') return `${ocnPrefix}S3 eodata · Chunk 250 MB (cần khóa S3 CDSE)`;
      return `${ocnPrefix}CDSE OData · ZIP toàn cảnh (cần tài khoản CDSE)`;
    }
    if (family === 'sentinel2') {
      const level = get('s2ProcessingLevel')?.value === 'l1c' ? 'L1C · Phản xạ đỉnh khí quyển (TOA)' : 'L2A · Phản xạ bề mặt (SR)';
      if (download === 'cdse') return `${level}, ZIP/Band qua CDSE OData (cần tài khoản CDSE)`;
      if (download === 's3') return `${level}, ZIP chunk 250 MB qua S3 eodata (cần khóa S3 CDSE)`;
      if (download === 'aws') return `${level}, từng băng từ AWS STAC (không cần tài khoản)`;
      return '';
    }
    if (family === 's3') {
      return download === 's3'
        ? 'S3 eodata · ZIP chunk 250 MB (cần khóa S3 CDSE)'
        : 'CDSE OData · ZIP nguyên sản phẩm (cần tài khoản CDSE)';
    }
    return sources[family]?.[2] || '';
  }

  const kinds = group('imageKind', 'Loại dữ liệu', kind => {
    const category = categories.find(item => item.dataset.kind === kind);
    change(dataset, lastDataset.get(kind) || category.firstElementChild.value);
  });
  kinds.populate(categories.map(item => [item.dataset.kind, item.dataset.title]));

  const providers = group('imageSource', 'Nguồn', family => {
    const fallback = family === 'sentinel1' ? 's1gee' : family;
    change(dataset, lastFamilyDataset.get(family) || fallback);
  });

  const downloads = group('downloadSource', 'Nguồn tải', mode => {
    const family = familyOf(dataset.value);
    if (family === 'sentinel1') {
      if (mode === 'gee') {
        change(dataset, 's1gee');
      } else {
        cdseTransport.sentinel1 = mode;
        const current = dataset.value;
        let next;
        if (mode === 'cdse') {
          next = current !== 's1raw' && radarIds.has(current) ? current : lastRadar.cdse;
        } else {
          next = radarIds.has(current) ? current : lastRadar.s3;
        }
        if (!change(dataset, next)) syncDataset();
      }
    } else if (family === 'sentinel2') {
      if (mode === 'gee') {
        change(dataset, 'sentinel2');
      } else if (mode === 'aws') {
        change(dataset, 's2aws');
      } else {
        cdseTransport.sentinel2 = mode;
        if (!change(dataset, 's2')) syncDataset();
      }
    } else if (family === 's3') {
      cdseTransport.s3 = mode;
      syncDataset();
    }
  });

  const radar = group('radarLevel', 'Cấp sản phẩm', id => {
    if (id === 's1raw') cdseTransport.sentinel1 = 's3';
    change(dataset, id);
  });

  const fixed = document.createElement('div');
  fixed.className = 'source-fixed';
  const product = document.createElement('strong');
  fixed.append('Sản phẩm', product);
  const datasetBlock = dataset.labels[0].parentElement;
  datasetBlock.before(kinds.fieldset, providers.fieldset, downloads.fieldset, radar.fieldset);
  dataset.labels[0].hidden = true;
  dataset.hidden = true;
  // Leave the DEM help disclosure attached to the fixed product description.
  dataset.before(fixed);
  // CDSE and AWS now have separate source buttons.
  get('s2SourceSelection').classList.add('source-internal');

  let activeKind;
  let activeDownloadFamily;
  let activeRadarMode;

  function syncDataset() {
    const category = dataset.selectedOptions[0].parentElement;
    const kind = category.dataset.kind;
    const value = dataset.value;
    const family = familyOf(value);

    if (value === 's1raw') cdseTransport.sentinel1 = 's3';
    if (family === 'sentinel1' && radarIds.has(value)) {
      if (value !== 's1raw') lastRadar.cdse = value;
      lastRadar.s3 = value;
    }

    get('s2_source').value = value === 's2aws' ? 'aws' : 'cdse';
    lastDataset.set(kind, value);
    lastFamilyDataset.set(family, value);

    if (activeKind !== kind) {
      activeKind = kind;
      const seen = new Set();
      const items = [];
      for (const option of category.children) {
        const optionFamily = familyOf(option.value);
        if (seen.has(optionFamily)) continue;
        seen.add(optionFamily);
        const [label, detail] = sources[optionFamily] || [option.text];
        items.push([optionFamily, label, detail]);
      }
      providers.populate(items);
    }

    const modeOptions = downloadSources[family];
    if (modeOptions) {
      if (activeDownloadFamily !== family) {
        activeDownloadFamily = family;
        downloads.populate(modeOptions);
      }
      downloads.fieldset.hidden = false;
    } else {
      downloads.fieldset.hidden = true;
    }

    const download = currentDownloadSource(family, value);
    kinds.select(kind);
    providers.select(family);
    if (download) downloads.select(download);

    const showRadar = family === 'sentinel1' && (download === 'cdse' || download === 's3');
    if (showRadar) {
      if (activeRadarMode !== download) {
        activeRadarMode = download;
        radar.populate(radarLevels[download]);
      }
      radar.fieldset.hidden = false;
      radar.select(value);
    } else {
      radar.fieldset.hidden = true;
    }

    product.textContent = productSummary(family, value, download);
    datasetBlock.hidden = !product.textContent;
  }

  dataset.addEventListener('change', syncDataset);
  get('s2ProcessingLevel')?.addEventListener('change', syncDataset);
  syncDataset();

  window.SourceChoices = Object.freeze({
    getCdseTransport: (family = familyOf(dataset.value)) => cdseTransport[family] || 'cdse',
    getDownloadSource: () => currentDownloadSource(familyOf(dataset.value), dataset.value),
  });

  function choices(id, title, describe = option => [option.text]) {
    const select = get(id);
    const buttons = group(id, title, value => change(select, value));
    const render = () => {
      buttons.populate([...select.options].map(option => [option.value, ...describe(option)]));
      buttons.select(select.value);
    };
    select.labels[0].hidden = true;
    select.hidden = true;
    select.before(buttons.fieldset);
    select.addEventListener('change', () => buttons.select(select.value));
    render();
    // The platform list is rebuilt when switching between Sentinel-1 and Sentinel-2.
    if (id === 'mfPlatform') new MutationObserver(render).observe(select, {childList:true});
  }
  choices('s2ProcessingLevel', 'Cấp sản phẩm', option => option.text.split(' · '));
  choices('mfPlatform', 'Vệ tinh', option => [option.text.replace('Sentinel-', '')]);
  choices('slc_mode', 'Chế độ SLC');
  choices('s3_product_type', 'Sản phẩm Sentinel-3');
  choices('s5p_product', 'Sản phẩm Sentinel-5P', option => [option.value, option.value === 'AAI' ? 'Chỉ số hấp thụ sol khí' : '']);
  for (const id of ['iceyeProduct', 'umbraProduct']) {
    choices(id, 'Sản phẩm', option => [option.value, option.text.slice(option.value.length + 2, -1)]);
  }
  panel.classList.add('source-panel');
})();
