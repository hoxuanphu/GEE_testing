if (location.pathname === '/home' && location.hash === '#tasking') {
  location.replace('/data#tasking');
}

const filters = document.getElementById('filters');
const samples = Array.from(document.querySelectorAll('.sample'));
const status = document.getElementById('filter-status');

filters.hidden = false;
filters.addEventListener('click', event => {
  const button = event.target.closest('button[data-filter]');
  if (!button) return;
  const kind = button.dataset.filter;
  for (const control of filters.querySelectorAll('button')) {
    control.setAttribute('aria-pressed', String(control === button));
  }
  let visible = 0;
  for (const sample of samples) {
    const match = kind === 'all' || sample.dataset.kind === kind;
    sample.hidden = !match;
    if (match) visible++;
  }
  status.textContent = `Đang hiển thị ${visible} ảnh mẫu.`;
});

const preview = document.getElementById('image-preview');
const previewPhoto = document.getElementById('preview-image');
const previewMap = document.getElementById('preview-map');
const previewSource = document.getElementById('preview-source');

document.getElementById('sample-grid').addEventListener('click', event => {
  const link = event.target.closest('.sample-image');
  if (!link || !preview.showModal || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  const sample = link.closest('.sample');
  const source = sample.querySelector('.sample-source');
  document.getElementById('preview-title').textContent = sample.querySelector('h3').textContent;
  previewPhoto.alt = link.querySelector('img').alt;
  previewPhoto.src = link.href;
  previewMap.href = sample.querySelector('.sample-map').href;
  previewSource.href = source.href;
  previewSource.textContent = source.textContent;
  preview.showModal();
});
