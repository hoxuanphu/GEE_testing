(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const preset = get('s2BandPreset');
  const level = get('s2ProcessingLevel');
  const l1c = () => level.value === 'l1c';
  const bands = ['AOT', 'WVP', 'SCL', 'TCI_R', 'TCI_G', 'TCI_B', 'MSK_CLDPRB', 'MSK_SNWPRB',
    'QA10', 'QA20', 'QA60', 'MSK_CLASSI_OPAQUE', 'MSK_CLASSI_CIRRUS', 'MSK_CLASSI_SNOW_ICE'];
  const checkboxes = bands.map(band => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox'; input.id = `s2_aux_${band}`; input.value = band; input.checked = false;
    label.htmlFor = input.id;
    const name = document.createElement('span'); name.textContent = band;
    label.append(input, name);
    get('s2AuxiliaryBands').appendChild(label);
    return {input, label, l1cAvailable:/^(QA|MSK_CLASSI_)/.test(band)};
  });
  const available = () => checkboxes.filter(layer => !l1c() || layer.l1cAvailable);
  const isS2Family = () => ['sentinel2', 's2', 's2aws'].includes(get('dataset').value);
  const levelRequest = () => isS2Family() && l1c() ? {s2_level:'l1c'} : {};
  function updateCount() {
    const layers = available();
    get('s2AuxiliaryCount').textContent = `${layers.filter(({input}) => input.checked).length}/${layers.length} lớp phụ`;
  }
  checkboxes.forEach(({input}) => input.addEventListener('change', updateCount));
  function selectAll(checked) {
    const layers = available();
    layers.forEach(({input}) => { input.checked = checked; });
    // Use the same invalidation path as an individual checkbox change.
    layers[0].input.dispatchEvent(new Event('change', {bubbles:true}));
  }
  get('s2AuxiliaryAll').addEventListener('click', () => selectAll(true));
  get('s2AuxiliaryNone').addEventListener('click', () => selectAll(false));
  function updatePreset() {
    get('s2AuxiliaryOptions').hidden = preset.value === 'rgbnir';
  }
  function updateLevel() {
    for (const {label, input, l1cAvailable} of checkboxes) {
      label.hidden = input.disabled = l1c() && !l1cAvailable;
    }
    const bandCount = l1c() ? 13 : 12;
    get('s2BandCustomOption').textContent = `${bandCount} band phổ + lớp phụ tùy chọn`;
    get('s2AuxiliaryHint').textContent = `Bỏ chọn tất cả để chỉ tải ${bandCount} band phổ.`;
    get('s2LevelHint').hidden = !l1c();
    updateCount();
  }
  preset.addEventListener('change', updatePreset);
  level.addEventListener('change', updateLevel);
  function updateVisibility() {
    const mode = get('selection_mode').value;
    const matched = mode === 'reference' || mode === 'rectangle' && window.SelectionState?.getSource() === 'reference';
    const sentinel2Gee = get('dataset').value === 'sentinel2';
    get('s2ProcessingSelection').hidden = !isS2Family();
    get('s2AuxiliarySelection').hidden = !sentinel2Gee || matched;
  }
  window.S2Layers = Object.freeze({
    request: () => {
      if (!isS2Family()) return {};
      if (get('dataset').value !== 'sentinel2') return {...levelRequest()};
      if (preset.value === 'rgbnir') return {...levelRequest(), s2_band_preset:'rgbnir'};
      return {...levelRequest(), s2_auxiliary_bands: available().filter(({input}) => input.checked)
        .map(({input}) => input.value)};
    },
    levelRequest,
    updateVisibility
  });
  updateLevel();
  updatePreset();
  updateVisibility();
})();
