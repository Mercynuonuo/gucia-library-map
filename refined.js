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
  const button = document.getElementById('supportBtn');
  const dialog = document.getElementById('supportDialog');
  button.addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
})();

 
(() => {
  const toggle = document.getElementById('soundSwitch');
  const Audio = window.AudioContext || window.webkitAudioContext;
  let context;
  toggle.checked = SilverMap.storage.get('sp_sound', '1') === '1';

  function play(kind) {
    if (!toggle.checked || !Audio) return;
    try {
      if (!context) context = new Audio();
      if (context.state === 'suspended') context.resume().catch(()=>{});
      const now = context.currentTime;
      function tone(type, delay, fromHz, toHz, pitchTime, volume, endVolume, decay, duration) {
        const start = now + delay;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(fromHz, start);
        if (toHz !== fromHz) oscillator.frequency.exponentialRampToValueAtTime(toHz, start + pitchTime);
        gain.gain.setValueAtTime(volume, start);
        gain.gain.exponentialRampToValueAtTime(endVolume, start + decay);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(start);
        oscillator.stop(start + duration);
      }
      if (kind === 'lock') {
        for (let i = 0; i < 4; i++) {
          const hz = 760 + i * 90;
          tone('sine', i * .045, hz, hz, 0, .04, .001, .035, .04);
        }
      } else if (kind === 'seal') {
        tone('sine', 0, 210, 72, .11, .08, .001, .13, .14);
      } else {
        tone('triangle', 0, 1180, 520, .035, .045, .0008, .04, .045);
      }
    } catch {
       
    }
  }
  toggle.addEventListener('change', () => {
    SilverMap.storage.set('sp_sound', toggle.checked ? '1' : '0');
    if (toggle.checked) play('tick');
  });
  document.addEventListener('change', event => {
    if (event.target.id === 'btnCollect') play(event.target.checked ? 'seal' : 'tick');
  }, true);
  document.addEventListener('click', event => {
    if (!toggle.checked) return;
    const control = event.target.closest?.('button, summary, .custom-marker, .category-header, .region-row, .search-result-item');
    if (!control || control.disabled) return;
    if (control.matches('.brass-lock-box')) play('lock');
    else if (control.id === 'routeCollect' && control.textContent === T('route.collect')) play('seal');
    else play('tick');
  }, true);
})();

 
(() => {
  const toggle = document.getElementById('musicSwitch');
  const music = document.getElementById('mapMusic');
  const key = 'sp_music';
  toggle.checked = SilverMap.storage.get(key, '1') === '1';
  let ready = false;

  function failed() {
    if (!toggle.checked) return;
    toggle.checked = false;
    SilverMap.storage.set(key, '0');
    showToast(T('ui.musicFailed'));
  }

  function sync() {
    document.removeEventListener('click', sync, true);
    document.removeEventListener('keydown', sync, true);
    if (!ready || document.hidden || !toggle.checked) {
      music.pause();
      return;
    }
    if (!music.paused) return;
    if (music.error) music.load();
    music.play().catch(error => {
      if (error.name === 'AbortError' || !ready || document.hidden || !toggle.checked) return;
      if (error.name !== 'NotAllowedError') return failed();
       
      document.addEventListener('click', sync, true);
      document.addEventListener('keydown', sync, true);
    });
  }
  toggle.addEventListener('change', () => {
    SilverMap.storage.set(key, toggle.checked ? '1' : '0');
    sync();
  });
  music.addEventListener('error', failed);
  document.addEventListener('sp:introstart', () => { ready = false; sync(); });
  document.addEventListener('sp:introready', () => { ready = true; sync(); });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => music.pause());
  window.addEventListener('pageshow', sync);
})();

function spawnRefinedSparks(x, y, boost = 1) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let layer = document.getElementById('uiSparkLayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'uiSparkLayer';
    layer.className = 'ui-spark-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);
  }
  const count = Math.round(6 * boost);
  for (let i = 0; i < count; i++) {
    const spark = document.createElement('span');
    spark.className = 'ui-spark';
    const angle = Math.PI * 2 * i / count + (Math.random() - .5) * .45;
    const distance = 16 + Math.random() * 24;
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    spark.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
    spark.style.setProperty('--dy', `${Math.sin(angle) * distance - 6}px`);
    spark.style.setProperty('--sz', `${2.4 + Math.random() * 2.1}px`);
    spark.style.setProperty('--dur', `${420 + Math.random() * 220}ms`);
    layer.append(spark);
    setTimeout(()=>spark.remove(), 680);
  }
}

 
(() => {
  const totals = new Map();
  function percentage(name) {
    const row = totals.get(name);
    return row ? Math.round(row.done * 100 / row.total) : 0;
  }
  function contains(points, lat, lng) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ay, ax] = points[i], [by, bx] = points[j];
      if ((ay > lat) !== (by > lat) && lng < ax + (bx - ax) * (lat - ay) / (by - ay)) inside = !inside;
    }
    return inside;
  }
  function updateDistrict() {
    const {lat,lng} = map.getCenter();
    const valid = regions.filter(r=>r.points?.length >= 3);
    let district = valid.find(r=>contains(r.points,lat,lng));
    if (!district && valid.length) {
      const distance = r=>{const c=L.latLngBounds(r.points).getCenter();return Math.hypot(c.lat-lat,c.lng-lng);};
      district = valid.reduce((a,b)=>distance(a)<distance(b)?a:b);
    }
    const name = district?.name || '';
    byId('mcRegionName').textContent = LRegion(name);
    byId('mcRegionPct').textContent = percentage(name)+'%';
    byId('mcRegionFill').style.width = percentage(name)+'%';
  }
  function updatePlaques() {
    document.querySelectorAll('.rp-sub [data-district]').forEach(el=>{
      el.textContent = percentage(el.dataset.district)+'%';
    });
    updateDistrict();
  }
  function updateCounts() {
    totals.clear();
    for (const m of markersData) {
      if (m.indoor) continue;
      const name = regionOf(m), row = totals.get(name) || {done:0,total:0};
      row.total++; if (m.collected) row.done++;
      totals.set(name,row);
    }
    updatePlaques();
  }
  map.on('moveend resize',updateDistrict);
  document.addEventListener('sp:regionrender',updatePlaques);
  document.addEventListener('sp:indoormode',updatePlaques);
  document.addEventListener('sp:progresschange',updateCounts);
  updateCounts();

  const pane = map.getPane('markerPane');
  let spotlight = '';
  function targetStyle(marker) {
    const itemId = marker.options?.itemId;
    if (!itemId) return;
    const el = marker.getElement();
    if (!el) return;
    let symbol = el.querySelector('.marker-symbol');
    if (!symbol) {
      symbol = document.createElement('span');
      symbol.className = 'marker-symbol';
      symbol.append(...el.childNodes);
      el.append(symbol);
    }
    el.classList.toggle('spot-match',itemId===spotlight);
    el.classList.toggle('spot-collected',marker.options.opacity < 1);
    if (itemId==='explore_pin' && !symbol.querySelector('.pin-halo-ring')) {
      const ring=document.createElement('span'); ring.className='pin-halo-ring';
      symbol.prepend(ring);
    }
  }
  map.on('layeradd', e=>targetStyle(e.layer));
  markerRecords.forEach(rec=>targetStyle(rec.marker));
  function setSpotlight(id) {
    if (id===spotlight) return;
    spotlight=id;
    pane.classList.toggle('has-spotlight',!!id);
    markerRecords.forEach(rec=>targetStyle(rec.marker));
  }
  categoryList.addEventListener('pointermove',e=>{
    if (e.pointerType==='touch') return;
    const card=e.target.closest('.item-card');
    setSpotlight(card?.getAttribute('aria-pressed') === 'true' ? card.dataset.item : '');
    if (card) {
      const b=card.getBoundingClientRect();
      card.style.setProperty('--mx',(e.clientX-b.left)+'px');
      card.style.setProperty('--my',(e.clientY-b.top)+'px');
    }
  });
  categoryList.addEventListener('pointerleave',()=>setSpotlight(''));
  categoryList.addEventListener('click',()=>setSpotlight(''));
})();

const exitingSymbols = new Map();
function clearExitingSymbols() {
  exitingSymbols.forEach(el=>el.remove());
  exitingSymbols.clear();
}
map.on('zoomstart', clearExitingSymbols);
document.addEventListener('sp:indoormode', clearExitingSymbols);
document.addEventListener('sp:mapview',clearExitingSymbols);

function renderFilterMarkers() {
  if (indoorOpen || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    clearExitingSymbols();
    renderMarkers();
    return;
  }
  const pane = map.getPane('markerPane');
  const visibleBounds = map.getBounds().pad(0.05);
  const before = new Map();
  markerRecords.forEach(({marker})=>{
    if (visibleBounds.contains(marker.getLatLng())) before.set(marker, marker.getElement());
  });
  renderMarkers();
  const center = map.getCenter();
  before.forEach((oldElement, marker)=>{
    const current = marker.getElement();
    if (!!oldElement === !!current) return;
    const entering = !!current;
    const el = current || oldElement.cloneNode(true);
    const previousExit = exitingSymbols.get(marker);
    if (previousExit) {
      previousExit.remove();
      exitingSymbols.delete(marker);
    }
    if (!entering) {
      el.classList.add('marker-exit-copy');
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
      pane.append(el);
      exitingSymbols.set(marker, el);
    }
    const point = marker.getLatLng();
    const distance = Math.hypot(point.lng - center.lng, point.lat - center.lat);
    const normal = {opacity:1, scale:'1'};
    const frames = entering ? [{opacity:0,scale:'.42'},normal] : [normal,{opacity:0,scale:'.38'}];
     
     
    const animation = el.querySelector('.marker-symbol').animate(frames,{
      duration:entering ? 340 : 250,
      delay:Math.min(entering ? 260 : 180, distance * (entering ? .08 : .055)),
      easing:entering ? 'cubic-bezier(.22,1.32,.36,1)' : 'cubic-bezier(.4,0,.85,.45)',
      fill:entering ? 'backwards' : 'both'
    });
    if (!entering) animation.onfinish = ()=>{
      el.remove();
      if (exitingSymbols.get(marker) === el) exitingSymbols.delete(marker);
    };
  });
}
