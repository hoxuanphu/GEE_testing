(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const form = get('taskingForm');
  const filters = get('taskingFilters');
  const status = get('taskingStatus');
  const search = get('taskingSearch');
  const results = get('taskingResults');
  const opportunities = get('taskingOpportunities');
  const satelliteRows = get('taskingSatelliteRows');
  const modalBackdrop = get('taskingModalBackdrop');
  const review = get('taskingReview');
  const cartModal = get('taskingCartModal');
  const cartBtn = get('taskingCartBtn');
  const cartBadge = get('taskingCartBadge');
  const cartItemsNode = get('taskingCartItems');
  const cartEmptyNode = get('taskingCartEmpty');
  const checkoutForm = get('taskingCheckoutForm');
  const receiptNode = get('taskingReceipt');
  const planButton = get('taskingPlan');
  const providerOptions = get('taskingProviderOptions');
  const advancedDetails = get('taskingAdvanced');
  const satellitePicker = get('taskingSatellitePicker');
  const satelliteMenu = satellitePicker.querySelector('.tasking-satellite-menu');
  const satelliteToolbar = get('taskingSatelliteToolbar');
  const satelliteFilter = get('taskingSatelliteFilter');
  const satelliteAll = get('taskingSatelliteAll');
  const satelliteNone = get('taskingSatelliteNone');
  const satelliteCount = get('taskingSatelliteCount');
  const satelliteState = get('taskingSatelliteState');
  const satelliteStatus = get('taskingSatelliteStatus');
  const satelliteRetry = get('taskingSatelliteRetry');
  const satelliteList = get('taskingSatelliteList');
  const maxCloudSelect = get('taskingMaxCloud');
  const offNadirSelect = get('taskingOffNadir');
  const recurringSelect = get('taskingRecurring');
  const cloudField = get('taskingCloudField');
  const resolutionLabel = get('taskingResolutionLabel');
  const resolutionPresetSelect = get('taskingResolutionPreset');
  const polarizationField = get('taskingPolarizationField');
  const polarizationLabel = get('taskingPolarizationLabel');
  const polarizationOptions = get('taskingPolarizationOptions');
  const lookDirectionField = get('taskingLookDirectionField');
  const lookDirectionLabel = get('taskingLookDirectionLabel');
  const lookDirectionOptions = get('taskingLookDirectionOptions');
  const legend = get('taskingMapLegend');
  const overlay = L.featureGroup().addTo(map);
  const footprintPane = map.createPane('tasking-footprint');
  footprintPane.style.zIndex = '420';
  const trackPane = map.createPane('tasking-track');
  trackPane.style.zIndex = '430';

  const MAX_SATELLITES = 25;
  const DEFAULT_DYNAMIC_SELECT = 5;
  const CART_STORAGE_KEY = 'gee.tasking.cart.v1';

  const RECURRING_LABELS = {
    once: 'Một lần',
    weekly: 'Hằng tuần',
    biweekly: 'Mỗi 2 tuần',
    monthly: 'Hằng tháng',
  };

  const PAYMENT_LABELS = {
    invoice: 'Hạn mức tổ chức (PO / Invoice)',
    card_demo: 'Thẻ doanh nghiệp (Mô phỏng)',
    open_data: 'Dữ liệu mở (Miễn phí)',
  };

  const LOOK_DIRECTION_LABELS = {
    any: 'Bất kỳ',
    right: 'Nhìn phải',
    left: 'Nhìn trái',
  };

  const RESOLUTION_PRESETS = {
    optical: [
      {id: 'all', label: 'Tất cả độ phân giải', short: ''},
      {id: 'vhr', label: 'Siêu cao · 50 cm (SkySat)', short: '50 cm', modes: {planet: 'skysat_50cm'}},
      {id: 'hr', label: 'Cao · 3 m (PlanetScope)', short: '3 m', modes: {planet: 'planetscope_3m'}},
      {id: 'open', label: 'Trung bình · 10 – 30 m (Dữ liệu mở)', short: '10–30 m', modes: {esa_optical: 'ms_10m', usgs: 'oli_30m'}},
    ],
    sar: [
      {id: 'all', label: 'Tất cả chế độ chụp SAR', short: ''},
      {id: 'spotlight_vhr', label: 'Spotlight siêu cao (25 – 50 cm)', short: 'Spotlight 25–50 cm', modes: {iceye: 'spot_fine_25cm', umbra: 'spot_25cm'}},
      {id: 'spotlight_1m', label: 'Spotlight độ phân giải cao (50 cm – 1 m)', short: 'Spotlight 50cm–1m', modes: {iceye: 'spot_50cm', umbra: 'spot_1m', synspective: 'sliding_spot_1m'}},
      {id: 'stripmap', label: 'Stripmap (3 m)', short: 'Stripmap 3 m', modes: {iceye: 'strip_3m', synspective: 'stripmap_3m'}},
      {id: 'wide', label: 'Scan / IW / EW (10 – 40 m)', short: 'Scan / IW / EW', modes: {esa_sar: 'iw_10m', iceye: 'scan_15m'}},
    ],
  };

  const PROVIDERS = {
    optical: [
      {
        id: 'esa_optical', name: 'ESA (Sentinel-2)', shortName: 'ESA',
        areaLabel: 'Diện tích ROI: linh hoạt · Có lịch KML',
        isFree: true,
        modes: [
          {id: 'ms_10m', shortLabel: '10 m', label: 'Đa phổ · 10 m', resolution: '10 m · Đa phổ (Copernicus)', pricePerKm2: 0, minAreaKm2: 0, maxAreaKm2: null, isDefault: true},
        ],
        satellites: [
          {id: 's2a', name: 'Sentinel-2A'},
          {id: 's2b', name: 'Sentinel-2B'},
          {id: 's2c', name: 'Sentinel-2C'},
        ],
        defaults: ['s2b', 's2c'],
      },
      {
        id: 'usgs', name: 'USGS (Landsat 8/9)', shortName: 'USGS',
        areaLabel: 'Diện tích ROI: linh hoạt',
        isFree: true,
        modes: [
          {id: 'oli_30m', shortLabel: '30 m', label: 'Đa phổ / Nhiệt · 30 m', resolution: '30 m · Đa phổ / Nhiệt', pricePerKm2: 0, minAreaKm2: 0, maxAreaKm2: null, isDefault: true},
        ],
        satellites: [
          {id: 'l8', name: 'Landsat 8'},
          {id: 'l9', name: 'Landsat 9'},
        ],
        defaults: ['l8', 'l9'],
      },
      {
        id: 'planet', name: 'Planet (SkySat · Dove)', shortName: 'Planet',
        areaLabel: 'Khuyến nghị: 25 km² – 500 km²',
        isFree: false,
        modes: [
          {id: 'skysat_50cm', shortLabel: 'SkySat 50 cm', label: 'SkySat · 50 cm', resolution: '50 cm class · SkySat', pricePerKm2: 12, minAreaKm2: 25, maxAreaKm2: 500, isDefault: true},
          {id: 'planetscope_3m', shortLabel: 'Dove 3 m', label: 'PlanetScope · 3 m', resolution: '3 m class · SuperDove', pricePerKm2: 2.5, minAreaKm2: 25, maxAreaKm2: 1000},
        ],
        dynamic: true,
      },
    ],
    sar: [
      {
        id: 'esa_sar', name: 'ESA (Sentinel-1)', shortName: 'ESA',
        areaLabel: 'Diện tích ROI: linh hoạt · Có lịch KML',
        isFree: true,
        polarizations: ['VV+VH', 'HH+HV', 'VV', 'HH'],
        lookDirections: ['right'],
        modes: [
          {id: 'iw_10m', shortLabel: 'IW 10 m', label: 'IW · 10 m', resolution: '10 m · C-band IW (Copernicus)', pricePerKm2: 0, minAreaKm2: 0, maxAreaKm2: null, isDefault: true},
          {id: 'ew_40m', shortLabel: 'EW 40 m', label: 'EW · 40 m', resolution: '40 m · C-band EW (Copernicus)', pricePerKm2: 0, minAreaKm2: 0, maxAreaKm2: null},
        ],
        satellites: [
          {id: 's1c', name: 'Sentinel-1C'},
          {id: 's1d', name: 'Sentinel-1D'},
        ],
        defaults: ['s1c'],
      },
      {
        id: 'iceye', name: 'ICEYE (ICEYE-X)', shortName: 'ICEYE',
        areaLabel: 'Khuyến nghị: 25 km² – 1.000 km²',
        isFree: false,
        polarizations: ['VV', 'HH'],
        lookDirections: ['any', 'right', 'left'],
        modes: [
          {id: 'spot_fine_25cm', shortLabel: 'Spot Fine 25 cm', label: 'Spot Fine · 25 cm', resolution: '25 cm class · Spot Fine X-band', pricePerKm2: 40, minAreaKm2: 25, maxAreaKm2: 100},
          {id: 'spot_50cm', shortLabel: 'Spot 50 cm', label: 'Spot · 50 cm', resolution: '50 cm class · Spot X-band', pricePerKm2: 25, minAreaKm2: 25, maxAreaKm2: 1000, isDefault: true},
          {id: 'strip_3m', shortLabel: 'Strip 3 m', label: 'Strip · 3 m', resolution: '3 m class · Stripmap X-band', pricePerKm2: 14, minAreaKm2: 25, maxAreaKm2: 1000},
          {id: 'scan_15m', shortLabel: 'Scan 15 m', label: 'Scan · 15 m', resolution: '15 m class · ScanSAR X-band', pricePerKm2: 8, minAreaKm2: 100, maxAreaKm2: 2500},
        ],
        dynamic: true,
      },
      {
        id: 'umbra', name: 'Umbra (Umbra SAR)', shortName: 'Umbra',
        areaLabel: 'Khuyến nghị: 25 km² – 100 km²',
        isFree: false,
        polarizations: ['VV', 'HH'],
        lookDirections: ['any', 'right', 'left'],
        modes: [
          {id: 'spot_25cm', shortLabel: 'Spot 25 cm', label: 'Spotlight · 25 cm', resolution: '25 cm class · Umbra Spotlight', pricePerKm2: 45, minAreaKm2: 25, maxAreaKm2: 100},
          {id: 'spot_50cm', shortLabel: 'Spot 50 cm', label: 'Spotlight · 50 cm', resolution: '50 cm class · Umbra Spotlight', pricePerKm2: 32, minAreaKm2: 25, maxAreaKm2: 100},
          {id: 'spot_1m', shortLabel: 'Spot 1 m', label: 'Spotlight · 1 m', resolution: '1 m class · Umbra Spotlight', pricePerKm2: 27, minAreaKm2: 25, maxAreaKm2: 100, isDefault: true},
        ],
        dynamic: true,
      },
      {
        id: 'synspective', name: 'Synspective (StriX)', shortName: 'Synspective',
        areaLabel: 'Khuyến nghị: 25 km² – 1.000 km²',
        isFree: false,
        polarizations: ['VV', 'HH'],
        lookDirections: ['any', 'right', 'left'],
        modes: [
          {id: 'sliding_spot_1m', shortLabel: 'Sliding Spot 1 m', label: 'Sliding Spot · 1 m', resolution: '1 m class · StriX Sliding Spotlight', pricePerKm2: 24, minAreaKm2: 25, maxAreaKm2: 500},
          {id: 'stripmap_3m', shortLabel: 'Stripmap 3 m', label: 'Stripmap · 3 m', resolution: '3 m class · StriX Stripmap', pricePerKm2: 16, minAreaKm2: 25, maxAreaKm2: 1000, isDefault: true},
        ],
        dynamic: true,
      },
    ],
  };

  const providerById = new Map(Object.values(PROVIDERS).flat().map(p => [p.id, p]));
  const lastProviderBySensor = {optical: 'esa_optical', sar: 'esa_sar'};
  const resolutionPresetBySensor = {optical: 'all', sar: 'all'};
  const modeByProvider = new Map();
  const polarizationByProvider = new Map();
  const lookDirectionByProvider = new Map();
  const catalogCache = new Map();
  const selectionByProvider = new Map();
  for (const provider of providerById.values()) {
    const defaultMode = provider.modes.find(m => m.isDefault) || provider.modes[0];
    modeByProvider.set(provider.id, defaultMode.id);
    if (provider.polarizations?.length) {
      polarizationByProvider.set(provider.id, provider.polarizations[0]);
    }
    if (provider.lookDirections?.length) {
      lookDirectionByProvider.set(provider.id, provider.lookDirections[0]);
    }
    if (provider.satellites) {
      catalogCache.set(provider.id, provider.satellites);
      selectionByProvider.set(provider.id, new Set(provider.defaults || []));
    }
  }

  const pad2 = n => String(n).padStart(2, '0');
  const formatLocalDate = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const formatLocalTime = d => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const localTzName = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh';
  const tzOffsetLabel = d => {
    const mins = -d.getTimezoneOffset();
    const sign = mins >= 0 ? '+' : '-';
    const abs = Math.abs(mins);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `UTC${sign}${h}${m ? `:${pad2(m)}` : ''}`;
  };
  const utcFmt = new Intl.DateTimeFormat('vi-VN', {
    day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit',
    timeZone:'UTC',
  });
  const localFmt = new Intl.DateTimeFormat('vi-VN', {
    day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit',
    timeZone: localTzName,
  });
  const fmt = value => value ? `${utcFmt.format(new Date(value))} UTC` : '—';
  const fmtLocal = value => value ? `${localFmt.format(new Date(value))} (${tzOffsetLabel(new Date(value))})` : '—';
  const fmtShortDate = iso => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };
  const fmtShortDateTime = (isoDate, timeStr) => {
    if (!isoDate) return '';
    const [, m, d] = isoDate.split('-');
    return timeStr ? `${d}/${m} ${timeStr}` : `${d}/${m}`;
  };
  const fmtKm2 = km2 => `${Number(km2).toLocaleString('vi-VN', {maximumFractionDigits: 2})} km²`;
  const fmtUsd = amount => amount > 0 ? `$${Number(amount).toFixed(2)}` : 'Miễn phí';
  const fmtRate = rate => rate > 0 ? `$${Number(rate).toFixed(2)}/km²` : '$0/km²';
  const distance = value => `${Number(value).toLocaleString('vi-VN', {maximumFractionDigits:1})} km`;
  const direction = value => ({ascending:'Bay lên', descending:'Bay xuống'})[value];

  let request = null;
  let catalogController = null;
  let pricingController = null;
  let pricingTimer = null;
  let loadingProvider = null;
  let activeProviderId = 'esa_optical';
  let response = null;
  let query = null;
  let rowId = null;
  let activeCartItemId = null;
  let lastReceipt = null;
  let pricingAreaKm2 = null;
  let configuredPricingApis = [];
  let pricingQuotes = new Map();
  let cart = loadCart();

  function loadCart() {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function persistCart() {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch { /* storage may be unavailable */ }
    syncCartBadge();
  }

  function syncCartBadge() {
    cartBadge.textContent = String(cart.length);
    cartBadge.hidden = cart.length === 0;
  }

  const start = get('taskingStart');
  const startTime = get('taskingStartTime');
  const end = get('taskingEnd');
  const endTime = get('taskingEndTime');
  const tzInfo = get('taskingTzInfo');
  const nowInfo = get('taskingNowInfo');
  const windowSummary = get('taskingWindowSummary');

  const initNow = new Date();
  const earliestStart = new Date(Math.ceil((initNow.getTime() + 15 * 60000) / (5 * 60000)) * (5 * 60000));
  const defaultEnd = new Date(earliestStart.getTime() + 6 * 86400000);
  const maxDate = new Date(initNow.getTime() + 14 * 86400000);
  start.min = end.min = formatLocalDate(initNow);
  start.max = end.max = formatLocalDate(maxDate);
  start.value = formatLocalDate(earliestStart);
  startTime.value = formatLocalTime(earliestStart);
  end.value = formatLocalDate(defaultEnd);
  endTime.value = formatLocalTime(defaultEnd);

  function parseLocalDateTime(dateStr, timeStr) {
    if (!dateStr || !timeStr) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    if (![y, m, d, hh, mm].every(Number.isFinite)) return null;
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }

  function selectedTimeWindow() {
    const startDt = parseLocalDateTime(start.value, startTime.value || '00:00');
    const endDt = parseLocalDateTime(end.value, endTime.value || '23:59');
    if (!startDt || !endDt) return {error: 'Chọn đầy đủ ngày và giờ bắt đầu / kết thúc.'};
    const now = new Date();
    const durationMs = endDt.getTime() - startDt.getTime();
    if (durationMs <= 0) return {startDt, endDt, durationMs, error: 'Thời điểm kết thúc phải sau thời điểm bắt đầu.'};
    if (endDt.getTime() <= now.getTime()) return {startDt, endDt, durationMs, error: 'Thời điểm kết thúc phải từ hiện tại trở đi.'};
    if (endDt.getTime() - now.getTime() > 14 * 86400000 + 60000) {
      return {startDt, endDt, durationMs, error: 'Chỉ dự báo tối đa 14 ngày kể từ hiện tại.'};
    }
    return {
      startDt,
      endDt,
      durationMs,
      startIso: startDt.toISOString(),
      endIso: endDt.toISOString(),
      startUtcDate: startDt.toISOString().slice(0, 10),
      endUtcDate: endDt.toISOString().slice(0, 10),
      error: '',
    };
  }

  function formatDurationLabel(ms) {
    const totalMinutes = Math.max(1, Math.round(ms / 60000));
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const mins = totalMinutes % 60;
    const parts = [];
    if (days > 0) parts.push(`${days} ngày`);
    if (hours > 0) parts.push(`${hours} giờ`);
    if (days === 0 && mins > 0) parts.push(`${mins} phút`);
    return parts.join(' ') || '1 phút';
  }

  function syncTimeMeta() {
    const now = new Date();
    const earliest = new Date(Math.ceil((now.getTime() + 15 * 60000) / (5 * 60000)) * (5 * 60000));
    tzInfo.textContent = `Múi giờ hiển thị: ${localTzName} (${tzOffsetLabel(now)})`;
    nowInfo.textContent = `Hiện tại: ${localFmt.format(now)} · Sớm nhất: ${localFmt.format(earliest)}`;
    const win = selectedTimeWindow();
    if (win.error) {
      windowSummary.textContent = `⚠ ${win.error}`;
      windowSummary.classList.add('is-error');
    } else {
      windowSummary.textContent = `Cửa sổ thời gian đã chọn: ${formatDurationLabel(win.durationMs)}`;
      windowSummary.classList.remove('is-error');
    }
  }

  const selectedSensor = () => form.elements.taskingSensor.value;
  const activeProvider = () => providerById.get(activeProviderId);
  const activeModeFor = provider => {
    const modeId = modeByProvider.get(provider.id);
    return provider.modes.find(m => m.id === modeId) || provider.modes[0];
  };
  const activePolarizationFor = provider => {
    if (!provider?.polarizations?.length) return null;
    const saved = polarizationByProvider.get(provider.id);
    return provider.polarizations.includes(saved) ? saved : provider.polarizations[0];
  };
  const activeLookDirectionFor = provider => {
    if (!provider?.lookDirections?.length) return null;
    const saved = lookDirectionByProvider.get(provider.id);
    return provider.lookDirections.includes(saved) ? saved : provider.lookDirections[0];
  };
  const lookDirectionLabelFor = (provider, code) => {
    if (!code) return null;
    if (provider?.lookDirections?.length === 1 && code === 'right') return 'Nhìn phải (cố định)';
    return LOOK_DIRECTION_LABELS[code] || code;
  };
  const currentPreset = () => {
    const sensor = selectedSensor();
    const list = RESOLUTION_PRESETS[sensor] || [];
    const chosenId = resolutionPresetBySensor[sensor] || 'all';
    return list.find(item => item.id === chosenId) || list[0];
  };
  const activeSelection = () => {
    if (!selectionByProvider.has(activeProviderId)) selectionByProvider.set(activeProviderId, new Set());
    return selectionByProvider.get(activeProviderId);
  };

  function currentRoiAreaKm2() {
    const shared = window.RoiArea?.currentKm2?.();
    if (shared != null) return shared;
    const mode = get('selection_mode')?.value;
    if (mode === 'rectangle') {
      try {
        const rect = rectangleEditor.get();
        if (rect && rect.width_m > 0 && rect.height_m > 0) return (rect.width_m * rect.height_m) / 1e6;
      } catch { /* incomplete rectangle */ }
    }
    if (mode === 'point' && typeof pointRoiPolygon === 'function' && pointRoiPolygon()) {
      const r = parseFloat(get('radius_m')?.value);
      if (Number.isFinite(r) && r > 0) return ((2 * r) * (2 * r)) / 1e6;
    }
    return null;
  }

  function resolvedAreaKm2() {
    if (pricingAreaKm2 != null) return pricingAreaKm2;
    return currentRoiAreaKm2();
  }

  function localQuoteFor(provider, areaKm2) {
    const mode = activeModeFor(provider);
    if (provider.isFree) {
      return {
        provider_id: provider.id,
        mode_id: mode.id,
        mode_label: mode.label,
        resolution_label: mode.resolution,
        price_per_km2: 0,
        billable_area_km2: areaKm2 != null ? Number(areaKm2.toFixed(2)) : 0,
        min_area_km2: 0,
        max_area_km2: null,
        total_usd: 0,
        currency: 'USD',
        pricing_source: 'open_data',
        is_live: true,
        source_label: 'Dữ liệu mở (Miễn phí)',
        warning: null,
      };
    }
    const minArea = mode.minAreaKm2 || 0;
    const billable = Math.max(areaKm2 || 0, minArea);
    const total = Number(((mode.pricePerKm2 || 0) * billable).toFixed(2));
    return {
      provider_id: provider.id,
      mode_id: mode.id,
      mode_label: mode.label,
      resolution_label: mode.resolution,
      price_per_km2: mode.pricePerKm2 || 0,
      billable_area_km2: Number(billable.toFixed(2)),
      min_area_km2: minArea,
      max_area_km2: mode.maxAreaKm2,
      total_usd: total,
      currency: 'USD',
      pricing_source: 'reference',
      is_live: false,
      source_label: 'Giá tham chiếu theo km²',
      warning: null,
    };
  }

  function effectiveQuoteFor(provider) {
    const mode = activeModeFor(provider);
    const live = pricingQuotes.get(provider.id);
    if (live && (!live.mode_id || live.mode_id === mode.id)) return live;
    return localQuoteFor(provider, resolvedAreaKm2());
  }

  function areaWarningFor(provider, areaKm2, hasRoi, quote) {
    if (!hasRoi) return 'Chưa chọn vùng ROI trên bản đồ';
    if (areaKm2 == null) return '';
    const mode = activeModeFor(provider);
    const minArea = quote?.min_area_km2 ?? mode.minAreaKm2;
    const maxArea = quote?.max_area_km2 ?? mode.maxAreaKm2;
    if (minArea && areaKm2 < minArea) {
      return `ROI nhỏ hơn mức tối thiểu (${minArea} km²) · tạm tính theo ${minArea} km²`;
    }
    if (maxArea && areaKm2 > maxArea) {
      return `ROI lớn hơn mức khuyến nghị thương mại (${maxArea.toLocaleString('vi-VN')} km²)`;
    }
    return '';
  }

  function updatePricingNote(customMessage = '') {
    const note = get('taskingPricingNote');
    const summary = get('taskingPricingSummary');
    const link = get('taskingPricingConfigLink');
    if (!note || !summary) return;
    if (link) {
      const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
      link.hidden = !isLocal;
      link.textContent = configuredPricingApis.length ? 'Quản lý API Key' : 'Nhập API Key';
    }
    if (customMessage) {
      note.classList.remove('is-live');
      summary.textContent = customMessage;
      return;
    }
    if (configuredPricingApis.length) {
      note.classList.add('is-live');
      const labels = configuredPricingApis.map(id => id.toUpperCase()).join(', ');
      summary.textContent = `Đã kết nối API báo giá trực tiếp: ${labels}.`;
    } else {
      note.classList.remove('is-live');
      summary.textContent = 'Đơn giá tham chiếu theo km² (tự động tính theo diện tích ROI).';
    }
  }

  async function refreshPricing() {
    if (get('workspaceTasking')?.hidden) return;
    pricingController?.abort();
    const controller = new AbortController();
    pricingController = controller;
    const sensor = selectedSensor();
    const hasRoi = Boolean(get('workspaceRoiSummary')?.textContent);
    let roiGeometry = null;
    if (hasRoi && window.RoiExport?.current) {
      try {
        const fc = await window.RoiExport.current();
        if (controller.signal.aborted) return;
        roiGeometry = fc?.features?.[0]?.geometry || null;
      } catch {
        roiGeometry = null;
      }
    }
    const localArea = currentRoiAreaKm2();
    const modesPayload = {};
    const polsPayload = {};
    const looksPayload = {};
    for (const provider of (PROVIDERS[sensor] || [])) {
      modesPayload[provider.id] = activeModeFor(provider).id;
      const pol = activePolarizationFor(provider);
      if (pol) polsPayload[provider.id] = pol;
      const look = activeLookDirectionFor(provider);
      if (look) looksPayload[provider.id] = look;
    }
    const payload = {sensor, modes: modesPayload};
    if (Object.keys(polsPayload).length) payload.polarizations = polsPayload;
    if (Object.keys(looksPayload).length) payload.look_directions = looksPayload;
    if (roiGeometry) payload.roi = roiGeometry;
    else if (localArea != null) payload.area_km2 = Number(localArea.toFixed(4));

    try {
      const res = await fetch('/api/tasking/pricing', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (res.status === 404) {
        pricingQuotes = new Map();
        pricingAreaKm2 = localArea;
        configuredPricingApis = [];
        updatePricingNote('Đơn giá tham chiếu theo km² (khởi động lại backend để bật API báo giá).');
        syncSummaries();
        return;
      }
      if (!res.ok) throw new Error('pricing_unavailable');
      const data = await res.json();
      if (controller.signal.aborted || selectedSensor() !== sensor) return;
      pricingAreaKm2 = data.area_km2 != null ? Number(data.area_km2) : localArea;
      configuredPricingApis = Array.isArray(data.configured_apis) ? data.configured_apis : [];
      pricingQuotes = new Map(Object.entries(data.quotes || {}));
      const firstWarn = [...pricingQuotes.values()].find(q => q && q.warning)?.warning || '';
      updatePricingNote(firstWarn);
      syncSummaries();
    } catch (error) {
      if (controller.signal.aborted) return;
      pricingQuotes = new Map();
      pricingAreaKm2 = localArea;
      updatePricingNote();
      syncSummaries();
    } finally {
      if (pricingController === controller) pricingController = null;
    }
  }

  function schedulePricingRefresh(immediate = false) {
    clearTimeout(pricingTimer);
    if (immediate) {
      refreshPricing();
      return;
    }
    pricingTimer = setTimeout(() => { refreshPricing(); }, 220);
  }

  function selectedSatelliteIds() {
    const items = catalogCache.get(activeProviderId) || [];
    const chosen = selectionByProvider.get(activeProviderId);
    if (!chosen) return [];
    return items.filter(item => chosen.has(item.id)).map(item => item.id);
  }

  function renderPolarizationOptions() {
    const sensor = selectedSensor();
    const provider = activeProvider();
    if (sensor !== 'sar' || !provider?.polarizations?.length) {
      polarizationField.hidden = true;
      polarizationOptions.replaceChildren();
    } else {
      polarizationField.hidden = false;
      polarizationLabel.textContent = `Phân cực SAR (${provider.shortName})`;
      const activePol = activePolarizationFor(provider);
      polarizationOptions.replaceChildren(...provider.polarizations.map(pol => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.role = 'radio';
        btn.className = 'tasking-pol-btn';
        btn.dataset.polarization = pol;
        btn.setAttribute('aria-checked', String(pol === activePol));
        btn.textContent = pol;
        btn.addEventListener('click', () => {
          polarizationByProvider.set(provider.id, pol);
          for (const item of polarizationOptions.querySelectorAll('.tasking-pol-btn')) {
            item.setAttribute('aria-checked', String(item.dataset.polarization === pol));
          }
          syncSummaries();
          schedulePricingRefresh(true);
        });
        return btn;
      }));
    }

    if (sensor !== 'sar' || !provider?.lookDirections?.length) {
      lookDirectionField.hidden = true;
      lookDirectionOptions.replaceChildren();
      return;
    }
    lookDirectionField.hidden = false;
    lookDirectionLabel.textContent = `Hướng nhìn SAR (${provider.shortName})`;
    const activeLook = activeLookDirectionFor(provider);
    lookDirectionOptions.replaceChildren(...provider.lookDirections.map(code => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'radio';
      btn.className = 'tasking-pol-btn';
      btn.dataset.lookDirection = code;
      btn.setAttribute('aria-checked', String(code === activeLook));
      btn.textContent = lookDirectionLabelFor(provider, code);
      btn.addEventListener('click', () => {
        lookDirectionByProvider.set(provider.id, code);
        for (const item of lookDirectionOptions.querySelectorAll('.tasking-pol-btn')) {
          item.setAttribute('aria-checked', String(item.dataset.lookDirection === code));
        }
        syncSummaries();
        schedulePricingRefresh(true);
      });
      return btn;
    }));
  }

  function syncSummaries() {
    syncTimeMeta();
    const sensor = selectedSensor();
    const sensorLabel = sensor === 'sar' ? 'SAR' : 'Quang học';
    cloudField.hidden = sensor === 'sar';
    const provider = activeProvider();
    const activeMode = activeModeFor(provider);
    const activePol = activePolarizationFor(provider);
    const activeLook = activeLookDirectionFor(provider);
    const activeLookText = activeLook && activeLook !== 'any' ? LOOK_DIRECTION_LABELS[activeLook] : null;
    const activeQuote = effectiveQuoteFor(provider);
    const preset = currentPreset();
    const parts = [
      sensorLabel,
      preset?.short || activeMode.shortLabel,
      activePol,
      activeLookText,
      `${fmtShortDateTime(start.value, startTime.value)} – ${fmtShortDateTime(end.value, endTime.value)}`,
    ];
    if (sensor === 'optical') parts.push(`Mây ≤ ${maxCloudSelect.value}%`);
    get('taskingPrefsSummary').textContent = parts.filter(Boolean).join(' · ');

    const satIds = selectedSatelliteIds();
    const advParts = [
      loadingProvider === activeProviderId ? 'Đang tải vệ tinh…' : `${satIds.length} vệ tinh`,
      `Góc ≤ ${offNadirSelect.value}°`,
      RECURRING_LABELS[recurringSelect.value],
    ];
    get('taskingAdvancedSummary').textContent = advParts.join(' · ');

    const roiText = get('workspaceRoiSummary')?.textContent || '';
    const areaKm2 = resolvedAreaKm2();
    const footerRate = provider.isFree ? 'Dữ liệu mở' : fmtRate(activeQuote.price_per_km2);
    const footerAreaParts = [areaKm2 != null ? fmtKm2(areaKm2) : (roiText || 'Chưa chọn ROI'), footerRate, activePol, activeLookText].filter(Boolean);
    get('taskingFooterArea').textContent = footerAreaParts.join(' · ');
    get('taskingFooterOffer').textContent = `${provider.shortName} · ${activeMode.shortLabel} · ${fmtUsd(activeQuote.total_usd)}`;

    const hasRoi = Boolean(roiText);
    for (const row of providerOptions.querySelectorAll('.tasking-offer-row')) {
      const p = providerById.get(row.dataset.providerId);
      if (!p) continue;
      const mode = activeModeFor(p);
      const q = effectiveQuoteFor(p);
      const tierNode = row.querySelector('.tasking-offer-tier');
      const unitNode = row.querySelector('.tasking-offer-unit');
      const sourceNode = row.querySelector('.tasking-offer-source');
      const resNode = row.querySelector('.tasking-offer-res');
      const areaNode = row.querySelector('.tasking-offer-area');
      const warnNode = row.querySelector('.tasking-offer-warn');

      if (tierNode) {
        tierNode.textContent = fmtUsd(q.total_usd);
        tierNode.className = 'tasking-offer-tier'
          + (p.isFree ? ' is-free' : (q.is_live ? ' is-live' : ''));
      }
      if (unitNode) {
        unitNode.textContent = fmtRate(q.price_per_km2);
      }
      if (sourceNode) {
        sourceNode.textContent = p.isFree ? 'Dữ liệu mở' : (q.is_live ? `● ${q.source_label}` : 'Tham chiếu');
        sourceNode.className = 'tasking-offer-source' + (!p.isFree && q.is_live ? ' is-live' : '');
      }
      if (resNode) {
        resNode.textContent = q.resolution_label || mode.resolution;
      }
      for (const pill of row.querySelectorAll('.tasking-mode-pill')) {
        pill.setAttribute('aria-pressed', String(pill.dataset.modeId === mode.id));
      }
      if (areaNode) {
        if (p.isFree) {
          areaNode.textContent = p.areaLabel;
        } else if (areaKm2 != null) {
          areaNode.textContent = `Tính ${fmtKm2(q.billable_area_km2)} (tối thiểu ${q.min_area_km2} km²)`;
        } else {
          const maxLabel = q.max_area_km2 ? ` – ${q.max_area_km2.toLocaleString('vi-VN')} km²` : '+';
          areaNode.textContent = `Khuyến nghị: ${q.min_area_km2} km²${maxLabel}`;
        }
      }
      if (warnNode) {
        const msg = areaWarningFor(p, areaKm2, hasRoi, q);
        warnNode.textContent = msg ? `⚠ ${msg}` : '';
        warnNode.hidden = !msg;
      }
    }
  }

  function syncSatelliteSummary() {
    if (loadingProvider === activeProviderId) {
      get('taskingSatelliteSummary').textContent = `Đang tải vệ tinh ${activeProvider().shortName}…`;
      syncSummaries();
      return;
    }
    const items = catalogCache.get(activeProviderId);
    if (!items) {
      get('taskingSatelliteSummary').textContent = 'Chưa tải được danh sách vệ tinh';
      syncSummaries();
      return;
    }
    const chosen = activeSelection();
    const names = items.filter(item => chosen.has(item.id)).map(item => item.name);
    let summary;
    if (!names.length) summary = 'Chọn vệ tinh';
    else if (names.length > 3) summary = `${names.length}/${items.length} vệ tinh đã chọn`;
    else summary = names.join(' · ');
    get('taskingSatelliteSummary').textContent = summary;
    syncSummaries();
  }

  function syncSatelliteLimits() {
    const chosen = activeSelection();
    const atLimit = chosen.size >= MAX_SATELLITES;
    for (const input of satelliteList.querySelectorAll('input[name="satellite"]')) {
      input.disabled = !input.checked && atLimit;
    }
    const total = (catalogCache.get(activeProviderId) || []).length;
    satelliteCount.textContent = total > MAX_SATELLITES
      ? `${chosen.size}/${MAX_SATELLITES} (tối đa)`
      : `${chosen.size}/${total}`;
    satelliteAll.textContent = total > MAX_SATELLITES ? `Chọn ${MAX_SATELLITES} đầu` : 'Chọn tất cả';
    syncSatelliteSummary();
  }

  function setCatalogState(message, retry = false) {
    satelliteState.hidden = !message;
    satelliteStatus.textContent = message;
    satelliteRetry.hidden = !retry;
  }

  function renderSatelliteList() {
    const legendNode = satelliteList.querySelector('legend');
    const items = catalogCache.get(activeProviderId) || [];
    const chosen = activeSelection();
    const filterText = satelliteFilter.value.trim().toLowerCase();
    const visible = filterText
      ? items.filter(item => item.name.toLowerCase().includes(filterText))
      : items;

    satelliteToolbar.hidden = items.length <= 5;
    const nodes = visible.map(item => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'satellite';
      input.value = item.id;
      input.checked = chosen.has(item.id);
      label.append(input, ' ' + item.name);
      return label;
    });
    satelliteList.replaceChildren(legendNode, ...nodes);
    if (items.length && !visible.length) {
      setCatalogState('Không có vệ tinh khớp từ khóa.');
    } else if (items.length) {
      setCatalogState('');
    }
    syncSatelliteLimits();
  }

  async function loadProviderSatellites(providerId, force = false) {
    const provider = providerById.get(providerId);
    if (!provider) return;
    catalogController?.abort();
    catalogController = null;
    loadingProvider = null;

    if (!force && catalogCache.has(providerId)) {
      setCatalogState('');
      renderSatelliteList();
      return;
    }
    if (!provider.dynamic) {
      catalogCache.set(providerId, provider.satellites || []);
      setCatalogState('');
      renderSatelliteList();
      return;
    }

    const controller = new AbortController();
    catalogController = controller;
    loadingProvider = providerId;
    satelliteToolbar.hidden = true;
    satelliteList.replaceChildren(satelliteList.querySelector('legend'));
    setCatalogState(`Đang tải danh sách vệ tinh ${provider.shortName} từ CelesTrak…`);
    syncSatelliteSummary();
    try {
      const res = await fetch(`/api/tasking/satellites?provider=${encodeURIComponent(providerId)}`, {
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted || activeProviderId !== providerId) return;
      if (res.status === 404) {
        throw new Error('Server đang chạy bản cũ (chưa có /api/tasking/satellites). Hãy khởi động lại server rồi bấm Thử lại.');
      }
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `Không tải được danh sách ${provider.shortName}.`);
      const items = Array.isArray(data.satellites) ? data.satellites : [];
      catalogCache.set(providerId, items);
      if (!selectionByProvider.has(providerId)) {
        selectionByProvider.set(providerId, new Set(items.slice(0, DEFAULT_DYNAMIC_SELECT).map(item => item.id)));
      }
      loadingProvider = null;
      catalogController = null;
      if (!items.length) {
        setCatalogState(`Hiện chưa có vệ tinh ${provider.shortName} hoạt động trong dữ liệu CelesTrak.`, true);
      } else {
        setCatalogState('');
      }
      renderSatelliteList();
    } catch (error) {
      if (controller.signal.aborted || activeProviderId !== providerId) return;
      loadingProvider = null;
      catalogController = null;
      setCatalogState(error.message || `Không tải được danh sách vệ tinh ${provider.shortName}.`, true);
      syncSatelliteSummary();
    }
  }

  function syncResolutionPresetSelect() {
    const sensor = selectedSensor();
    resolutionLabel.textContent = sensor === 'sar' ? 'Chế độ chụp / Độ phân giải SAR' : 'Độ phân giải sản phẩm';
    const presets = RESOLUTION_PRESETS[sensor] || [];
    const chosenId = resolutionPresetBySensor[sensor] || 'all';
    resolutionPresetSelect.replaceChildren(...presets.map(preset => {
      const option = document.createElement('option');
      option.value = preset.id;
      option.textContent = preset.label;
      option.selected = preset.id === chosenId;
      return option;
    }));
  }

  function renderProviders() {
    syncResolutionPresetSelect();
    const sensor = selectedSensor();
    const preset = currentPreset();
    const allList = PROVIDERS[sensor] || [];
    const list = preset?.modes
      ? allList.filter(provider => Object.hasOwn(preset.modes, provider.id))
      : allList;
    if (!list.some(p => p.id === activeProviderId)) {
      const preferred = lastProviderBySensor[sensor];
      activeProviderId = list.some(p => p.id === preferred) ? preferred : list[0]?.id;
    }
    lastProviderBySensor[sensor] = activeProviderId;
    providerOptions.replaceChildren(...list.map(provider => {
      const label = document.createElement('label');
      label.className = 'tasking-offer-row';
      label.dataset.providerId = provider.id;

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'taskingProvider';
      input.value = provider.id;
      input.checked = provider.id === activeProviderId;

      const dot = document.createElement('span');
      dot.className = 'tasking-offer-radio';
      dot.setAttribute('aria-hidden', 'true');

      const name = document.createElement('span');
      name.className = 'tasking-offer-name';
      name.textContent = provider.name;

      const priceCol = document.createElement('span');
      priceCol.className = 'tasking-offer-price-col';

      const tier = document.createElement('span');
      tier.className = 'tasking-offer-tier' + (provider.isFree ? ' is-free' : '');

      const unit = document.createElement('span');
      unit.className = 'tasking-offer-unit';

      const source = document.createElement('span');
      source.className = 'tasking-offer-source';

      priceCol.append(tier, unit, source);

      const mode = activeModeFor(provider);
      const res = document.createElement('span');
      res.className = 'tasking-offer-res';
      res.textContent = mode.resolution;

      const nodes = [input, dot, name, priceCol, res];
      if (provider.modes.length > 1) {
        const pills = document.createElement('div');
        pills.className = 'tasking-mode-pills';
        pills.setAttribute('role', 'group');
        pills.setAttribute('aria-label', `Chế độ chụp / độ phân giải ${provider.shortName}`);
        for (const item of provider.modes) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tasking-mode-pill';
          btn.dataset.providerId = provider.id;
          btn.dataset.modeId = item.id;
          btn.setAttribute('aria-pressed', String(item.id === mode.id));
          btn.textContent = item.shortLabel;
          btn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const providerChanged = activeProviderId !== provider.id;
            modeByProvider.set(provider.id, item.id);
            activeProviderId = provider.id;
            lastProviderBySensor[selectedSensor()] = provider.id;
            const radio = label.querySelector('input[name="taskingProvider"]');
            if (radio) radio.checked = true;
            if (providerChanged) {
              satelliteFilter.value = '';
              satellitePicker.open = false;
              loadProviderSatellites(activeProviderId);
              renderPolarizationOptions();
              invalidate();
            }
            syncSummaries();
            schedulePricingRefresh(true);
          });
          pills.append(btn);
        }
        nodes.push(pills);
      }

      const area = document.createElement('span');
      area.className = 'tasking-offer-area';
      area.textContent = provider.areaLabel;

      const warn = document.createElement('span');
      warn.className = 'tasking-offer-warn';
      warn.hidden = true;

      nodes.push(area, warn);
      label.append(...nodes);
      return label;
    }));
    satelliteFilter.value = '';
    satellitePicker.open = false;
    loadProviderSatellites(activeProviderId);
    renderPolarizationOptions();
    syncSummaries();
    schedulePricingRefresh(true);
  }

  function closeModal(restoreFocus = false) {
    modalBackdrop.hidden = true;
    review.hidden = true;
    cartModal.hidden = true;
    if (restoreFocus) {
      if (!planButton.hidden) planButton.focus();
      else cartBtn.focus();
    }
  }

  function openModal(target) {
    modalBackdrop.hidden = false;
    review.hidden = target !== review;
    cartModal.hidden = target !== cartModal;
    satellitePicker.open = false;
  }

  function showSection(section) {
    if (section === review || section === cartModal) {
      openModal(section);
      return;
    }
    closeModal(false);
    for (const panel of [form, results]) panel.hidden = panel !== section;
    search.hidden = section !== form;
    planButton.hidden = false;
    filters.hidden = !response;
    filters.textContent = section === form ? 'Kết quả' : 'Bộ lọc';
    filters.setAttribute('aria-controls', section === form ? results.id : form.id);
    if (section !== form) satellitePicker.open = false;
  }

  function invalidate() {
    request?.abort();
    request = response = query = rowId = null;
    search.disabled = false;
    showSection(form);
    legend.hidden = true;
    overlay.clearLayers();
    status.textContent = '';
  }

  function paint(data, name) {
    overlay.clearLayers();
    const hasTrack = Boolean(data.track?.coordinates.length);
    const hasFootprint = Boolean(data.footprint);
    legend.hidden = !hasTrack && !hasFootprint;
    get('taskingTrackKey').hidden = !hasTrack;
    get('taskingFootprintKey').hidden = !hasFootprint;
    get('taskingMapLabel').textContent = name;
    const geometry = query.roi;
    const polygon = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates[0];
    const lon = polygon[0][0][0];
    const anchor = lon + 360 * Math.round((map.getCenter().lng - lon) / 360);
    const coordsToLatLng = ([x, y]) => L.latLng(y, x + 360 * Math.round((anchor - x) / 360));
    if (hasFootprint) {
      overlay.addLayer(L.geoJSON(data.footprint, {
        pane:'tasking-footprint',
        interactive:false,
        coordsToLatLng,
        style:{className:'tasking-footprint', color:'#9333ea', weight:2, fillOpacity:0.18},
      }));
    }
    if (hasTrack) {
      overlay.addLayer(L.geoJSON(data.track, {
        pane:'tasking-track',
        interactive:false,
        coordsToLatLng,
        style:{className:'tasking-track', color:'#38bdf8', weight:4, dashArray:'10 7'},
      }));
    }
    get('taskingFit').textContent = hasTrack ? 'Xem toàn đường bay' : 'Xem vùng chụp';
  }

  function makeRow(text, badge, details, activate) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tasking-row';
    button.setAttribute('aria-pressed', 'false');
    const title = document.createElement('span');
    title.className = 'tasking-row-title';
    title.textContent = text;
    const label = document.createElement('span');
    label.className = 'tasking-kind';
    label.textContent = badge;
    const desc = document.createElement('span');
    desc.className = 'hint';
    desc.textContent = details;
    button.append(title, label, desc);
    button.addEventListener('click', activate);
    return button;
  }

  const currentRow = () => response?.opportunities.find(item => item.id === rowId);
  const currentSatellite = key => response?.satellites.find(item => item.satellite_id === key);

  function nameFor(row) {
    return currentSatellite(row.satellite_id)?.name || row.satellite_id;
  }

  function kindFor(row) {
    return row.kind === 'planned' ? 'Lịch thu nhận Copernicus' : 'Lượt bay dự kiến gần ROI';
  }

  function periodFor(row) {
    return [fmt(row.start), row.end ? fmt(row.end) : null].filter(Boolean).join(' – ');
  }

  function likelihoodFor(row) {
    if (row.kind === 'planned') return '95% (theo lịch KML)';
    const dist = Number(row.distance_km);
    if (!Number.isFinite(dist)) return 'Ước lượng theo SGP4';
    const score = Math.max(55, Math.min(92, Math.round(92 - dist * 0.08)));
    return `~${score}% (cách ${distance(dist)})`;
  }

  function syncPressed(list, index) {
    [...list.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  }

  function selectRow(row, index) {
    rowId = row.id;
    planButton.hidden = false;
    syncPressed(satelliteRows, -1);
    syncPressed(opportunities, index);
    paint(row, nameFor(row));
  }

  function selectSatellite(satellite, index) {
    rowId = null;
    syncPressed(satelliteRows, index);
    syncPressed(opportunities, -1);
    paint(satellite, satellite.name);
  }

  function renderRows() {
    const warningItems = response.warnings.map(warning => {
      const item = document.createElement('li');
      item.textContent = warning;
      return item;
    });
    get('taskingWarnings').replaceChildren(...warningItems);
    const supplied = response.opportunities.length;
    const published = response.opportunities.filter(row => row.kind === 'planned').length;
    get('taskingCount').textContent = supplied
      ? `${published} dải chụp theo lịch · ${supplied - published} lượt bay dự kiến${response.total > supplied ? ` · Hiện ${supplied}/${response.total}` : ''}`
      : 'Chưa có vùng chụp giao ROI hoặc lượt bay gần ROI trong dữ liệu hiện có.';
    satelliteRows.replaceChildren(...response.satellites.map((satellite, index) => {
      const button = makeRow(satellite.name, satellite.track ? 'Đường bay gần ROI nhất' : 'Thiếu dữ liệu quỹ đạo',
        satellite.time ? `${fmt(satellite.time)} · ${distance(satellite.distance_km)} đến điểm đại diện ROI. Mốc OMM: ${fmt(satellite.epoch)}.` : '',
        () => selectSatellite(satellite, index));
      button.disabled = !satellite.track;
      return button;
    }));
    opportunities.replaceChildren(...response.opportunities.map((row, index) => {
      const period = row.kind === 'planned' ? `Dải chụp ${periodFor(row)}` : periodFor(row);
      const details = [period, direction(row.direction), row.mode,
        row.kind === 'predicted' ? `${distance(row.distance_km)} đến điểm đại diện ROI` : null].filter(Boolean).join(' · ');
      return makeRow(nameFor(row), kindFor(row), details, () => selectRow(row, index));
    }));
    get('taskingSatelliteDetails').open = !supplied;
  }

  function buildOrderRecord(row, directContext = null) {
    const provider = activeProvider();
    const mode = activeModeFor(provider);
    const pol = activePolarizationFor(provider);
    const look = activeLookDirectionFor(provider);
    const lookLabel = look ? (LOOK_DIRECTION_LABELS[look] || look) : null;
    const quote = effectiveQuoteFor(provider);
    const sensor = selectedSensor();
    const isDirect = !row;
    const satellite = row ? currentSatellite(row.satellite_id) : null;
    const areaKm2 = resolvedAreaKm2();
    const roiSummary = get('workspaceRoiSummary')?.textContent || 'ROI đã chọn';
    const orderPrefix = isDirect ? provider.shortName : nameFor(row);
    const titleParts = [orderPrefix, mode.shortLabel, pol, look && look !== 'any' ? lookLabel : null, roiSummary].filter(Boolean);
    return {
      cart_id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      simulation: true,
      assignment_mode: isDirect ? 'auto_constellation' : 'specific_pass',
      order_name: titleParts.join(' · '),
      saved_at: new Date().toISOString(),
      location_label: roiSummary,
      sensor,
      provider: provider.shortName,
      provider_name: provider.name,
      imaging_mode: mode.id,
      imaging_mode_label: mode.label,
      polarization: pol,
      look_direction: look,
      look_direction_label: lookLabel,
      resolution_class: quote.resolution_label || mode.resolution,
      estimated_usd: quote.total_usd || 0,
      price_per_km2: quote.price_per_km2 || 0,
      billable_area_km2: quote.billable_area_km2 || 0,
      pricing_source: quote.pricing_source,
      pricing_source_label: quote.source_label,
      pricing_is_live: Boolean(quote.is_live),
      area_km2: areaKm2 != null ? Number(areaKm2.toFixed(4)) : null,
      preferences: {
        max_cloud_pct: sensor === 'optical' ? Number(maxCloudSelect.value) : null,
        max_off_nadir_deg: Number(offNadirSelect.value),
        recurring: recurringSelect.value,
        imaging_mode: mode.id,
        polarization: pol,
        look_direction: look,
      },
      roi: isDirect ? directContext.roi : query.roi,
      start_date: isDirect ? directContext.startUtcDate : query.start_date,
      end_date: isDirect ? directContext.endUtcDate : query.end_date,
      start_at: isDirect ? directContext.startIso : query.start_at,
      end_at: isDirect ? directContext.endIso : query.end_at,
      satellite: isDirect
        ? {
            id: `${provider.id}:auto`,
            name: `${provider.shortName} (Tự động chọn vệ tinh)`,
            orbit_epoch: null,
            acquisition_window: null,
          }
        : {
            id: row.satellite_id,
            name: nameFor(row),
            orbit_epoch: satellite?.epoch,
            acquisition_window: satellite?.schedule,
          },
      opportunity: row || null,
      sources: {
        track: isDirect ? 'Hãng tự lập lịch phù hợp' : 'CelesTrak / SGP4',
        footprint: row?.kind === 'planned' ? 'Copernicus KML' : null,
        pricing: quote.source_label,
      },
    };
  }

  function downloadJson(payload, filename) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function populateOrderModal(item, row) {
    const provider = activeProvider();
    const sensor = item.sensor;
    const windowMs = (item.start_at && item.end_at)
      ? Math.max(60000, new Date(item.end_at) - new Date(item.start_at))
      : Math.max(86400000, (new Date(item.end_date) - new Date(item.start_date)) + 86400000);
    const windowRangeLabel = (item.start_at && item.end_at)
      ? `${localFmt.format(new Date(item.start_at))} → ${localFmt.format(new Date(item.end_at))}`
      : `${fmtShortDate(item.start_date)} → ${fmtShortDate(item.end_date)}`;

    get('taskingOrderName').value = item.order_name;
    get('taskingReviewBadge').textContent = row ? kindFor(row) : 'Hãng tự chọn lượt chụp';
    get('taskingReviewDuration').textContent = `Cửa sổ ${formatDurationLabel(windowMs)} (${windowRangeLabel}):`;
    get('taskingReviewUtc').textContent = row
      ? periodFor(row)
      : `${fmt(item.start_at)} → ${fmt(item.end_at)}`;
    get('taskingReviewLocal').textContent = row
      ? [fmtLocal(row.start), row.end ? fmtLocal(row.end) : null].filter(Boolean).join(' – ')
      : `${fmtLocal(item.start_at)} → ${fmtLocal(item.end_at)}`;
    get('taskingReviewSubtotalLabel').textContent = `Tạm tính (${item.pricing_source_label || 'ước tính'})`;
    get('taskingReviewRateMeta').textContent = item.estimated_usd > 0
      ? `${fmtRate(item.price_per_km2)} × ${fmtKm2(item.billable_area_km2)}`
      : '$0/km² · Dữ liệu mở';
    get('taskingReviewTier').textContent = fmtUsd(item.estimated_usd);

    get('taskingSpecLocation').textContent = item.location_label;
    get('taskingSpecArea').textContent = item.area_km2 != null ? fmtKm2(item.area_km2) : 'Theo ranh giới ROI';
    get('taskingSpecSensor').textContent = sensor === 'sar' ? 'SAR (Radar)' : 'Quang học';
    get('taskingSpecResolution').textContent = item.resolution_class;
    get('taskingSpecProvider').textContent = row
      ? `${provider.shortName} · ${item.satellite.name}`
      : `${provider.shortName} · Tự động chọn vệ tinh`;
    if (sensor === 'optical') {
      get('taskingSpecSixthLabel').textContent = 'Mây tối đa';
      get('taskingSpecSixthValue').textContent = `${item.preferences.max_cloud_pct}%`;
    } else {
      get('taskingSpecSixthLabel').textContent = 'Chế độ / Phân cực / Góc nhìn';
      get('taskingSpecSixthValue').textContent = [
        item.imaging_mode_label || row?.mode,
        item.polarization,
        item.look_direction_label,
        row ? direction(row.direction) : null,
      ].filter(Boolean).join(' · ') || 'SAR';
    }
    get('taskingSpecLikelihood').textContent = row ? likelihoodFor(row) : 'Hãng tự tối ưu theo yêu cầu';
    get('taskingSpecOffNadir').textContent = `${item.preferences.max_off_nadir_deg}°`;
    get('taskingReviewText').textContent = row
      ? `${item.satellite.name} · ${kindFor(row)} · ${periodFor(row)}`
      : `${item.provider} · Hãng tự chọn lượt chụp · ${windowRangeLabel}`;

    const rec = item.preferences.recurring;
    get('taskingReviewRecurringBadge').textContent = RECURRING_LABELS[rec];
    for (const input of review.querySelectorAll('input[name="taskingModalRecurring"]')) {
      input.checked = input.value === rec;
    }
    get('taskingReviewRecurring').open = false;
  }

  function renderCartModal(showReceipt = false) {
    receiptNode.hidden = !showReceipt;
    if (showReceipt) {
      cartEmptyNode.hidden = true;
      cartItemsNode.replaceChildren();
      checkoutForm.hidden = true;
      return;
    }
    cartEmptyNode.hidden = cart.length > 0;
    checkoutForm.hidden = cart.length === 0;
    cartItemsNode.replaceChildren(...cart.map(item => {
      const card = document.createElement('article');
      card.className = 'tasking-cart-item';

      const top = document.createElement('div');
      top.className = 'tasking-cart-item-top';
      const title = document.createElement('span');
      title.className = 'tasking-cart-item-title';
      title.textContent = item.order_name;
      const price = document.createElement('span');
      price.className = 'tasking-cart-item-price';
      price.textContent = fmtUsd(item.estimated_usd);
      top.append(title, price);

      const meta = document.createElement('div');
      meta.className = 'tasking-cart-item-meta';
      const sensorLabel = item.sensor === 'sar' ? 'SAR' : 'Quang học';
      const areaTxt = item.area_km2 != null ? fmtKm2(item.area_km2) : item.location_label;
      const rateTxt = item.price_per_km2 > 0
        ? `${fmtRate(item.price_per_km2)} (${item.pricing_source_label || 'Tham chiếu'})`
        : null;
      meta.textContent = [
        `${item.provider} · ${item.satellite?.name || ''}`,
        [sensorLabel, item.imaging_mode_label, item.polarization, item.look_direction_label, areaTxt].filter(Boolean).join(' · '),
        rateTxt,
        item.opportunity?.start ? fmt(item.opportunity.start) : 'Hãng tự chọn lượt chụp',
        RECURRING_LABELS[item.preferences?.recurring || 'once'],
      ].filter(Boolean).join(' · ');

      const actions = document.createElement('div');
      actions.className = 'tasking-cart-item-actions';
      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'workspace-quiet';
      expBtn.textContent = 'Xuất JSON';
      expBtn.addEventListener('click', () => {
        downloadJson(item, `ke-hoach-tasking-${String(item.satellite?.id || 'order').replace(':', '-')}.json`);
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'workspace-quiet';
      delBtn.textContent = 'Xóa';
      delBtn.addEventListener('click', () => {
        cart = cart.filter(entry => entry.cart_id !== item.cart_id);
        persistCart();
        renderCartModal(false);
      });
      actions.append(expBtn, delBtn);

      card.append(top, meta, actions);
      return card;
    }));

    const totalUsd = cart.reduce((sum, item) => sum + (Number(item.estimated_usd) || 0), 0);
    get('taskingCartCountText').textContent = `${cart.length} đơn`;
    get('taskingCartSubtotal').textContent = fmtUsd(totalUsd);
    get('taskingCartTotal').textContent = fmtUsd(totalUsd);
    if (totalUsd === 0) get('taskingPaymentMethod').value = 'open_data';
    else if (get('taskingPaymentMethod').value === 'open_data') get('taskingPaymentMethod').value = 'invoice';
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    invalidate();
    if (loadingProvider === activeProviderId) {
      status.textContent = `Đang tải danh sách vệ tinh ${activeProvider().shortName}, vui lòng chờ…`;
      return;
    }
    const satellites = selectedSatelliteIds();
    const timeWin = selectedTimeWindow();
    if (!satellites.length || timeWin.error) {
      status.textContent = satellites.length ? timeWin.error : 'Chọn ít nhất một vệ tinh trong Tùy chọn nâng cao.';
      return;
    }
    if (!get('workspaceRoiSummary').textContent) {
      status.textContent = 'Chưa có vùng quan tâm. Chọn công cụ bên phải bản đồ để chọn hoặc vẽ ROI.';
      return;
    }
    const active = new AbortController();
    request = active;
    search.disabled = true;
    status.textContent = 'Đang tính đường bay và tra lịch thu nhận…';
    try {
      const roi = await window.RoiExport.current();
      if (active.signal.aborted) return;
      const body = {
        roi: roi.features[0].geometry,
        satellites,
        start_date: timeWin.startUtcDate,
        end_date: timeWin.endUtcDate,
        start_at: timeWin.startIso,
        end_at: timeWin.endIso,
      };
      const res = await fetch('/api/tasking/opportunities', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:active.signal,
      });
      const data = await res.json();
      if (active.signal.aborted) return;
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Không đọc được dữ liệu Tasking.');
      query = body;
      response = data;
      renderRows();
      status.textContent = '';
      const sensorLabel = selectedSensor() === 'sar' ? 'SAR' : 'Quang học';
      get('taskingResultsTitle').textContent = `Cơ hội chụp và lượt bay · ${sensorLabel} · ${activeProvider().shortName}`;
      showSection(results);
      if (window.SatelliteWorkspace.currentView() === 'tasking') get('taskingResultsTitle').focus();
    } catch (error) {
      if (!active.signal.aborted) status.textContent = error.message || 'Không tải được kết quả Tasking.';
    } finally {
      if (request === active) {
        request = null;
        search.disabled = false;
      }
    }
  });

  form.addEventListener('change', event => {
    const target = event.target;
    if (target.name === 'taskingSensor') {
      renderProviders();
      invalidate();
      return;
    }
    if (target === resolutionPresetSelect) {
      const sensor = selectedSensor();
      resolutionPresetBySensor[sensor] = target.value;
      const preset = currentPreset();
      if (preset?.modes) {
        for (const [pid, mid] of Object.entries(preset.modes)) {
          modeByProvider.set(pid, mid);
        }
      }
      renderProviders();
      invalidate();
      return;
    }
    if (target.name === 'taskingProvider') {
      activeProviderId = target.value;
      lastProviderBySensor[selectedSensor()] = activeProviderId;
      satelliteFilter.value = '';
      satellitePicker.open = false;
      loadProviderSatellites(activeProviderId);
      renderPolarizationOptions();
      syncSummaries();
      invalidate();
      return;
    }
    if (target.name === 'satellite') {
      const chosen = activeSelection();
      if (target.checked) {
        if (chosen.size < MAX_SATELLITES) chosen.add(target.value);
        else target.checked = false;
      } else {
        chosen.delete(target.value);
      }
      syncSatelliteLimits();
      invalidate();
      return;
    }
    syncSummaries();
    if (target === start || target === startTime || target === end || target === endTime) invalidate();
  });
  for (const field of [start, startTime, end, endTime]) {
    field.addEventListener('input', syncSummaries);
  }

  satelliteFilter.addEventListener('input', renderSatelliteList);
  satelliteAll.addEventListener('click', () => {
    const chosen = activeSelection();
    const visible = [...satelliteList.querySelectorAll('input[name="satellite"]')];
    for (const input of visible) {
      if (chosen.size >= MAX_SATELLITES) break;
      chosen.add(input.value);
      input.checked = true;
    }
    syncSatelliteLimits();
    invalidate();
  });
  satelliteNone.addEventListener('click', () => {
    const chosen = activeSelection();
    for (const input of satelliteList.querySelectorAll('input[name="satellite"]')) {
      chosen.delete(input.value);
      input.checked = false;
    }
    syncSatelliteLimits();
    invalidate();
  });
  satelliteRetry.addEventListener('click', () => loadProviderSatellites(activeProviderId, true));

  document.addEventListener('click', event => {
    if (satellitePicker.open && !satellitePicker.contains(event.target)) satellitePicker.open = false;
  });
  satellitePicker.addEventListener('toggle', () => {
    if (satellitePicker.open) {
      advancedDetails.open = true;
      satelliteMenu.scrollIntoView({block:'nearest', inline:'nearest'});
    }
  });
  satellitePicker.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !satellitePicker.open) return;
    event.preventDefault();
    event.stopPropagation();
    satellitePicker.open = false;
    satellitePicker.querySelector('summary').focus();
  });

  get('taskingOrderName').addEventListener('input', () => {
    const item = cart.find(entry => entry.cart_id === activeCartItemId);
    if (item) {
      item.order_name = get('taskingOrderName').value.trim() || item.satellite.name;
      persistCart();
    }
  });
  review.addEventListener('change', event => {
    if (event.target.name === 'taskingModalRecurring') {
      recurringSelect.value = event.target.value;
      get('taskingReviewRecurringBadge').textContent = RECURRING_LABELS[event.target.value];
      const item = cart.find(entry => entry.cart_id === activeCartItemId);
      if (item) {
        item.preferences.recurring = event.target.value;
        persistCart();
      }
      syncSummaries();
    }
  });
  modalBackdrop.addEventListener('click', event => {
    if (event.target === modalBackdrop) closeModal(true);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || modalBackdrop.hidden) return;
    event.preventDefault();
    closeModal(true);
  });

  filters.addEventListener('click', () => showSection(form.hidden ? form : results));
  document.addEventListener('workspace-search-invalidated', () => {
    pricingAreaKm2 = null;
    syncSummaries();
    invalidate();
    schedulePricingRefresh();
  });
  document.addEventListener('workspace-roi-picked', () => {
    pricingAreaKm2 = null;
    syncSummaries();
    invalidate();
    schedulePricingRefresh();
  });
  new MutationObserver(() => {
    pricingAreaKm2 = null;
    syncSummaries();
    schedulePricingRefresh();
  }).observe(get('workspaceRoiSummary'), {childList:true, characterData:true, subtree:true});
  new MutationObserver(() => {
    if (!get('workspaceTasking').hidden) {
      syncSummaries();
      schedulePricingRefresh(true);
    }
  }).observe(get('workspaceTasking'), {attributes:true, attributeFilter:['hidden']});

  get('taskingFit').addEventListener('click', () => {
    const bounds = overlay.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, {padding:[24,24], maxZoom:15});
  });

  planButton.addEventListener('click', async () => {
    const row = currentRow();
    if (row) {
      const item = buildOrderRecord(row);
      cart.push(item);
      activeCartItemId = item.cart_id;
      persistCart();
      populateOrderModal(item, row);
      openModal(review);
      get('taskingReviewTitle').focus();
      return;
    }
    const timeWin = selectedTimeWindow();
    if (timeWin.error) {
      status.textContent = timeWin.error;
      return;
    }
    if (!get('workspaceRoiSummary').textContent) {
      status.textContent = 'Chưa có vùng quan tâm. Chọn công cụ bên phải bản đồ để chọn hoặc vẽ ROI.';
      return;
    }
    planButton.disabled = true;
    status.textContent = '';
    try {
      const fc = await window.RoiExport.current();
      const directContext = {
        roi: fc.features[0].geometry,
        startUtcDate: timeWin.startUtcDate,
        endUtcDate: timeWin.endUtcDate,
        startIso: timeWin.startIso,
        endIso: timeWin.endIso,
      };
      const item = buildOrderRecord(null, directContext);
      cart.push(item);
      activeCartItemId = item.cart_id;
      persistCart();
      populateOrderModal(item, null);
      openModal(review);
      get('taskingReviewTitle').focus();
    } catch (error) {
      status.textContent = error.message || 'Không đọc được vùng ROI để thêm vào giỏ.';
    } finally {
      planButton.disabled = false;
    }
  });

  get('taskingCloseReview').addEventListener('click', () => closeModal(true));
  get('taskingGoToCart').addEventListener('click', () => {
    renderCartModal(false);
    openModal(cartModal);
    get('taskingCartTitle').focus();
  });
  cartBtn.addEventListener('click', () => {
    renderCartModal(false);
    openModal(cartModal);
    get('taskingCartTitle').focus();
  });
  get('taskingCartClose').addEventListener('click', () => closeModal(true));
  get('taskingCartClear').addEventListener('click', () => {
    cart = [];
    activeCartItemId = null;
    persistCart();
    renderCartModal(false);
  });

  checkoutForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!cart.length) return;
    const now = new Date();
    const orderCode = `TSK-${now.toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const totalUsd = cart.reduce((sum, item) => sum + (Number(item.estimated_usd) || 0), 0);
    const paymentCode = get('taskingPaymentMethod').value;
    lastReceipt = {
      simulation: true,
      order_code: orderCode,
      created_at: now.toISOString(),
      project: get('taskingBuyerProject').value.trim() || 'Đơn đặt chụp Tasking',
      contact_email: get('taskingBuyerEmail').value.trim() || null,
      payment_method: paymentCode,
      payment_label: PAYMENT_LABELS[paymentCode],
      item_count: cart.length,
      estimated_total_usd: Number(totalUsd.toFixed(2)),
      items: cart,
    };
    downloadJson(lastReceipt, `don-hang-tasking-${orderCode}.json`);
    cart = [];
    activeCartItemId = null;
    persistCart();
    get('taskingReceiptMeta').textContent =
      `Mã đơn ${orderCode} · ${lastReceipt.item_count} đơn chụp · ${fmtUsd(totalUsd)} (${PAYMENT_LABELS[paymentCode]}). Biên nhận JSON đã được tải về.`;
    renderCartModal(true);
    status.textContent = `Đã xác nhận đơn mô phỏng ${orderCode}.`;
  });

  get('taskingReceiptClose').addEventListener('click', () => closeModal(true));
  get('taskingReceiptDownload').addEventListener('click', () => {
    if (lastReceipt) downloadJson(lastReceipt, `don-hang-tasking-${lastReceipt.order_code}.json`);
  });

  get('taskingSave').addEventListener('click', () => {
    const item = cart.find(entry => entry.cart_id === activeCartItemId);
    const row = currentRow();
    const record = item || (row ? buildOrderRecord(row) : null);
    if (!record) return;
    downloadJson(record, `ke-hoach-tasking-${String(record.satellite.id).replace(':', '-')}.json`);
    status.textContent = 'Đã tạo tệp kế hoạch mô phỏng.';
    closeModal(true);
  });

  syncCartBadge();
  updatePricingNote();
  renderProviders();
})();
