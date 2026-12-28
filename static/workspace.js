(() => {
  const get = id => document.getElementById(id);
  const sidebar = get('sidebar');
  const heading = document.createElement('div');
  heading.className = 'workspace-pane-heading';
  const title = document.createElement('h2');
  title.id = 'workspaceExploreTitle';
  title.tabIndex = -1;
  title.textContent = 'Tìm ảnh vệ tinh';
  heading.append(title);
  const fields = document.createElement('div');
  fields.className = 'workspace-scroll workspace-fields';
  const group = (heading, id) => {
    const section = document.createElement('section');
    section.className = 'workspace-group';
    const h = document.createElement('h3');
    h.textContent = heading;
    if (id) h.id = id;
    section.append(h);
    fields.append(section);
    return section;
  };
  const dock = get('roiDock');
  const source = group('Nguồn dữ liệu', 'workspaceSourceTitle');
  const filters = group('Thời gian và bộ lọc');
  const move = (target, ids) => ids.forEach(id => { const node = get(id); if (node) target.append(node); });
  const disclosure = (parent, label) => {
    const details = document.createElement('details');
    details.className = 'workspace-disclosure';
    const summary = document.createElement('summary');
    summary.textContent = label;
    const body = document.createElement('div');
    body.className = 'workspace-details-body';
    details.append(summary, body);
    parent.append(details);
    return {details, body};
  };
  const region = get('roiParameters');
  const roiInfo = document.createElement('span');
  roiInfo.id = 'workspaceRoiSummary';
  roiInfo.setAttribute('role', 'status');
  const roiActions = get('mapFitRoi').parentElement;
  roiActions.prepend(roiInfo);
  // Reparent the existing inputs so their listeners and ROI state stay active.
  const selection = get('selection_mode');
  selection.parentElement.hidden = true;
  region.append(selection.parentElement);
  move(region, ['mfRoiSource', 'referenceSelection', 'rectangleSelection', 'provinceSelection', 'communeSelection']);
  region.append(pointSelection, radiusSelection);
  move(region, ['rotationSelection', 'vectorLayersPanel']);
  const exportRoi = document.createElement('button');
  exportRoi.id = 'exportRoi';
  exportRoi.type = 'button';
  exportRoi.className = 'workspace-roi-export';
  exportRoi.textContent = 'Xuất ROI';
  const roiExportStatus = document.createElement('p');
  roiExportStatus.id = 'roiExportStatus';
  roiExportStatus.className = 'hint';
  roiExportStatus.setAttribute('role', 'status');
  roiActions.append(exportRoi, roiExportStatus);

  function updateRoiSummary() {
    let summary = '';
    let areaKm2 = null;
    const areaApi = window.RoiArea;
    if (selection.value === 'point' && pointRoiPolygon()) {
      summary = `Điểm · ${get('lat').value}, ${get('lon').value}`;
      areaKm2 = areaApi ? areaApi.currentKm2() : (() => {
        const r = parseFloat(get('radius_m')?.value);
        return Number.isFinite(r) && r > 0 ? ((2 * r) * (2 * r)) / 1e6 : null;
      })();
    } else if (selection.value === 'reference' ||
               selection.value === 'rectangle' && window.SelectionState?.getSource() === 'reference') {
      const ref = window.SelectionState?.getReferenceDraft();
      if (ref) {
        summary = 'ROI từ GeoTIFF mẫu';
        areaKm2 = areaApi?.geometryAreaKm2(ref.footprint_geojson) ?? null;
      }
    } else if (selection.value === 'rectangle') {
      try {
        const rect = rectangleEditor.get();
        summary = 'Hình chữ nhật';
        areaKm2 = (rect.width_m * rect.height_m) / 1e6;
      } catch { /* An empty or incomplete rectangle is still being edited. */ }
    } else if (selection.value === 'province' || selection.value === 'commune') {
      const field = get(`${selection.value}_id`);
      if (field.value) {
        summary = field.selectedOptions[0]?.textContent || '';
        areaKm2 = areaApi?.currentKm2() ?? null;
        if (areaKm2 == null) areaApi?.ensureAdminArea(selection.value, field.value, updateRoiSummary);
      }
    } else if (selection.value === 'vector' && window.VectorLayers?.getRoi()) {
      const roi = window.VectorLayers.getRoi();
      summary = 'ROI từ lớp vector';
      areaKm2 = areaApi?.geometryAreaKm2(roi.geometry) ?? null;
    }
    if (summary && areaKm2 != null && Number.isFinite(areaKm2) && areaKm2 > 0) {
      const formatted = areaApi ? areaApi.formatKm2(areaKm2) : `${areaKm2.toLocaleString('vi-VN', {maximumFractionDigits: 4})} km²`;
      if (formatted) summary = `${summary} · ${formatted}`;
    }
    roiInfo.textContent = summary;
    roiInfo.hidden = exportRoi.hidden = !summary;
    document.body.classList.toggle('has-roi', Boolean(summary));
    if (!summary) roiExportStatus.textContent = '';
  }
  region.addEventListener('input', () => updateRoiSummary());
  region.addEventListener('change', () => updateRoiSummary());
  document.addEventListener('workspace-roi-picked', updateRoiSummary);

  source.append(get('dataset').parentElement);
  move(source, ['umbraSelection', 's5pSelection', 'sarSelection', 'slcSelection', 's2ProcessingSelection', 's2SourceSelection', 's3TypeSelection', 'mfPlatformSelection', 'demHint']);
  move(filters, ['dateSelection', 'cloudSelection']);
  const advanced = disclosure(filters, 'Tùy chọn nâng cao');
  move(advanced.body, ['s2AuxiliarySelection', 'pointMergeSelection', 'compositeSelection', 'sceneGroupingSelection', 'mosaicMaskSelection', 'colorBalanceSelection', 'sarMergeSelection', 'timeSeriesSelection']);
  move(filters, ['imageInventoryControls']);
  move(source, ['workspaceSourceHelp']);

  const action = document.createElement('div');
  action.className = 'workspace-action';
  move(action, ['btnSearch', 'status', 'searchTiming']);
  const resultIds = ['plan', 'sceneCatalogResults', 'result', 's1result', 's5pResults', 'umbraResults', 'timeSeriesResults', 'matchedFrameResults'];
  move(get('workspaceResultContent'), resultIds);
  move(get('workspaceJobDetails'), ['downloadJobPanel', 'timeSeriesBatchPanel', 'esriPanel']);
  filters.append(...sidebar.children);
  sidebar.replaceChildren(heading, fields, action);
  for (const id of ['rectangleStats', 'mfRoiSourceStatus', 'mfReferenceMeta', 'vectorLayersPanel', 'province_id', 'commune_id', 'provinceInfo', 'communeInfo']) {
    const target = get(id);
    if (target) new MutationObserver(() => updateRoiSummary()).observe(target, {childList:true, subtree:true, characterData:true});
  }

  document.querySelectorAll('label:not([for])').forEach(label => {
    const control = label.querySelector('input,select') || label.nextElementSibling;
    if (control && control.matches('input[id],select[id]')) label.htmlFor = control.id;
  });

  for (const note of document.querySelectorAll('[data-workspace-help]')) {
    const help = document.createElement('details');
    help.className = 'workspace-help';
    const trigger = document.createElement('summary');
    trigger.setAttribute('aria-label', note.dataset.workspaceHelp);
    trigger.title = note.dataset.workspaceHelp;
    const mark = document.createElement('span');
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = '!';
    trigger.append(mark);
    const anchor = get(note.dataset.helpAnchor);
    if (anchor) {
      const row = document.createElement('div');
      row.className = 'workspace-help-heading';
      anchor.before(row);
      row.append(anchor, help);
    } else {
      note.before(help);
    }
    help.append(trigger, note);
  }
  get('preview').alt = 'Ảnh xem trước dữ liệu vệ tinh của vùng đã chọn';
  const resultPanel = get('workspaceResults');
  const jobPanel = get('workspaceJobs');
  const panels = {
    explore: sidebar,
    results: resultPanel,
    jobs: jobPanel,
    tasking: get('workspaceTasking'),
    analytics: get('workspaceAnalytics'),
  };
  const titles = {
    explore: title,
    results: get('workspaceResultsTitle'),
    jobs: get('workspaceJobsTitle'),
    tasking: get('workspaceTaskingTitle'),
    analytics: get('workspaceAnalyticsTitle'),
  };
  const navButtons = document.querySelectorAll('[data-workspace-view]');
  let currentView = 'explore';
  const resultNodes = resultIds.map(get);
  const hasResults = () => resultNodes.some(node => {
    return !node.hidden && getComputedStyle(node).display !== 'none';
  });
  selection.addEventListener('change', updateRoiSummary);
  map.zoomControl.setPosition('topright');
  L.control.scale({imperial: false, position: 'bottomleft'}).addTo(map);

  function showView(view, {moveFocus = false} = {}) {
    if (!Object.hasOwn(panels, view) || !panels[view]) return;
    const previousPanel = panels[currentView];
    const switched = currentView !== view;
    const focusHidden = switched && previousPanel && previousPanel.contains(document.activeElement);
    currentView = view;
    if (switched) get('roiDismiss').click();
    const roiDock = view === 'explore' || view === 'tasking' || view === 'analytics';
    if (dock.hidden === roiDock) {
      dock.hidden = !roiDock;
      document.body.classList.toggle('is-exploring', roiDock);
      const tools = document.querySelector('.workspace-map-tools');
      if (roiDock) {
        get('roiPlace').append(get('mapPlaceForm'), get('mapPlacePanel'));
        get('roiTools').append(get('mapUseViewport'));
      } else {
        get('roiDismiss').click();
        tools.prepend(get('mapPlaceForm'), get('mapPlacePanel'));
        get('mapDrawRoi').after(get('mapUseViewport'));
      }
    }
    for (const [name, panel] of Object.entries(panels)) {
      if (panel) panel.hidden = name !== view;
    }
    document.body.classList.toggle('has-results', view === 'results');
    document.body.classList.toggle('has-tasking', view === 'tasking');
    document.body.classList.toggle('has-analytics', view === 'analytics');
    navButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.workspaceView === view)));
    get('workspaceEmpty').hidden = hasResults();
    document.dispatchEvent(new CustomEvent('workspace-view-changed', {detail: {view}}));
    if (moveFocus || focusHidden) titles[view]?.focus();
    requestAnimationFrame(() => {
      const container = map.getContainer();
      const size = map.getSize();
      if (size.x !== container.clientWidth || size.y !== container.clientHeight) {
        map.invalidateSize({pan: false});
      }
    });
  }
  const routeView = () => {
    if (location.hash === '#tasking') return 'tasking';
    if (location.hash === '#analytics') return 'analytics';
    return 'explore';
  };
  navButtons.forEach(button => button.addEventListener('click', () => {
    const view = button.dataset.workspaceView;
    if (location.pathname === '/data' && (view === 'explore' || view === 'tasking' || view === 'analytics')) {
      const hash = view === 'tasking' ? '#tasking' : view === 'analytics' ? '#analytics' : '';
      if (location.hash !== hash) history.pushState(null, '', `/data${location.search}${hash}`);
    }
    showView(view);
  }));
  window.addEventListener('hashchange', () => showView(routeView()));
  get('workspaceClose').addEventListener('click', () => showView('explore', {moveFocus: true}));
  let previousResults = hasResults();
  const observer = new MutationObserver(() => {
    const visible = hasResults();
    get('workspaceEmpty').hidden = visible;
    if (visible && !previousResults && currentView === 'explore') {
      showView('results', {moveFocus: document.activeElement === document.body});
    }
    previousResults = visible;
  });
  resultNodes.forEach(node => observer.observe(node, {attributes: true, attributeFilter: ['style', 'hidden']}));
  window.SatelliteWorkspace = Object.freeze({
    showView,
    hasResults,
    currentView: () => currentView,
  });
  showView(routeView());
  updateRoiSummary();
})();
