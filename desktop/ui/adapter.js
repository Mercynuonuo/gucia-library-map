// Runs inside the original map frame. Read the site's filters and use its own save path.
(() => {
  const send = data => parent.ipc.postMessage(JSON.stringify(data));
  if (!window.silverPointer || typeof markerRecords === 'undefined') {
    send({type:'error', message:'地图版本不兼容，请检查地图文件'});
    return;
  }
  const {enabled, draw, byPoint: records} = window.silverPointer;
  let revision = 0, dirty = false, saving = false;
  // The lock belongs to this view, never to the author's progress file.
  let lockedId = null;
  let history = [];
  // Give the original dialogs priority over companion cards, including hotkeys.
  const panels = [...document.querySelectorAll('#detailPanel, #settingsPanel, #lightbox, dialog')];
  const busy = () => panels.some(el => el.classList.contains('active') || el.open);
  // A custom shortcut such as Ctrl+Z must not take ownership of editing a note.
  const editing = () => {
    const el = document.activeElement;
    send({type:'editing', active:!!(el?.isContentEditable || el?.matches('input, textarea, select'))});
  };
  document.addEventListener('focusin', editing);
  document.addEventListener('focusout', () => queueMicrotask(editing));
  function sync() {
    dirty = false;
    const suspended = busy() || indoorOpen || provisionalView;
    if (lockedId) {
      const point = records.get(lockedId);
      if (!point || point.collected || (!suspended && !enabled(point))) lockedId = null;
    }
    const points = [];
    for (const m of suspended ? [] : markerArchive) {
      if (m.collected || !enabled(m)) continue;
      const kind = m.itemId === 'MailBox' ? 'mail' : m.itemId === 'explore_LostPackage' ? 'package' : m.categoryId;
      const icon = markerRecords.get(m.id).item.icon;
      points.push({id:m.id, x:m.pos[1], y:MAP_HEIGHT-m.pos[0], kind, name:m.name,
        image:m.image || '', icon:icon || '', note:(m.note || '').slice(0,100)});
    }
    send({type:'sync', revision:++revision, points, suspended:!!suspended,
      locked:suspended ? null : lockedId, undo:!!history.length});
  }
  function invalidate() {
    if (!dirty) {
      dirty = true;
      queueMicrotask(sync);
    }
  }
  // Delegate only plain right-clicks on current, visible, uncollected surface markers.
  // Do not replace Leaflet's handlers or capture clicks on the map background.
  map.getContainer().addEventListener('contextmenu', event => {
    if (event.defaultPrevented || event.button !== 2 || event.shiftKey || event.ctrlKey ||
        event.altKey || event.metaKey || busy() || saving) return;
    const icon = event.target.closest?.('.leaflet-marker-icon[data-point]');
    if (!icon) return;
    const id = icon.dataset.point;
    const point = records.get(id);
    if (!enabled(point) || point.collected || markerRecords.get(id)?.marker.getElement() !== icon) return;
    event.preventDefault();
    lockedId = lockedId === id ? null : id;
    invalidate();
  });
  document.addEventListener('sp:progresschange', () => {
    if (!saving) history = [];
    invalidate();
  });
  document.addEventListener('sp:indoormode', invalidate);
  document.addEventListener('sp:mapview', invalidate);
  const observer = new MutationObserver(invalidate);
  for (const panel of panels) observer.observe(panel, {attributes:true,attributeFilter:['class','open']});
  map.on('layeradd layerremove', e => {if (e.layer.options?.itemId) invalidate();});
  function theme() {
    const day = document.documentElement.dataset.theme === 'parchment';
    parent.document.documentElement.dataset.theme = day ? 'parchment' : 'night';
    send({type:'theme', day});
  }
  new MutationObserver(theme).observe(document.documentElement, {attributes:true,attributeFilter:['data-theme']});

  function save(id, expected, value) {
    if (!value) id = history.at(-1);
    const m = records.get(id);
    if (!m || dirty || busy() || revision !== expected || !!m.collected === value ||
        m.provisional || m.indoor || m.range || (value && (!enabled(m) || (lockedId && id !== lockedId))) ||
        !storage.canWrite()) {
      send({type:'saved', message:'筛选或进度已变化，请重新确认'});
      invalidate();
      return;
    }
    saving = true;
    const prev = m.collected;
    try {
      m.collected = value;
      if (!saveProgress()) {
        m.collected = prev;
        send({type:'saved', message:'进度未写入，请检查存档'});
        return;
      }
      if (value) history.push(id);
      else history.pop();
      if (selectedId === id) closeDetailPanel();
      renderMarkers();
      renderCategories();
      send({type:'saved',message:(value ? '已收录　' : '已撤销　') + id});
    } catch (error) {
      send({type:'saved',message:'请在进度管理中核对 ' + id});
    } finally {
      saving = false;
      invalidate();
    }
  }

  window.companion = {
    save, draw,
    unlock() {
      if (!lockedId) return;
      lockedId = null;
      invalidate();
    },
    preview(id) {
      const point = records.get(id);
      if (busy() || dirty || !enabled(point) || point.collected || !point.image ||
          (lockedId && lockedId !== id) || typeof openLightbox !== 'function') return;
      // Let the site's own click and Escape handlers dismiss the image.
      window.focus();
      openLightbox(point.image);
    },
    detail(id) {
      const point=records.get(id);
      if (enabled(point) && !point.collected) visitMarker(point);
    }
  };
  theme();
  sync();
})();
