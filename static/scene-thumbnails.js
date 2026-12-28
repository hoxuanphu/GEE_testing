(() => {
  'use strict';

  function valid(url) {
    return typeof url === 'string' && (
      /^\/api\/[\w/-]+\/thumbnail(?:\/[\w-]+)?(?:\?size=(?:192|512))?$/.test(url) ||
      /^https:\/\/sentinel-cogs\.s3\.us-west-2\.amazonaws\.com\/sentinel-s2-l(?:2a|1c)-cogs\/[\w/-]+\/preview\.jpg$/.test(url)
    );
  }

  function expandedUrl(url) {
    if (typeof url === 'string' && /^\/api\/cdse\/thumbnail\/[\w-]+$/.test(url)) {
      return `${url}?size=512`;
    }
    return url;
  }

  function create(url, label, tag = 'div', fallbackUrl = null) {
    const box = document.createElement(tag);
    box.className = 'scene-catalog-thumbnail';
    if (!valid(url)) {
      box.textContent = 'Chưa có ảnh xem trước';
      return box;
    }
    const image = document.createElement('img');
    image.alt = `Ảnh xem trước · ${label || 'cảnh vệ tinh'}`;
    image.width = 80;
    image.height = 80;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    const loading = document.createElement('span');
    loading.textContent = 'Đang tải…';
    image.style.opacity = '0';
    let retriedFallback = false;
    image.addEventListener('load', () => {
      loading.remove();
      image.style.opacity = '';
    });
    image.addEventListener('error', () => {
      if (!retriedFallback && fallbackUrl && fallbackUrl !== url && valid(fallbackUrl)) {
        retriedFallback = true;
        image.src = fallbackUrl;
        return;
      }
      box.textContent = 'Ảnh xem trước không khả dụng';
    });
    if (url.startsWith('/api/s5p/search/')) {
      image.addEventListener('load', () => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const pixels = canvas.getContext('2d');
        if (!pixels) return;
        pixels.drawImage(image, 0, 0);
        const rgba = pixels.getImageData(0, 0, canvas.width, canvas.height).data;
        if (!rgba.some((value, index) => index % 4 === 3 && value > 0)) {
          box.textContent = 'Không có pixel hợp lệ trong ROI';
        }
      });
    }
    image.src = url;
    box.append(image, loading);
    return box;
  }

  function expand(row, scene, label, trigger, {details, onOpen} = {}) {
    const panel = document.createElement('div');
    panel.className = 'scene-inline-details';
    panel.hidden = true;
    let loaded = false;
    function show() {
      if (!loaded) {
        const preview = create(expandedUrl(scene.thumbnail_url), label, 'div', scene.thumbnail_url);
        preview.className += ' scene-expanded-thumbnail';
        const actions = document.createElement('div');
        actions.className = 'scene-inline-actions';
        // Move existing links, retaining their snapshot URLs and event handlers.
        actions.append(...row.querySelectorAll('a'));
        panel.append(preview, actions);
        if (details) panel.append(details);
        loaded = true;
      }
      row.append(panel);
      panel.hidden = false;
      trigger?.setAttribute('aria-expanded', 'true');
      onOpen?.(panel);
    }
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.addEventListener('click', show);
    row.addEventListener('click', event => {
      if (panel.contains(event.target) || event.target.closest('a,button,input,select,summary,label')) return;
      if (onOpen && trigger) trigger.click();
      else show();
    });
    return panel;
  }

  function append(row, scene, label, className = 'scene-row-with-thumbnail', expandable = true, options) {
    row.classList.add(className);
    const thumbnail = create(scene.thumbnail_url, label);
    row.append(thumbnail);
    if (expandable) {
      expand(row, scene, label, thumbnail, options);
      thumbnail.setAttribute('role', 'button');
      thumbnail.setAttribute('tabindex', '0');
      thumbnail.setAttribute('aria-label', `Xem ảnh lớn và tải · ${label || 'cảnh vệ tinh'}`);
      thumbnail.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); thumbnail.click(); }
      });
    }
    return thumbnail;
  }

  window.SceneThumbnails = { valid, create, append, expand };
})();
