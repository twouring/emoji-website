// The host is an empty slot inside an area description, sometimes in another dialog.
(function () {
  'use strict';

  const strings = {
    zh: { photos: '空間實景', prev: '上一張', next: '下一張', zoom: '放大照片', close: '關閉大圖', error: '照片暫時無法顯示', retry: '重新載入照片' },
    en: { photos: 'Area photos', prev: 'Previous photo', next: 'Next photo', zoom: 'Enlarge photo', close: 'Close enlarged photo', error: 'Photo unavailable', retry: 'Reload photo' },
    ja: { photos: 'エリアの写真', prev: '前の写真', next: '次の写真', zoom: '写真を拡大', close: '拡大表示を閉じる', error: '写真を表示できません', retry: '写真を再読み込み' }
  };

  function mount(host, floor, lang) {
    if (!host || ![2, 3].includes(floor)) return;
    if (lang !== 'en' && lang !== 'ja') lang = 'zh';
    const t = strings[lang];
    const data = window.StayAreaPhotos?.[floor];
    const old = host.querySelector(':scope > .stay-gallery');
    if (old && old.dataset.floor === String(floor) && old.lang === (lang === 'zh' ? 'zh-Hant' : lang)) return old;
    if (old) old.remove();
    if (!Array.isArray(data)) return;
    const photos = data.filter(photo => photo && /^[\w-]+\.(webp|avif|png|jpe?g)$/i.test(photo.file));
    if (!photos.length) return;

    const root = document.createElement('div');
    root.className = 'stay-gallery';
    root.dataset.floor = floor;
    root.lang = lang === 'zh' ? 'zh-Hant' : lang;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', t.photos);
    // Only fixed markup goes here. Captions and labels are plain text.
    root.innerHTML = `
      <figure class="sg-view">
        <button type="button" class="sg-photo" aria-haspopup="dialog">
          <span class="sg-action" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/></svg>
          </span>
        </button>
        <figcaption class="sg-bar">
          <button type="button" class="sg-prev"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
          <span class="sg-text" aria-live="polite" aria-atomic="true">
            <span class="sg-count"></span>
            <span class="sg-caption"></span>
          </span>
          <button type="button" class="sg-next"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
        </figcaption>
      </figure>
      <dialog class="sg-dialog"></dialog>`;
    const find = selector => root.querySelector(selector);
    const view = find('.sg-view'), dialog = find('.sg-dialog'), photo = find('.sg-photo');
    const prev = find('.sg-prev'), next = find('.sg-next');
    const caption = find('.sg-caption'), count = find('.sg-count'), icon = find('.sg-action path');
    const expandIcon = icon.getAttribute('d');
    const reloadIcon = 'M20 4v6h-6M20 10a8 8 0 1 0 0 4';
    const size = photos.length;
    let index = 0, current, failed = false;
    dialog.setAttribute('aria-label', t.photos);
    prev.setAttribute('aria-label', t.prev);
    next.setAttribute('aria-label', t.next);
    if (size === 1) prev.hidden = next.hidden = true;

    function label() {
      icon.setAttribute('d', dialog.open ? 'M5 5l14 14M19 5 5 19' : failed ? reloadIcon : expandIcon);
      const action = dialog.open ? t.close : failed ? t.retry : t.zoom;
      if (failed) current.textContent = t.error + (dialog.open ? '' : ' · ' + t.retry);
      photo.setAttribute('aria-label', action + ' · ' + caption.textContent);
      photo.title = action;
      if (dialog.open || failed) photo.removeAttribute('aria-haspopup');
      else photo.setAttribute('aria-haspopup', 'dialog');
    }

    function show(n) {
      index = (n + size) % size;
      const entry = photos[index];
      const image = document.createElement('img');
      image.alt = entry[lang] || t.photos;
      image.draggable = false;
      image.decoding = 'async';
      failed = false;
      if (current) current.remove();
      current = image;
      count.textContent = (index + 1) + ' / ' + size;
      caption.textContent = image.alt;
      label();
      image.onerror = () => {
        if (image !== current) return;
        failed = true;
        const fallback = document.createElement('span');
        fallback.className = 'sg-error';
        image.replaceWith(fallback);
        current = fallback;
        label();
      };
      photo.prepend(image);
      image.src = '/brand-sites/assets/stay/gallery/' + encodeURIComponent(entry.file);
    }

    prev.onclick = () => show(index - 1);
    next.onclick = () => show(index + 1);
    root.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (size === 1 && event.key !== 'Escape') return;
      if (event.key === 'Escape' && dialog.open) dialog.close();
      else if (event.key === 'ArrowLeft') show(index - 1);
      else if (event.key === 'ArrowRight') show(index + 1);
      else if (event.key === 'Home') show(0);
      else if (event.key === 'End') show(size - 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    });

    // Vertical scrolling and pinch zoom stay native. Ignore the click synthesized after a swipe.
    let start, swiped = false;
    photo.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      start = { clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId };
      swiped = false;
      photo.setPointerCapture(event.pointerId);
    };
    photo.onpointercancel = () => { start = null; };
    photo.onpointerup = event => {
      if (!start || event.pointerId !== start.pointerId) return;
      const dx = event.clientX - start.clientX, dy = event.clientY - start.clientY;
      start = null;
      if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      swiped = true;
      if (size > 1) show(index + (dx < 0 ? 1 : -1));
    };

    // Move the same image into the top layer. Keep its space so the parent does not scroll.
    photo.onclick = event => {
      if (swiped && event.detail) return;
      if (dialog.open) return dialog.close();
      if (failed) return show(index);
      root.style.height = root.getBoundingClientRect().height + 'px';
      dialog.append(view);
      dialog.showModal();
      label();
      photo.focus({ preventScroll: true });
    };
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    dialog.onclose = () => {
      root.prepend(view);
      root.style.height = '';
      label();
      photo.focus({ preventScroll: true });
    };
    host.append(root);
    show(0);
    return root;
  }

  window.StayAreaGallery = { mount };
})();
