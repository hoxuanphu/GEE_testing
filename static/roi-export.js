/* Export the current ROI in WGS84, independently of imagery search results. */
(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const copy = value => JSON.parse(JSON.stringify(value));

  async function current() {
    const mode = get('selection_mode').value;
    let geometry, properties = {selection_mode:mode};
    if (mode === 'point') {
      const ring = pointRoiPolygon();
      if (ring) geometry = {type:'Polygon', coordinates:[ring]};
    } else if (mode === 'reference' || mode === 'rectangle' && SelectionState.getSource() === 'reference') {
      const reference = SelectionState.getReferenceDraft();
      geometry = reference?.footprint_geojson;
      properties.reference_id = reference?.reference_id;
    } else if (mode === 'rectangle') {
      const rectangle = rectangleEditor.get();
      geometry = RectangleROI.geometry(rectangle);
      properties = {...properties, ...rectangle};
    } else if (mode === 'vector') {
      const roi = window.VectorLayers?.getRoi();
      geometry = roi?.geometry;
      properties.roi_id = roi?.roi_id;
    } else if (mode === 'province' || mode === 'commune') {
      const id = get(`${mode}_id`).value;
      if (!id) throw new Error('Hãy chọn địa giới cần xuất.');
      const response = await fetch(`/api/admin/${mode === 'province' ? 'provinces' : 'communes'}/${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error('Không tải được địa giới. Hãy thử lại.');
      const feature = await response.json();
      geometry = feature.geometry;
      properties = {...feature.properties, ...properties};
    }
    if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) {
      throw new Error('Chưa có ROI hợp lệ. Hãy chọn hoặc vẽ vùng trước khi xuất.');
    }
    return copy({type:'FeatureCollection', features:[{type:'Feature', properties, geometry}]});
  }

  get('exportRoi').addEventListener('click', async () => {
    const button = get('exportRoi'), status = get('roiExportStatus');
    button.disabled = true;
    status.textContent = 'Đang xuất ROI…';
    try {
      const collection = await current();
      const blob = new Blob([JSON.stringify(collection, null, 2)], {type:'application/geo+json'});
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `roi_${collection.features[0].properties.selection_mode}.geojson`;
        document.body.appendChild(link); link.click(); link.remove();
      } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
      status.textContent = 'Đã xuất ROI GeoJSON (WGS84).';
    } catch (error) {
      status.textContent = error.message || 'Không thể xuất ROI.';
    } finally { button.disabled = false; }
  });
  window.RoiExport = Object.freeze({current});
})();
