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
 
(() => {
  const menu = byId('routeMenu'), guide = byId('routeGuide'), select = byId('routePin');
  const onlyNew = byId('routeOnlyNew'), actions = guide.querySelector('.route-actions');
  const regionSelect = byId('routeRegion');
  const catalog = { simulated: SURFACE_ROUTES, author: {} };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const layer = L.layerGroup().addTo(map);
  const record = id => markerRecords.get(id);
  const pos = id => record(id).data.pos;
  const visited = new Set();
  let route, anchor, current, currentWasCollected, filterCollected;
  let mode = '', activeMode, activeRegion, flightFrame;
  let plan = [], releaseTarget;


  function labelOrigins() {
    const old = select.value;
    select.replaceChildren();
    const origins = catalog[mode]?.[regionSelect.value] || [];
    origins.forEach((r,i) => {
      const level = origins.length===2 ? T(i===0?'route.low':'route.high') : '';
      const label = level ? T('route.pinOption',{pin:r.pin,level,n:r.stops.length}) : T('route.pinStops',{pin:r.pin,n:r.stops.length});
      select.add(new Option(label,r.pin));
    });
    if ([...select.options].some(o=>o.value===old)) select.value=old;
  }
  function chooseMode(value) {
    mode = value;
    for (const button of menu.querySelectorAll('[data-mode]')) {
      const selected = button.dataset.mode === mode;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    const regions = Object.keys(catalog[mode] || {});
    const oldRegion = regionSelect.value;
    regionSelect.replaceChildren(...regions.map(key=>new Option(LRegion(key),key)));
    if (regions.includes(oldRegion)) regionSelect.value=oldRegion;
    byId('routeChoices').hidden = !regions.length;
    byId('routeEmpty').hidden = !mode || !!regions.length;
    labelOrigins();
  }
  menu.querySelector('summary').addEventListener('click',() => {
    if (!menu.open) {regionDdPanel.classList.remove('open'); chooseMode('');}
  });
  byId('routeModes').addEventListener('click',e => {
    const button = e.target.closest('[data-mode]');
    if (button) chooseMode(button.dataset.mode);
  });
  regionSelect.addEventListener('change',labelOrigins);
  document.addEventListener('click',e => {if (!menu.contains(e.target)) menu.open=false;});

  function clearGuideLayers() {
    releaseTarget?.();
    releaseTarget = null;
    cancelAnimationFrame(flightFrame);
    layer.clearLayers();
  }
  function showRouteTarget(rec) {
     
     
    const original = rec.marker;
    const fallback = L.marker(original.getLatLng(),{
      icon:original.options.icon, title:byId('routeTarget').textContent,
      itemId:rec.item.id, markerId:rec.data.id, opacity:original.options.opacity, riseOnHover:true
    });
    fallback.on('mouseover',()=>showHoverCard(rec.data,rec.item,fallback));
    fallback.on('mouseout remove',hideHoverCard);
    fallback.on('add', () => { fallback.getElement().dataset.point = rec.data.id; });
    fallback.on('click',showDetail);
    const selectTarget = () => {
      const el = fallback.getElement();
      if (el) el.classList.toggle('is-selected', selectedId === rec.data.id);
    };
    const sync = () => {
      if (original.getElement()) layer.removeLayer(fallback);
      else layer.addLayer(fallback);
      selectTarget();
    };
    original.on('add remove',sync);
    document.addEventListener('sp:selectionchange',selectTarget);
    releaseTarget = () => {
      original.off('add remove',sync);
      document.removeEventListener('sp:selectionchange',selectTarget);
    };
    sync();
  }
  function flyAlong(from,to) {
    if (reducedMotion.matches || document.hidden || (from[0]===to[0] && from[1]===to[1])) return;
    const heading = Math.atan2(to[1]-from[1],to[0]-from[0]);
    const insect = document.createElement('canvas');
    const size = 240, density = Math.min(devicePixelRatio || 1, 2);
    insect.width = insect.height = size * density;
    insect.style.width = insect.style.height = size + 'px';
    insect.style.opacity = '0';
    const ctx = insect.getContext('2d');
    if (!ctx) return;
    ctx.scale(density,density);
    const icon = L.divIcon({className:'route-flyer',html:insect,iconSize:[size,size],iconAnchor:[size/2,size/2]});
    const flyer = L.marker(from,{icon,interactive:false,keyboard:false,zIndexOffset:1650}).addTo(layer);
    flyer.getElement().setAttribute('aria-hidden','true');
    const fadeIn = 300, travel = 2550, hold = 120, fadeOut = 430, rest = 160;
    const cycle = travel + hold + fadeOut + rest;
    const startTime = performance.now();
    function frame(now) {
      const elapsed = Math.max(0, now - startTime) % cycle;
      const progress = Math.min(1, elapsed / travel);
      const t = progress * progress * (3 - 2 * progress);
      const visibility = Math.max(0, Math.min(1, elapsed / fadeIn, (travel + hold + fadeOut - elapsed) / fadeOut));
      insect.style.opacity = String(visibility * visibility * (3 - 2 * visibility));
      ctx.clearRect(0,0,size,size);
      SilverFireflyV4.drawFrame(ctx,{cx:size/2,cy:size/2,radius:Math.max(11, Math.min(16,10.5+4.2*map.getZoomScale(map.getZoom(),0))),
        timeSec:now/1000,headingRad:heading,trailLen:Math.max(.32,Math.min(1.12,progress*2.4)),beatHz:3.2,dayMode:isParchmentTheme()});
      flyer.setLatLng([from[0]+(to[0]-from[0])*t,from[1]+(to[1]-from[1])*t]);
      flightFrame = requestAnimationFrame(frame);
    }
    flightFrame = requestAnimationFrame(frame);
  }
  function stop() {
    route = null;
    current = null;
    visited.clear();
    clearGuideLayers();
    guide.hidden = true;
  }
  function syncMapView() {
    if (provisionalView) { stop(); menu.open = false; }

  }
  document.addEventListener('sp:mapview',syncMapView);
  syncMapView();
  function showDetail() {
    if (!current) return;
    const rec = record(current[0]);
    openDetailPanel(rec.data,rec.item);
  }
  function available() {
    return route.stops.filter(([id]) => !visited.has(id) && !(filterCollected && record(id).data.collected));
  }
  function reorder(stops) {
    if (activeMode === 'author') { plan = stops; return; }
     
    function point(stop) {
      const [y,x] = pos(stop[0]);
      return {stop,x,y,z:stop[1]/39.0625};
    }
    plan = orderRouteStops(point(anchor),stops.map(point)).map(p=>p.stop);
  }
  function draw(focus = false) {
    clearGuideLayers();
    guide.hidden = !route || indoorOpen;
    if (guide.hidden) return;
    const pending = plan;
    current = pending[0];
    const title = byId('routeStep'), name = byId('routeTarget'), direction = byId('routeDirection');
    title.textContent = LRegion(activeRegion) + ' · ' + route.pin;
    actions.hidden = !current;
    direction.hidden = !current;
    if (!current) {
      name.textContent = T('route.finished', {n:route.stops.filter(([id]) => !record(id).data.collected).length});
      return;
    }
    const [id,z] = current, rec = record(id);
    currentWasCollected = rec.data.collected;
    title.textContent += ' · ' + T('route.step',{i:visited.size+1,n:visited.size+pending.length});
    name.textContent = (rec.data.title ? LMark(rec.data) : LItem(rec.item)) + ' · ' + id;
    const delta = z-anchor[1];
    direction.textContent = T('route.direction',{s:T(Math.abs(delta)<=300 ? 'route.level' : delta>0 ? 'route.up' : 'route.down')});
    byId('routeCollect').textContent = T(currentWasCollected ? 'route.next' : 'route.collect');

    const from = pos(anchor[0]), to = pos(id);
    L.polyline(pending.map(([point]) => pos(point)), {className:'route-thread-all',interactive:false}).addTo(layer);
    L.polyline([from,to], {className:'route-thread-active-halo',interactive:false}).addTo(layer);
    L.polyline([from,to], {className:'route-thread-active',interactive:false}).addTo(layer);
    L.circleMarker(pos(route.pin),{radius:7,color:'#d7bd7d',fillColor:'#25251c',fillOpacity:1,interactive:false})
      .bindTooltip(route.pin,{direction:'top',permanent:true}).addTo(layer);
    if (anchor[0] !== route.pin) L.circleMarker(from,{radius:4,color:'#deff8c',interactive:false}).addTo(layer);
    showRouteTarget(rec);
    flyAlong(from,to);
    if (focus) {
      const size = map.getSize();
      map.stop();
      map.fitBounds([from,to], {animate:false,maxZoom:1,
        paddingTopLeft:[22,Math.min(90,size.y*.23)],
        paddingBottomRight:[22,Math.min(size.y-guide.offsetTop+10,size.y*.55)]});
    }
  }
  function start() {
    const selected = catalog[mode]?.[regionSelect.value]?.find(r => r.pin===select.value);
    if (!selected) return;
    if (indoorOpen) IndoorMap.close();
    if (provisionalView) setProvisionalView(false);
    route = selected;
    activeMode = mode;
    activeRegion = regionSelect.value;
    anchor = [route.pin,route.z];
    visited.clear();
    filterCollected = onlyNew.checked;
    plan = available();
    if (plan.length !== route.stops.length) reorder(plan);
    if (firstHint.classList.contains('show')) firstHintClose.click();
    if (isCompactLayout() && !sidebar.classList.contains('collapsed')) toggleSidebar();
    menu.open = false;
    draw(true);
    byId('routeEnd').focus({preventScroll:true});
  }
  function advance(reached) {
    if (!current) return;
    if (reached) anchor = current;
    visited.add(current[0]);
    plan = plan.slice(1);
    const remaining = available();
    if (!reached || remaining.length !== plan.length || !plan.every(s=>remaining.includes(s))) reorder(remaining);
    draw(true);
  }
  byId('routeStart').addEventListener('click',start);
  byId('routeSkip').addEventListener('click',() => advance(false));
  byId('routeEnd').addEventListener('click',() => {
    stop();
    menu.querySelector('summary').focus({preventScroll:true});
  });
  byId('routeDetail').addEventListener('click',showDetail);
  byId('routeCollect').addEventListener('click',() => {
    if (!current) return;
    if (currentWasCollected) { advance(true); return; }
    collectPoint(record(current[0]).data);
  });
  document.addEventListener('sp:progresschange',() => {
    if (!route) return;
    if (current && !currentWasCollected && record(current[0]).data.collected) {
      if (selectedId === current[0]) closeDetailPanel();
      advance(true);
    } else {
      const remaining = available();
      if (remaining.length !== plan.length || !plan.every(s=>remaining.includes(s))) reorder(remaining);
      draw();
    }
  });
  document.addEventListener('sp:langchange',() => {chooseMode(mode); draw();});
  document.addEventListener('sp:indoormode',() => draw(!indoorOpen));
  reducedMotion.addEventListener('change',() => draw());
  document.addEventListener('visibilitychange',() => draw());
})();
