(() => {
  'use strict';
  const copy = value => value == null ? null : JSON.parse(JSON.stringify(value));
  let reference = null, manual = null, source = null;
  const ALLOWED = {
    s1gee: ['A','B','C','D'],
    s1: ['A','B','C','D'],
    s1slc: ['A','B','C','D'],
    s1ocn: ['A','B','C','D'],
    s1raw: ['A','B','C','D'],
    sentinel2: ['A','B','C'],
    s2: ['A','B','C'],
    s2aws: ['A','B','C'],
    s3: ['A','B'],
  };
  const platforms = Object.fromEntries(Object.keys(ALLOWED).map(key => [key, null]));
  globalThis.SelectionState = Object.freeze({
    setReferenceDraft(data) { reference = copy(data); },
    getReferenceDraft() { return copy(reference); },
    activateReferenceRoi() { source = reference ? 'reference' : null; return source; },
    activateManualRoi() { source = 'manual'; },
    getSource() { return source; },
    clearReferenceDraft() { reference = null; if (source === 'reference') source = null; },
    setManualDraft(data) { manual = copy(data); },
    getManualDraft() { return copy(manual); },
    setPlatform(dataset, value) {
      const allowed = ALLOWED[dataset] || [];
      if (value !== null && !allowed.includes(value)) throw new Error('Vệ tinh không hợp lệ với nguồn dữ liệu.');
      platforms[dataset] = value;
    },
    getPlatform(dataset) { return platforms[dataset] ?? null; }
  });
})();
