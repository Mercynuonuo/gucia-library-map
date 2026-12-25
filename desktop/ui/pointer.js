// Add one rotating player marker and one target without rebuilding Leaflet on every fix.
(() => {
  if (typeof map === "undefined" || typeof markerArchive === "undefined" ||
      typeof saveProgress !== "function" || MAP_WIDTH !== 6144 || MAP_HEIGHT !== 4096) return false;
  const byPoint = new Map(markerArchive.map(p => [p.id,p]));
  const group = L.layerGroup().addTo(map);
  const targets = L.layerGroup().addTo(map);
  let player=null, ray=null, route=null, caption=null, destination=null, navKey='';
  let ring=null, halo=null, position=null;
  // Two pieces of the HUD pointer. The middle of the minimap is the pivot,
  // not the tip of the chevron or the centroid of its bright pixels.
  const needle = 'M0 -19.5 L14.5 10.5 L9.3 10 L0 -7.5 L-9.3 10 L-14.5 10.5 Z ' +
                 'M0 -1.8 L6.5 9.8 Q1.8 11.5 0 19.8 Q-1.8 11.5 -6.5 9.8 Z';
  const pane = map.createPane('companion');
  pane.style.zIndex = '620';
  pane.style.pointerEvents = 'none';
  const options = {pane:'companion',interactive:false};
  const nav=document.createElement('div');
  nav.className='silver-nav';
  nav.hidden=true;
  map.getContainer().appendChild(nav);
  function navPart(isPlayer=false) {
    const part=document.createElement('span');
    const arrow=document.createElement('i');
    if (isPlayer) arrow.innerHTML=`<svg viewBox="-22 -22 44 44" width="20" height="20">
      <path d="${needle}" fill="currentColor"/></svg>`;
    const label=document.createTextNode('');
    part.append(arrow,label);
    nav.append(part);
    return (text,angle) => {
      part.hidden=!text;
      if (label.data!==text) label.data=text;
      arrow.hidden=!Number.isFinite(angle);
      if (!arrow.hidden) arrow.style.transform='rotate('+angle+'deg)';
    };
  }
  const facing=navPart(true), turn=navPart();

  // Only deliberate wheel/button zoom changes belong to the user's desktop layout.
  // Opening a marker or route can change Leaflet's zoom programmatically.
  const zoomKey='silver_follow_zoom';
  let preferredZoom;
  try {
    const raw=localStorage.getItem(zoomKey);
    if (raw && Number.isFinite(+raw) && +raw>=map.getMinZoom() && +raw<=map.getMaxZoom()) {
      preferredZoom=+raw;
    }
  } catch {}
  const rememberZoom=()=>{
    if (indoorOpen || provisionalView) return;
    preferredZoom=map.getZoom();
    try { localStorage.setItem(zoomKey,String(preferredZoom)); } catch {}
  };
  map.getContainer().addEventListener('wheel',rememberZoom,{passive:true});
  for (const id of ['zoomIn','zoomOut']) {
    document.getElementById(id)?.addEventListener('click',rememberZoom);
  }
  function updateLink() {
    if (!destination || !position || !ring) return;
    const a=map.project(position), b=map.project(destination.pos);
    const distance=a.distanceTo(b);
    // Keep the open part of the compass needle clear at every zoom.
    const overlap=distance<28;
    const radius=overlap ? 0 : Math.min(22,Math.max(12,distance-23));
    if (ring.getRadius()!==radius) {
      ring.setRadius(radius);
      ring.setStyle({opacity:overlap?0:1,fillOpacity:overlap?0:.08});
      if (halo) {
        halo.setRadius(radius+5);
        halo.setStyle({opacity:overlap?0:.9});
      }
    }
    if (distance<=radius+27 || overlap) {
      if (route.getLatLngs().length) route.setLatLngs([]);
      return;
    }
    const unit=b.subtract(a).divideBy(distance);
    route.setLatLngs([map.unproject(a.add(unit.multiplyBy(24))),
                       map.unproject(b.subtract(unit.multiplyBy(radius+(halo?5:0))))]);
  }
  map.on('zoomend',updateLink);
  function clear() {
    nav.hidden=true;
    group.clearLayers();
    targets.clearLayers();
    player=ray=route=ring=halo=position=caption=destination=null;
    navKey='';
  }
  function enabled(m) {
    if (!m || m.provisional || m.indoor || m.range || indoorOpen || provisionalView) return false;
    const record=markerRecords.get(m.id);
    return !!record?.item.visible && record.shown && map.hasLayer(record.marker);
  }
  function draw(fix, id, center, follow=false, locked=false, directions=true) {
    if (!fix) {
      clear();
      if (!locked) return;
    }
    const xy = fix ? [MAP_HEIGHT-fix.y,fix.x] : null;
    const candidate = byPoint.get(id);
    // Never interrupt the site's indoor view, provisional view or open detail panel.
    if (indoorOpen || provisionalView) return clear();
    if (xy && center && selectedId === null) {
      map.invalidateSize({pan:false});
      map.stop().setView(xy, preferredZoom ?? Math.max(1,map.getZoom()), {animate:false});
    }
    if (xy && follow && !center && selectedId===null) {
      const delta=map.latLngToContainerPoint(xy).subtract(map.getSize().divideBy(2));
      if (Math.max(Math.abs(delta.x),Math.abs(delta.y))>=2) {
        map.panTo(xy,{animate:false});
      }
    }
    const target = enabled(candidate) && !candidate.collected ? candidate : null;
    const key=fix?.nav && [fix.nav.facing, target?.id, fix.nav.text, Math.round(fix.nav.bearing)].join('/');
    if (fix?.nav && navKey!==key) {
      navKey=key;
      facing(fix.nav.facing,fix.heading);
      turn(target ? fix.nav.text : '',fix.nav.bearing);
    }
    nav.hidden=!directions || !fix?.nav;
    if (destination!==target || !!halo!==locked) {
      targets.clearLayers();
      destination=target;
      route=ring=halo=caption=null;
    }
    if (target && !route) {
      route=L.polyline([],{...options,color:'#fff3b3',dashArray:'5 6',weight:2}).addTo(targets);
      ring=L.circleMarker(target.pos,{...options,radius:22,color:'#ffdc83',weight:2,fillOpacity:0.08}).addTo(targets);
      const label=document.createElement('span');
      label.className='silver-pin';
      if (locked) {
        halo=L.circleMarker(target.pos,{...options,radius:27,color:'#ffdc83',weight:1,opacity:.9,fill:false}).addTo(targets);
        label.classList.add('silver-locked');
        label.innerHTML='<svg aria-label="已锁定" viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="8" rx="1.5"/><path d="M5 7V4.5a3 3 0 0 1 6 0V7M8 10v2"/></svg>';
      }
      label.append(target.id+'  ·  '+target.name.split('-')[0]);
      caption=label;
      const icon=L.divIcon({html:label,className:'',iconSize:[0,0],iconAnchor:[0,0]});
      L.marker(target.pos,{...options,icon,keyboard:false}).addTo(targets);
    }
    position=xy;
    if (target) updateLink();
    if (caption) {
      // Place the caption beyond the target, away from the player at every zoom.
      const dy=xy ? target.pos[0]-xy[0] : 0;
      if (!caption.style.transform || Math.abs(dy)>3) {
        caption.style.transform = dy>0 ? 'translate(-50%,calc(-100% - 38px))' : 'translate(-50%,38px)';
      }
    }
    if (!fix) return;
    const oriented=Number.isFinite(fix.heading);
    if (player && oriented===!!ray) {
      player.setLatLng(xy);
      if (ray) ray.setAttribute('transform','rotate('+fix.heading+')');
      return;
    }
    group.clearLayers();
    ray=null;
    if (oriented) {
      const html = `<svg width="48" height="48" viewBox="-24 -24 48 48" aria-label="玩家朝向">
        <g transform="rotate(${fix.heading})" stroke-linejoin="round">
          <path d="${needle}" fill="none" stroke="#382411" stroke-width="5" opacity=".52"/>
          <path d="${needle}" fill="#f6edbb" stroke="#785d3e" stroke-width="3.5" paint-order="stroke fill"/>
        </g></svg>`;
      const icon=L.divIcon({html,className:'silver-player',iconSize:[48,48],iconAnchor:[24,24]});
      player=L.marker(xy,{...options,icon,keyboard:false,zIndexOffset:1000}).addTo(group);
      ray=player.getElement()?.querySelector('svg g');
    } else {
      player=L.circleMarker(xy,{...options,radius:6,color:'#785d3e',weight:2,fillColor:'#f6edbb',fillOpacity:1}).addTo(group);
    }
  }
  document.addEventListener('sp:indoormode',clear);
  document.addEventListener('sp:mapview',clear);
  window.silverPointer={draw,enabled,byPoint};
})();
