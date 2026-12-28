(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const field = $('mapPlaceQuery');
  const placePanel = $('mapPlacePanel');
  const placeStatus = $('mapPlaceStatus');
  const matches = $('mapPlaceResults');
  const mode = $('selection_mode');
  const roiStatus = $('mapRoiStatus');
  const viewportButton = $('mapUseViewport');
  const viewportPanel = $('mapViewportPanel');
  const viewportConfirm = $('mapViewportConfirm');
  const layerToggle = mapLayerControl.getContainer().querySelector('.leaflet-control-layers-toggle');
  layerToggle.title = 'Lớp bản đồ';
  layerToggle.setAttribute('aria-label', 'Lớp bản đồ');
  let pendingViewport = null;
  let placeRequest = 0;

  function setMode(value) {
    const view = window.SatelliteWorkspace.currentView();
    if (view !== 'tasking' && view !== 'analytics') window.SatelliteWorkspace.showView('explore');
    if (mode.value === value) return;
    mode.value = value;
    mode.dispatchEvent(new Event('change', {bubbles:true}));
  }

  function placeMessage(message) {
    placePanel.hidden = !message;
    placeStatus.textContent = message;
    matches.replaceChildren();
  }

  function clearViewport() {
    const moveFocus = viewportPanel.contains(document.activeElement);
    pendingViewport = null;
    viewportPanel.hidden = true;
    viewportButton.setAttribute('aria-expanded', 'false');
    roiStatus.hidden = true;
    if (moveFocus) viewportButton.focus({preventScroll:true});
  }

  const dock = $('roiDock');
  const rail = $('roiTools');
  const popup = $('roiPopover');
  const tooltip = $('roiTooltip');
  const buttons = [...rail.querySelectorAll('[data-tool]')];
  const referenceButton = rail.querySelector('[data-tool="reference"]');
  let opener = null;

  function syncTools() {
    $('vectorLayersPanel').hidden = mode.value !== 'vector';
    referenceButton.disabled = $('selection_mode_reference').disabled;
    for (const button of buttons) {
      button.classList.toggle('is-current', button.dataset.tool === mode.value);
      button.setAttribute('aria-expanded', String(opener === button));
    }
  }

  function closePopup(restore = false) {
    if (!opener) return;
    const previous = opener;
    opener = null;
    popup.hidden = true;
    tooltip.hidden = true;
    if (previous.dataset.tool === 'place') {
      placeRequest++;
      placeMessage('');
    }
    syncTools();
    if (restore) previous.focus({preventScroll:true});
  }

  function openPopup(button) {
    clearViewport();
    const tool = button.dataset.tool;
    if (opener === button) {
      closePopup(true);
      return;
    }
    closePopup();
    if (tool === 'place') rectangleEditor.cancel();
    else {
      setMode(tool);
      if (tool === 'rectangle' && window.SelectionState?.getSource() === 'reference') {
        window.MatchedFrame.activateManualRoi();
      }
      if (tool === 'rectangle' && !rectangleEditor.value && !rectangleEditor.armed) rectangleEditor.arm();
    }
    opener = button;
    tooltip.hidden = true;
    $('workspaceRoiTitle').textContent = button.getAttribute('aria-label');
    $('roiPlace').hidden = tool !== 'place';
    $('roiParameters').hidden = tool === 'place';
    syncTools();
    popup.hidden = false;
    popup.scrollTop = 0;
    const target = tool === 'place' ? field : [...popup.querySelectorAll('input, select, #rectangleDraw')]
      .find(el => !el.disabled && el.getClientRects().length);
    if (matchMedia('(pointer: fine)').matches || button.matches(':focus-visible')) {
      (target || $('roiDismiss')).focus({preventScroll:true});
    }
  }
  for (const button of buttons) {
    button.setAttribute('aria-controls', popup.id);
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => openPopup(button));
  }
  for (const button of [...buttons, viewportButton]) {
    button.querySelector('svg').setAttribute('aria-hidden', 'true');
    const showLabel = () => {
      if (dock.hidden) return;
      const bounds = button.getBoundingClientRect();
      tooltip.textContent = button.getAttribute('aria-label');
      tooltip.style.top = (bounds.top - dock.getBoundingClientRect().top + bounds.height / 2) + 'px';
      tooltip.hidden = false;
    };
    button.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') showLabel(); });
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) showLabel(); });
    for (const event of ['pointerleave','blur','click']) {
      button.addEventListener(event, () => { tooltip.hidden = true; });
    }
  }
  rail.addEventListener('scroll', () => { tooltip.hidden = true; });
  $('roiDismiss').addEventListener('click', () => {
    closePopup(!dock.hidden);
    tooltip.hidden = true;
  });
  viewportButton.addEventListener('click', () => closePopup());
  mode.addEventListener('change', () => {
    if (opener && opener.dataset.tool !== mode.value && opener.dataset.tool !== 'place') closePopup();
    syncTools();
  });
  $('dataset').addEventListener('change', syncTools);
  document.addEventListener('workspace-roi-picked', () => closePopup());
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    tooltip.hidden = true;
    if (opener) closePopup(true);
    else if (!viewportPanel.hidden || !roiStatus.hidden) clearViewport();
  });
  // The rectangle editor captures pointerdown on the map and stops propagation.
  document.addEventListener('pointerdown', event => {
    if (!dock.contains(event.target)) closePopup();
  }, true);
  for (const id of ['rectangleDraw', 'mfDrawManual']) {
    $(id).addEventListener('click', () => closePopup(true));
  }
  syncTools();

  function sizeLabel(metres) {
    const km = metres >= 1000;
    const size = (km ? metres / 1000 : metres).toLocaleString('vi-VN', {
      maximumFractionDigits: km ? 2 : 1,
    });
    return `${size} ${km ? 'km' : 'm'}`;
  }

  viewportButton.addEventListener('click', () => {
    const wasOpen = !viewportPanel.hidden;
    clearViewport();
    if (wasOpen) return;
    placeRequest++;
    placeMessage('');
    rectangleEditor.cancel();
    const bounds = map.getBounds();
    const rect = RectangleROI.draw(bounds.getSouthWest(), bounds.getNorthEast());
    const error = RectangleROI.validate(rect);
    if (error) {
      roiStatus.textContent = rect.width_m > RectangleROI.MAX_SIZE || rect.height_m > RectangleROI.MAX_SIZE
        ? 'Vùng đang xem có cạnh dài hơn 90 km. Hãy phóng to hoặc vẽ ROI nhỏ hơn.'
        : `${error} Hãy chỉnh khung nhìn hoặc vẽ ROI nhỏ hơn.`;
      roiStatus.hidden = false;
      return;
    }
    pendingViewport = RectangleROI.snapshot(rect);
    const vpAreaKm2 = (rect.width_m * rect.height_m) / 1e6;
    const vpAreaText = window.RoiArea ? window.RoiArea.formatKm2(vpAreaKm2) : `${vpAreaKm2.toLocaleString('vi-VN', {maximumFractionDigits: 2})} km²`;
    $('mapViewportSize').textContent = `${sizeLabel(rect.width_m)} × ${sizeLabel(rect.height_m)} · ${vpAreaText}`;
    viewportConfirm.textContent = $('workspaceRoiSummary').hidden ? 'Dùng vùng này' : 'Thay ROI hiện tại';
    viewportPanel.hidden = false;
    viewportButton.setAttribute('aria-expanded', 'true');
    viewportConfirm.focus({preventScroll:true});
  });
  viewportConfirm.addEventListener('click', () => {
    const rect = pendingViewport;
    if (!rect) return;
    clearViewport();
    setMode('rectangle');
    window.MatchedFrame.activateManualRoi();
    rectangleEditor.cancel();
    rectangleEditor.set(rect);
    document.dispatchEvent(new Event('workspace-roi-picked'));
  });
  $('mapViewportCancel').addEventListener('click', clearViewport);
  map.on('movestart zoomstart resize', clearViewport);
  for (const event of ['workspace-roi-picked', 'workspace-search-invalidated']) {
    document.addEventListener(event, clearViewport);
  }
  for (const control of [...document.querySelectorAll('[data-workspace-view]'), $('btnSearch')]) {
    control.addEventListener('click', clearViewport);
  }

  field.addEventListener('input', () => {
    clearViewport();
    placeRequest++;
    placeMessage('');
  });
  $('mapPlaceForm').addEventListener('submit', async event => {
    event.preventDefault();
    clearViewport();
    const request = ++placeRequest;
    const query = field.value.trim();
    if (!query) {
      placeMessage('Nhập tên tỉnh, xã hoặc tọa độ.');
      return;
    }
    const coordinate = query.match(/^(-?(?:\d+(?:\.\d*)?|\.\d+))(?:\s*,\s*|\s+)(-?(?:\d+(?:\.\d*)?|\.\d+))$/);
    if (coordinate) {
      const lat = Number(coordinate[1]);
      const lon = Number(coordinate[2]);
      if (Math.abs(lat) >= 85.05112878 || Math.abs(lon) > 180) {
        placeMessage('Tọa độ nằm ngoài phạm vi bản đồ. Nhập theo thứ tự vĩ độ, kinh độ.');
        return;
      }
      setMode('point');
      map.setView([lat, lon], Math.max(map.getZoom(), 12), {animate:false});
      setPosition(lat, lon, false);
      placeMessage('');
      return;
    }
    placeMessage('Đang tìm địa danh…');
    await Promise.all([ensureProvinces(), ensureCommunes()]);
    if (request !== placeRequest) return;
    const key = placeSearchText(query);
    const places = [
      ...Array.from($('province_id').options).filter(option => option.value)
        .map(option => ({id:option.value, label:option.textContent, mode:'province'})),
      ...communeRows.map(row => ({id:row.id, label:`${row.name} · ${row.province_name}`, mode:'commune'})),
    ].filter(place => placeSearchText(place.label).includes(key)).slice(0, 12);
    placeMessage(places.length ? 'Chọn địa danh để dùng làm ROI.' :
      (communesLoaded && provinceLayer ? 'Không tìm thấy địa danh.' : 'Không tải đủ danh sách địa danh.'));
    for (const place of places) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = place.label;
      button.addEventListener('click', () => {
        setMode(place.mode);
        const target = $(`${place.mode}_id`);
        if (place.mode === 'commune') {
          $('commune_search').value = '';
          filterCommunes();
        }
        target.value = place.id;
        target.dispatchEvent(new Event('change', {bubbles:true}));
        document.dispatchEvent(new Event('workspace-roi-picked'));
        field.value = place.label;
        placeMessage('');
        field.focus();
      });
      item.append(button);
      matches.append(item);
    }
  });
  $('mapPlaceForm').addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!viewportPanel.hidden || !roiStatus.hidden) {
      clearViewport();
    } else if (!placePanel.hidden) {
      placeRequest++;
      placeMessage('');
      field.focus();
    }
  });
  $('mapDrawRoi').addEventListener('click', () => {
    clearViewport();
    placeRequest++;
    placeMessage('');
    setMode('rectangle');
    window.MatchedFrame.activateManualRoi();
    $('rectangleDraw').click();
  });
  document.querySelectorAll('[data-map-roi-action="find"]').forEach(button => {
    button.addEventListener('click', () => field.focus());
  });
  document.querySelectorAll('[data-map-roi-action="draw"]').forEach(button => {
    button.addEventListener('click', () => {
      $('mapDrawRoi').focus({preventScroll:true});
      $('mapDrawRoi').click();
    });
  });
  $('mapFitRoi').addEventListener('click', async () => {
    clearViewport();
    const request = ++placeRequest;
    const bbox = document.body.classList.contains('has-results') ? sceneCatalog?.parameters?.bbox : null;
    const selection = mode.value;
    const adminField = ['province', 'commune'].includes(selection) ? $(`${selection}_id`) : null;
    const adminId = adminField?.value;
    roiStatus.hidden = true;
    try {
      const bounds = bbox ? L.latLngBounds([bbox.south, bbox.west], [bbox.north, bbox.east]) :
        L.geoJSON(await window.RoiExport.current()).getBounds();
      if (request !== placeRequest || adminField?.value !== adminId) return;
      if (!bounds.isValid()) throw new Error('Hãy chọn hoặc vẽ ROI trước.');
      map.fitBounds(bounds, {padding:[24, 24], maxZoom:16});
      placeMessage('');
    } catch {
      if (request === placeRequest && adminField?.value === adminId) {
        roiStatus.textContent = 'Hãy chọn hoặc vẽ ROI trước.';
        roiStatus.hidden = false;
      }
    }
  });
  for (const control of [mode, $('province_id'), $('commune_id')]) {
    control.addEventListener('change', () => { placeRequest++; clearViewport(); });
  }

  const modes = $('mapPreviewModes');
  const roiButton = modes.querySelector('[data-preview="roi"]');
  const sceneButton = modes.querySelector('[data-preview="scene"]');
  const bandPicker = $('mapPreviewBand');
  const status = $('mapPreviewStatus');
  const pane = map.createPane('scene-map-preview');
  pane.style.zIndex = '350';
  pane.style.pointerEvents = 'none';
  let overlay;
  let preview;
  let label;
  let previewMode = 'roi';

  function display(fit = false) {
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
    modes.hidden = !preview;
    bandPicker.hidden = !bandPicker.options.length || previewMode === 'off';
    for (const button of modes.children) {
      button.setAttribute('aria-pressed', String(button.dataset.preview === previewMode));
    }
    status.hidden = true;
    if (!preview || previewMode === 'off') return;
    const full = previewMode === 'scene';
    const {south, west, north, east} = full ? preview.scene_bounds : preview.bounds;
    const bounds = [[south, west], [north, east]];
    if (fit) {
      const top = modes.parentElement.getBoundingClientRect().bottom - map.getContainer().getBoundingClientRect().top;
      map.fitBounds(bounds, {paddingTopLeft:[24, Math.min(top + 8, map.getSize().y / 3)],
        paddingBottomRight:[24, 36], maxZoom:16, animate:false});
    }
    const band = bandPicker.value;
    const query = new URLSearchParams();
    if (full) query.set('extent', 'scene');
    if (band) query.set('band', band);
    const url = query.size ? `${preview.url}?${query}` : preview.url;
    const next = L.imageOverlay(url, bounds, {
      pane:'scene-map-preview', alt:`Ảnh xem trước trên bản đồ · ${label}${band ? ' · ' + band : ''}`, opacity:0,
    });
    overlay = next;
    status.textContent = 'Đang tải ảnh xem trước…';
    status.hidden = false;
    next.once('load', () => {
      if (overlay !== next) return;
      next.setOpacity(0.85);
      next.getElement().classList.add('preview-loaded');
      status.hidden = true;
    });
    next.once('error', () => {
      if (overlay !== next) return;
      next.remove();
      overlay = null;
      status.textContent = 'Không tải được ảnh. Nhấn lại chế độ xem để thử lại.';
    });
    next.addTo(map);
  }

  modes.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    previewMode = button.dataset.preview;
    display(true);
  });
  bandPicker.addEventListener('change', () => display());
  function validBounds(b) {
    return b && [b.south, b.west, b.north, b.east].every(Number.isFinite) &&
      b.south < b.north && b.west < b.east;
  }
  window.CatalogMapPreview = Object.freeze({
    show(scene, sceneLabel) {
      const b = scene?.bounds;
      const url = scene?.url || '';
      const sar = /^\/api\/s1gee\/map-preview\/[\w-]+\/\d+$/.test(url);
      const supported = sar || /^\/api\/scene-catalog\/[\w-]+\/map-preview\/\d+$/.test(url) ||
        /^\/api\/provider\/map-preview\/[\w-]+\/\d+$/.test(url) ||
        /^\/api\/(?:umbra|iceye)\/search\/[\w-]+\/scenes\/\d+\/map-preview$/.test(url);
      preview = supported && validBounds(b) ? scene : null;
      const roiUnavailable = Boolean(preview && preview.has_roi === false);
      roiButton.disabled = roiUnavailable;
      roiButton.title = roiUnavailable ? 'Không có khung ROI riêng; xem toàn cảnh' : 'Xem ảnh theo vùng ROI';
      sceneButton.disabled = !validBounds(preview?.scene_bounds);
      sceneButton.title = sceneButton.disabled ? 'Thiếu phạm vi toàn cảnh' : 'Xem toàn cảnh đang chọn';
      if (preview && roiUnavailable && previewMode === 'roi') previewMode = 'scene';
      if (preview && sceneButton.disabled && previewMode === 'scene') previewMode = 'roi';
      const bands = sar && preview && Array.isArray(scene.bands) ? scene.bands.filter(
        band => ['VV', 'VH', 'HH', 'HV'].includes(band)) : [];
      const previousBand = bandPicker.value;
      bandPicker.replaceChildren(...bands.map(band => new Option(band, band)));
      if (bands.includes(previousBand)) bandPicker.value = previousBand;
      label = sceneLabel;
      display(previewMode === 'scene');
    },
  });

  const initialPlace = new URLSearchParams(location.search).get('place')?.trim();
  if (initialPlace) {
    document.addEventListener('DOMContentLoaded', () => {
      if (!dock.hidden) openPopup($('roiFindPlace'));
      field.value = initialPlace;
      field.form.requestSubmit();
    }, {once:true});
  }
})();
