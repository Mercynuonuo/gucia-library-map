/*!
Copyright (c) 2026 Hyperlayer
SPDX-License-Identifier: MulanPSL-1.0
Gucia Library is licensed under the Mulan PSL v1.
You can use this software according to the terms and conditions of the Mulan PSL v1.
You may obtain a copy of Mulan PSL v1 at:
    http://license.coscl.org.cn/MulanPSL
THIS SOFTWARE IS PROVIDED ON AN "AS IS" BASIS, WITHOUT WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO NON-INFRINGEMENT, MERCHANTABILITY OR FIT FOR A PARTICULAR PURPOSE.
See the Mulan PSL v1 for more details.
*/


(function () {
  'use strict';

  const IN = window.INDOOR;
  if (!IN || !IN.scenes || !IN.scenes.length) return;

  const SCENES = {};
  IN.scenes.forEach(s => { SCENES[s.id] = s; });

  const sceneName = sc => LRegion(sc.name);
  const floorCode = f => {
    const match = /0(\d)$/.exec(f.id);
    return match ? 'B' + match[1] : '';
  };
  const floorLabel = (f) => {
    const code = floorCode(f);
    const k = code ? 'ui.floor' + code : '';
    const t = k ? T(k) : '';
    return (t && t !== k) ? t : f.label;
  };
  const floorSubtitle = f => {
    const name = floorLabel(f), code = floorCode(f);
    return code && code !== name ? name + ' · ' + code : name;
  };

  const PAD = 24;
  const MAX_SCALE = 3;
  const MIN_EXTRA = 0.55;

   
  const host = document.querySelector('.map-container') || document.body;
  const view = document.createElement('aside');
  view.className = 'indoor-drawer';
  view.innerHTML =
    '<div class="id-head bp-head">' +
      '<button type="button" class="id-close bp-close" data-i18n-title="ui.indoorCollapse">▶</button>' +
      '<div class="bp-title-block"><span class="bp-dwg-code"></span><div class="bp-title-row"><b class="id-title bp-title"></b><span class="id-sub bp-sub"></span></div></div>' +
      '<div class="id-controls bp-controls"><button data-zoom="out" data-i18n-title="ui.zoomOut">−</button><button data-zoom="fit" data-i18n="ui.fitFloor"></button><button data-zoom="in" data-i18n-title="ui.zoomIn">+</button></div>' +
    '</div>' +
    '<div class="bp-body"><nav class="id-floors bp-ruler"></nav>' +
      '<div class="id-stage bp-stage"><div class="bp-scan-line" aria-hidden="true"></div>' +
      '<div class="bp-grid-bg" aria-hidden="true"></div><div class="id-world bp-world"><img class="id-img bp-img" alt="" draggable="false"><div class="id-pins bp-pins"></div></div>' +
      '<div class="id-hint" hidden></div></div>' +
    '</div>';
  host.appendChild(view);
  L10n.applyStatic(view);

  const titleEl = view.querySelector('.id-title');
  const subEl = view.querySelector('.id-sub');
  const floorsEl = view.querySelector('.id-floors');
  const stage = view.querySelector('.id-stage');
  const world = view.querySelector('.id-world');
  const imgEl = view.querySelector('.id-img');
  const pinsEl = view.querySelector('.id-pins');
  const hintEl = view.querySelector('.id-hint');
  const scanLine = view.querySelector('.bp-scan-line');

  let cur = null;               
  let scale = 1, tx = 0, ty = 0, fitScale = 1;
  let box = null;
  let settleTimer = 0;
  let showTimer = 0;       
  let entryLayer = null;       
  const preloaded = new Set();

  const sceneOf = () => (cur ? SCENES[cur.sceneId] : null);
  const floorOf = () => {
    const sc = sceneOf();
    if (!sc) return null;
    return sc.floors.find(f => f.id === cur.floorId) || sc.floors[0];
  };

  function apply() {
    world.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
    world.style.setProperty('--bp-inv', String(1 / scale));
    world.style.setProperty('--bp-symbol',String(Math.max(.68,Math.min(1,.55+scale*.65))));
  }

  function fit() {
    if (!box || !stage.clientWidth) return;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    fitScale = Math.min((sw - PAD * 2) / box[2], (sh - PAD * 2) / box[3]);
    fitScale = Math.max(0.02, Math.min(fitScale, MAX_SCALE));
    scale = fitScale;
    tx = sw / 2 - (box[0] + box[2] / 2) * scale;
    ty = sh / 2 - (box[1] + box[3] / 2) * scale;
    apply();
  }

  function clampPan() {
    if (!box) return;
    const sw = stage.clientWidth, sh = stage.clientHeight;
     
    const clampAxis = (pos, start, size, view) => {
      const lo = Math.min(PAD - start * scale, view - (start + size) * scale - PAD);
      const hi = Math.max(PAD - start * scale, view - (start + size) * scale - PAD);
      return Math.min(hi, Math.max(lo, pos));
    };
    tx = clampAxis(tx, box[0], box[2], sw);
    ty = clampAxis(ty, box[1], box[3], sh);
  }

   
  function loadFloor(floorId) {
    const sc = sceneOf();
    if (!sc) return;
    const f = sc.floors.find(x => x.id === floorId) || sc.floors[0];
    cur.floorId = f.id;

    box = (f.box && f.box[2] > 0) ? f.box : [0, 0, f.w, f.h];
    world.style.width = f.w + 'px';
    world.style.height = f.h + 'px';
    imgEl.width = f.w;
    imgEl.height = f.h;

     
    const paint = () => {
      if (cur?.floorId !== f.id) return;
      fit();
      renderPins();
      world.classList.remove('loading');
      scanLine.classList.remove('run');
      void scanLine.offsetWidth;
      scanLine.classList.add('run');
       
      clearTimeout(showTimer);
      showTimer = setTimeout(() => world.classList.add('shown'), 220);
    };
    world.classList.remove('shown');
    world.classList.add('loading');
    if (imgEl.getAttribute('src') === f.img && imgEl.complete) paint();
    else {
      imgEl.onload = paint;
      imgEl.onerror = paint;           
      imgEl.src = f.img;
    }

    renderFloors();
    subEl.textContent = floorSubtitle(f);
  }

  function renderFloors() {
    const sc = sceneOf();
    if (!sc) return;
    const remaining = new Map();
    markersData.forEach(m=>{
      if (m.indoor?.s === cur.sceneId && !m.collected)
        remaining.set(m.indoor.f, (remaining.get(m.indoor.f) || 0) + 1);
    });
    const esc = SilverMap.escapeHTML;
    floorsEl.innerHTML = sc.floors.map(f=>{
      const n = remaining.get(f.id) || 0;
      const code = floorCode(f), name = floorLabel(f);
      return `<button type="button" class="id-floor bp-floor-btn${f.id === cur.floorId ? ' on' : ''}" data-floor="${esc(f.id)}">
        <span class="bp-fl-code">${esc(code || name)}</span>
        ${code && name !== code ? `<span class="bp-fl-label">${esc(name)}</span>` : ''}
        <span class="bp-fl-rem">${esc(n ? T('ui.indoorRemaining',{n}) : T('ui.indoorAllCollected'))}</span>
      </button>`;
    }).join('');
  }

   
   
  function overlappingPins(data) {
    const p = data.indoor;
    if (!cur || cur.sceneId !== p.s || cur.floorId !== p.f) return [];
    const hits = [];
    for (const pin of pinsEl.querySelectorAll('.id-pin')) {
      const other = markerRecords.get(pin.dataset.point)?.data;
      const q = other?.indoor;
      if (q?.s === p.s && q.f === p.f && Math.abs(q.x - p.x) * scale < pin.offsetWidth &&
          Math.abs(q.y - p.y) * scale < pin.offsetHeight) hits.push(other);
    }
    return hits.includes(data) ? hits : [];
  }

  function renderPins() {
    pinsEl.textContent = '';
    hintEl.hidden = true;
    if (!cur) return;
    const f = floorOf();

    const all = markersData.filter(m => m.indoor && m.indoor.s === cur.sceneId && m.indoor.f === f.id);
    let shown = 0;
    all.forEach(m => {
      const item = findItemOfMarker(m);
      if (!item || !availableOnMap(m)) return;
      if (!item.visible || hiddenByProgress(m)) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'id-pin bp-pin' + (m.collected ? ' collected' : '');
      btn.style.left = m.indoor.x + 'px';
      btn.style.top = m.indoor.y + 'px';
      btn.title = LMark(m);
      btn.dataset.point = m.id;
      btn.setAttribute('aria-label',btn.title);
      btn.style.setProperty('--indoor-icon', (item.markerSize || 40)+'px');
      btn.classList.toggle('is-selected',m.id===selectedId);
      if (item.icon && (item.icon.startsWith('./') || item.icon.startsWith('http'))) {
        const image = new Image();
        image.alt = ''; image.src = item.icon;
        btn.append(image);
      } else {
        btn.textContent = item.icon || '📍';
      }
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        if (!window.QuickMark?.press(m)) openDetailPanel(m, item);
      });
      pinsEl.appendChild(btn);
      shown++;
    });

    if (!all.length) { hintEl.textContent = T('ui.indoorEmptyFloor'); hintEl.hidden = false; }
    else if (!shown) { hintEl.textContent = T('ui.indoorNoCheck'); hintEl.hidden = false; }
    else { hintEl.hidden = true; }

     
    if (typeof updateVisibleBadge === 'function') updateVisibleBadge(shown);
  }

  function refresh() { if (cur) renderPins(); }
  document.addEventListener('sp:selectionchange',()=>{
    if (cur) pinsEl.querySelectorAll('.id-pin').forEach(el=>el.classList.toggle('is-selected',el.dataset.point===selectedId));
  });
  document.addEventListener('sp:progresschange', renderFloors);

   
  let picking = false;

  function pickAt(cx, cy) {
    if (!cur) return null;
    const r = stage.getBoundingClientRect();
    const x = (cx - r.left - tx) / scale;
    const y = (cy - r.top - ty) / scale;
    const sc = SCENES[cur.sceneId];
    const f = floorOf();
    return {
      sceneName: sceneName(sc), floorLabel: floorLabel(f),
      x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10,
      ok: x >= 0 && y >= 0 && x <= f.w && y <= f.h
    };
  }

  function setPicking(on) {
    if (on && window.isCoordToolOn && !window.isCoordToolOn()) return;    
    picking = on;
    document.body.classList.toggle('picking-floor', on);
    if (on && typeof showToast === 'function') showToast(T('ui.pickFloorHint'));
  }

  stage.addEventListener('click', e => {
    if (suppressClick && e.detail !== 0) {e.preventDefault(); e.stopImmediatePropagation(); return;}
    if (!picking || !cur) return;
    e.stopPropagation();
    e.preventDefault();
    const p = pickAt(e.clientX, e.clientY);
    if (!p) return;
    const text = p.sceneName + ' ' + p.floorLabel + ' ' + p.x + ', ' + p.y;
    copyToClipboard(text).then(
      () => showToast(T('ui.copied') + ' · ' + text),
      () => showToast(T('ui.copyFailed') + ' · ' + text)
    );
  }, true);

   
  function clearEntries() {
    const layer = entryLayer;
    entryLayer = null;
    if (layer) map.removeLayer(layer);
  }

  const entryLabel = (sc, id) => sceneName(sc) + ' · ' + T('ui.indoorEntry') + (id ? ' · ' + id : '');

  function entryPopup(sc, e) {
    const body = e.img
      ? '<img src="' + e.img + '" alt="">'
      : '<div class="entry-empty">' + T('ui.indoorNoPhoto') + '</div>';
    return '<div class="entry-pop">' + body +
      '<div class="entry-foot"><span class="entry-cap">' + SilverMap.escapeHTML(entryLabel(sc, e.id)) + '</span>' +
      '<span class="entry-fb">' + T('ui.feedback') + '</span></div></div>';
  }

   
  function bindEntryFeedback(marker, sc, e) {
    marker.on('popupopen', ev => {
      const root = ev.popup.getElement();
       
      const pic = root && root.querySelector('.entry-pop img');
      if (pic && !pic.dataset.bound) {
        pic.dataset.bound = '1';
        pic.addEventListener('click', () => {
          if (typeof openLightbox === 'function') openLightbox(pic.getAttribute('src'));
        });
      }
      const el = root && root.querySelector('.entry-fb');
      if (!el || el.dataset.bound) return;
      el.dataset.bound = '1';
      el.addEventListener('click', () => {
        const info = [
          T('ui.fbHeader', { game: T('game.name') }),
          ...(e.id ? [T('ui.fbLineId', { v: e.id })] : []),
          T('ui.fbLineName', { v: sceneName(sc) + ' · ' + T('ui.indoorEntry') }),
          T('ui.fbLineCoord', { v: e.pos[1] + ', ' + e.pos[0] }),
          '',
          T('ui.fbProblemType')
        ].join('\n');
        copyToClipboard(info).then(
          () => flashCopyResult(el, true),
          () => { flashCopyResult(el, false); window.prompt(T('ui.fbCopyFailed'), info); }
        );
      });
    });
  }

  function showEntries(sc, focusId) {
    clearEntries();
    const standalone = !cur;
    const list = (sc.entries || []).filter(e => e?.pos && (!standalone || e.id === focusId));
    if (!list.length) return;

    entryLayer = L.layerGroup().addTo(map);
    entryLayer.entryScene = sc;
    list.forEach(e => {
      const icon = L.divIcon({
        className: 'entry-marker',
        html: '<span class="entry-halo"></span><img src="./assets/icons/sewer_entrance.svg" alt="">',
        iconSize: [44, 44], iconAnchor: [22, 22], popupAnchor: [0, -24]
      });
      const mk = L.marker(e.pos, { icon, zIndexOffset: 900, entryId:e.id, title:entryLabel(sc, e.id), riseOnHover:true })
        .addTo(entryLayer)
        .bindPopup(() => entryPopup(sc, e), { className: 'entry-popup-wrap', maxWidth: 340, closeButton: true });
      bindEntryFeedback(mk, sc, e);
    });
    if (!focusId) { focusEntries(list); return; }
    const target = entryLayer.getLayers().find(marker=>marker.options.entryId===focusId);
    if (!target) return;
    const zoom = Math.max(0,map.getZoom());
     
    if (standalone) {
      const layer = entryLayer;
      target.once('popupclose', () => { if (entryLayer === layer) clearEntries(); });
    }
    const center = map.project(target.getLatLng(),zoom).add([standalone ? 0 : view.offsetWidth / 2,-90]);
    map.stop().setView(map.unproject(center,zoom),zoom,{animate:false});
    target.openPopup();
  }

   
  function focusEntries(list) {
    const cw = map.getContainer().clientWidth;
    const drawerW = view.offsetWidth;
    const from = map.getCenter(), z0 = map.getZoom();

    const layer = entryLayer;
    const stillThere = () => {
      if (entryLayer !== layer) return false;
      const c = map.getCenter();
      return Math.abs(c.lat - from.lat) < 1 && Math.abs(c.lng - from.lng) < 1
        && Math.abs(map.getZoom() - z0) < 0.01;
    };

    if (list.length === 1) {
      const px = map.latLngToContainerPoint(list[0].pos);
      const targetX = (cw - drawerW) / 2;
      const center = map.containerPointToLatLng([px.x + (cw / 2 - targetX), px.y]);
      map.flyTo(center, 1, { duration: 0.7 });
      setTimeout(() => { if (stillThere()) map.setView(center, 1, { animate: false }); }, 900);
      return;
    }

    const b = L.latLngBounds(list.map(e => e.pos));
    const opt = { paddingTopLeft: [28, 28], paddingBottomRight: [drawerW + 28, 28], maxZoom: 1 };
    map.flyToBounds(b, Object.assign({ duration: 0.7 }, opt));
    setTimeout(() => { if (stillThere()) map.fitBounds(b, Object.assign({ animate: false }, opt)); }, 900);
  }


   
   
  function transformAt(from, to, factor) {
    const next = Math.max(fitScale * MIN_EXTRA, Math.min(MAX_SCALE, scale * factor));
    tx = to.x - (from.x - tx) * next / scale;
    ty = to.y - (from.y - ty) * next / scale;
    scale = next; clampPan(); apply();
  }
  const local = e => { const r=stage.getBoundingClientRect(); return {x:e.clientX-r.left, y:e.clientY-r.top}; };
  const pointers = new Map();
  let suppressClick = false;
  function gesture() {
    const [a,b] = pointers.values();
    if (!b) return {...a, span:0};
    return {x:(a.x+b.x)/2, y:(a.y+b.y)/2, span:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  view.querySelector('.id-controls').addEventListener('click',e=>{
    const action = e.target.closest('button')?.dataset.zoom;
    if (!action) return;
    if (action==='fit') return fit();
    const center={x:stage.clientWidth/2,y:stage.clientHeight/2};
    transformAt(center,center,action==='in'?1.3:1/1.3);
  });
  stage.addEventListener('wheel',e=>{e.preventDefault();const pos=local(e);transformAt(pos,pos,e.deltaY<0?1.16:1/1.16);},{passive:false});
  stage.addEventListener('pointerdown',e=>{
    if (e.button!==0 || pointers.size>=2) return;
    if (!pointers.size) suppressClick=false;
    const pos=local(e); pointers.set(e.pointerId,{...pos,start:pos});
    if (pointers.size===2) suppressClick=true;
     
    e.target.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove',e=>{
    if (!pointers.has(e.pointerId)) return;
    const before=gesture(), {start}=pointers.get(e.pointerId), pos=local(e);
    pointers.set(e.pointerId,{...pos,start});
    if (Math.hypot(pos.x-start.x,pos.y-start.y)>4) suppressClick=true;
    if (!suppressClick) return;
    const after=gesture(); transformAt(before,after,before.span>0 && after.span>0 ? after.span/before.span : 1);
  });
   
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    window.addEventListener(event,e=>pointers.delete(e.pointerId),true);
  }
  window.addEventListener('blur',()=>pointers.clear());
  stage.addEventListener('dblclick', fit);

  floorsEl.addEventListener('click', e => {
    const b = e.target.closest('.id-floor');
    if (!b || !cur) return;
    if (b.dataset.floor === cur.floorId) return;
    loadFloor(b.dataset.floor);
  });

  view.querySelector('.id-close').addEventListener('click', close);



   
  function open(sceneId, floorId, focusId) {
    const sc = SCENES[sceneId];
    if (!sc || !sc.floors.length) return;
    if (focusId && map.getContainer().clientWidth - view.offsetWidth < 360) {
      close();
      showEntries(sc, focusId);
      return;
    }
    cur = { sceneId, floorId: floorId || sc.floors[0].id };
    titleEl.textContent = sceneName(sc);
    view.querySelector('.bp-dwg-code').textContent = 'ARCHITECTURAL SECTION · DWG-' + sc.id.replace(/^current_indoor_/, '');
    document.body.style.setProperty('--indoor-w', view.offsetWidth + 'px');
    view.classList.remove('settled');
    view.classList.add('open');
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => view.classList.add('settled'), 420);
    document.body.classList.add('indoor-open');
    if (typeof setIndoorMode === 'function') setIndoorMode(true);
     
    sc.floors.forEach(f => {
      if (preloaded.has(f.img)) return;
      preloaded.add(f.img);
      const im = new Image(); im.src = f.img;
    });
    showEntries(sc, focusId);
    loadFloor(cur.floorId);
     
    setTimeout(() => { if (cur) fit(); }, 260);
  }

  function close() {
    if (!cur) { clearEntries(); return; }
    cur = null; pointers.clear(); setPicking(false);
     
     
    const hadPanel = document.body.classList.contains('indoor-open')
      && document.getElementById('detailPanel')
      && document.getElementById('detailPanel').classList.contains('active');
    if (typeof closeDetailPanel === 'function') closeDetailPanel();
    if (hadPanel) setTimeout(() => document.body.classList.remove('indoor-open'), 260);
    clearEntries();
    view.classList.remove('settled');
    view.classList.remove('open');
    if (!hadPanel) document.body.classList.remove('indoor-open');
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => view.classList.add('settled'), 420);
    if (typeof setIndoorMode === 'function') setIndoorMode(false);
  }

  function relabel() {
    const sc = cur ? SCENES[cur.sceneId] : entryLayer?.entryScene;
    if (!sc) return;
    if (cur) {
      titleEl.textContent = sceneName(sc);
      subEl.textContent = floorSubtitle(floorOf());
      renderFloors();
      renderPins();
    }
     
    entryLayer?.eachLayer(marker => {
      const title = entryLabel(sc,marker.options.entryId);
      marker.options.title = title;
      const icon = marker.getElement(); if (icon) icon.title = title;
      if (!marker.isPopupOpen()) return;
      const body = marker.getPopup().getElement();
      body.querySelector('.entry-cap').textContent = title;
      body.querySelector('.entry-fb').textContent = T('ui.feedback');
      const empty = body.querySelector('.entry-empty'); if (empty) empty.textContent = T('ui.indoorNoPhoto');
    });
  }

  new ResizeObserver(()=>{
    if (cur) document.body.style.setProperty('--indoor-w', view.offsetWidth + 'px');
  }).observe(view);

  window.IndoorMap = {
    open, close, refresh, relabel, overlappingPins,
    entryLabel,
    displayName: (id) => (SCENES[id] ? sceneName(SCENES[id]) : ''),
    togglePick: () => setPicking(!picking),
    endPick: () => setPicking(false),
    isPicking: () => picking,
    scenes: SCENES,
    isOpen: () => !!cur,
    current: () => (cur ? Object.assign({}, cur) : null)
  };
})();
