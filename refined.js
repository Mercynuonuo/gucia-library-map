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
  document.addEventListener('sp:fieldmark', event => play(event.detail ? 'seal' : 'tick'));
  document.addEventListener('change', event => {
    if (event.target.id === 'btnCollect') play(event.target.checked ? 'seal' : 'tick');
  }, true);
  document.addEventListener('click', event => {
    if (!toggle.checked) return;
    const control = event.target.closest?.('button, summary, .custom-marker, .category-header, .region-row, .search-result-item');
    if (!control || control.disabled) return;
    if (document.body.classList.contains('field-quick') && control.matches('.custom-marker, .id-pin')) return;
    if (control.matches('.brass-lock-box')) play('lock');
    else if (control.id === 'routeCollect' && control.textContent === T('route.collect')) play('seal');
    else play('tick');
  }, true);
})();

 
(() => {
  const player = byId('musicPlayer'), dock = byId('musicDock'), panel = byId('musicPanel');
  const open = byId('musicOpen'), close = byId('musicClose'), quick = byId('musicQuick');
  const toggle = byId('musicSwitch'), music = byId('mapMusic'), track = byId('musicTrack');
  const seek = byId('musicSeek'), volume = byId('musicVolume'), mute = byId('musicMute');
  const shuffle = byId('musicShuffle');
  const store = SilverMap.storage;
  toggle.checked = store.get('sp_music', '1') === '1';
  const tracks = Array.from(track.options, option => option.value);
  const lastTrack = store.get('sp_music_track', '');
  let random = tracks.length > 1 && store.get('sp_music_shuffle', '1') === '1';
  const history = [], upcoming = [];

   
  function queueRound(previous, includePrevious) {
    const pool = tracks.filter(song => song !== previous);
    const pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    if (pool.length) upcoming.push(pick());
    if (includePrevious && tracks.includes(previous)) pool.push(previous);
    while (pool.length) upcoming.push(pick());
  }
  function startFromSelection() {
    history.length = upcoming.length = 0;
    if (random) queueRound(track.value, false);
  }
  if (random && toggle.checked) {
    queueRound(lastTrack, true);
    track.value = upcoming.shift();
    if (tracks.includes(lastTrack)) history.push(lastTrack);
  } else {
    track.value = tracks.includes(lastTrack) ? lastTrack : tracks[0];
    startFromSelection();
  }
   
  const mobile = navigator.userAgentData?.mobile ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let ready = false, playAttempt = 0, pageAway = false, resumePending = false;
  const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const icons = ['M7 4v16l13-8Z', 'M6 5h4v14H6zm8 0h4v14h-4z'];
  function label(el, key) {
    el.title = T(key);
    el.setAttribute('aria-label', el.title);
  }
  function updatePlay() {
    const playing = !music.paused && !music.ended;
    player.classList.toggle('is-playing', playing);
    const key = toggle.checked ? 'ui.musicPause' : 'ui.musicPlay';
    label(toggle, key);
    label(quick, key);
    const icon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="${icons[+toggle.checked]}"/></svg>`;
    quick.innerHTML = byId('musicIcon').innerHTML = icon;
  }
  function updateTitle() {
     
    const title = T(track.selectedOptions[0].dataset.i18n);
    byId('musicSelection').textContent = byId('musicTitle').textContent = track.title = title;
    const note = byId('musicNote');
    const noteKey = track.selectedOptions[0].dataset.note;
    note.textContent = noteKey ? T(noteKey) : '';
    note.hidden = !noteKey;
    if (note.hidden) track.removeAttribute('aria-describedby');
    else track.setAttribute('aria-describedby', note.id);
    open.title = T('ui.musicPlayer') + ' · ' + title;
    open.setAttribute('aria-label', open.title);
    byId('musicNumber').textContent = [track.selectedIndex + 1, track.length].map(n => String(n).padStart(2,'0')).join(' / ');
  }
  function updateTime() {
    const total = Number.isFinite(music.duration) ? music.duration : 0;
    seek.disabled = !total;
    seek.max = total;
    seek.value = music.currentTime;
    seek.style.setProperty('--level', (total ? music.currentTime / total * 100 : 0) + '%');
    byId('musicNow').textContent = clock(music.currentTime);
    byId('musicEnd').textContent = total ? clock(total) : '–:––';
    seek.setAttribute('aria-valuetext', clock(music.currentTime));
  }
  function setOpen(show, focus = false) {
    panel.hidden = !show;
    dock.hidden = show;
    open.setAttribute('aria-expanded', String(show));
    if (show) {
      updateTime();
      if (music.readyState === 0 && music.paused) music.preload = 'metadata';
    }
    if (focus) (show ? track : open).focus({preventScroll:true});
  }
  open.addEventListener('click', event => setOpen(true, event.detail === 0));
  close.addEventListener('click', () => setOpen(false, true));
  document.addEventListener('pointerdown', e => {
    if (!panel.hidden && !player.contains(e.target)) setOpen(false);
  }, true);
  document.addEventListener('focusin', e => {
    if (!panel.hidden && !player.contains(e.target)) setOpen(false);
  });
  function paintVolume() {
    const silent = music.muted || !music.volume;
    label(mute, silent ? 'ui.musicUnmute' : 'ui.musicMute');
    mute.setAttribute('aria-pressed', String(silent));
    volume.value = silent ? 0 : Math.round(music.volume * 100);
    volume.style.setProperty('--level', volume.value + '%');
    volume.setAttribute('aria-valuetext', volume.value + '%');
  }
  function setVolume(value) {
    music.volume = value / 100;
    music.muted = !value;
    if (value) store.set('sp_music_volume', String(value));
    store.set('sp_music_muted', music.muted ? '1' : '0');
    paintVolume();
  }
  const savedVolume = () => Math.max(1, Math.min(100, Number(store.get('sp_music_volume', '100')) || 100));
  music.volume = savedVolume() / 100;
   
  const probe = music.volume === 1 ? .5 : 1;
  music.volume = probe;
  volume.hidden = music.volume !== probe;
  music.volume = savedVolume() / 100;
  music.muted = store.get('sp_music_muted') === '1';
  volume.oninput = () => setVolume(Number(volume.value));
  mute.onclick = () => setVolume(music.muted || !music.volume ? savedVolume() : 0);
  seek.oninput = () => { if (!seek.disabled) music.currentTime = Number(seek.value); };
  for (const name of ['timeupdate','durationchange','loadedmetadata','emptied']) {
    music.addEventListener(name, () => { if (!panel.hidden) updateTime(); });
  }
  music.addEventListener('play', updatePlay);
  music.addEventListener('pause', updatePlay);
  function failed() {
    if (!toggle.checked) return;
    toggle.checked = false;
    store.set('sp_music', '0');
    updatePlay();
    showToast(T('ui.musicFailed'));
  }
  function suspend() {
    if (!music.paused) {
      resumePending = true;
      music.pause();
    }
  }
  function sync() {
    const attempt = ++playAttempt;
    document.removeEventListener('click', sync, true);
    document.removeEventListener('keydown', sync, true);
    resumePending = ready && toggle.checked && (pageAway || (mobile && document.hidden));
    if (!ready || !toggle.checked || resumePending) {
      music.pause();
      return;
    }
    if (!music.paused) return;
    if (music.error) music.load();
    music.play().catch(error => {
      if (attempt !== playAttempt || error.name === 'AbortError' || !ready || !toggle.checked) return;
      if (error.name !== 'NotAllowedError') return failed();
      document.addEventListener('click', sync, true);
      document.addEventListener('keydown', sync, true);
    });
  }
  function selectTrack() {
    store.set('sp_music_track', track.value);
    music.pause();
    music.src = `./assets/audio/${track.value}.mp3`;
    if (!panel.hidden) music.preload = 'metadata';
    updateTitle();
    sync();
  }
  quick.onclick = () => toggle.click();
  toggle.onchange = () => {
    store.set('sp_music', toggle.checked ? '1' : '0');
    updatePlay();
    sync();
  };
  function updateMode() {
    music.loop = !random;
    shuffle.setAttribute('aria-pressed', String(random));
    shuffle.setAttribute('aria-label', T('ui.musicShuffle'));
    shuffle.title = T(random ? 'ui.musicShuffleOn' : 'ui.musicShuffleOff');
  }
  shuffle.hidden = tracks.length < 2;
  shuffle.onclick = () => {
    random = !random;
    store.set('sp_music_shuffle', random ? '1' : '0');
    startFromSelection();
    updateMode();
  };
  track.onchange = () => {
    startFromSelection();
    selectTrack();
  };
  function step(delta) {
    if (!random) {
      track.selectedIndex = (track.selectedIndex + delta + track.length) % track.length;
    } else if (delta < 0 && history.length) {
      upcoming.unshift(track.value);
      track.value = history.pop();
    } else if (delta < 0) {
      track.selectedIndex = (track.selectedIndex + track.length - 1) % track.length;
      startFromSelection();
    } else {
      if (!upcoming.length) queueRound(track.value, true);
      history.push(track.value);
      if (history.length > 50) history.shift();
      track.value = upcoming.shift();
    }
    selectTrack();
  }
  byId('musicPrev').onclick = () => step(-1);
  byId('musicNext').onclick = () => step(1);
  music.addEventListener('ended', () => {
    if (random && toggle.checked && music.ended) step(1);
  });
  music.addEventListener('error', () => { if (music.error) failed(); });
  function translate() {
    updateMode(); updateTitle(); updatePlay(); paintVolume();
    label(seek, 'ui.musicSeek'); label(volume, 'ui.musicVolume');
  }
  document.addEventListener('sp:langchange', translate);
  document.addEventListener('sp:introstart', () => { ready = false; setOpen(false); sync(); });
  document.addEventListener('sp:introready', () => { ready = true; sync(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (mobile) suspend();
    } else if (resumePending) sync();
  });
  window.addEventListener('pagehide', () => { pageAway = true; suspend(); });
  window.addEventListener('pageshow', () => { pageAway = false; if (resumePending) sync(); });
  selectTrack();
  translate();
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
  let totals = Object.create(null);
  function percentage(name) {
    const row = totals[name];
    return row?.total ? Math.round(row.collected * 100 / row.total) : 0;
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
    totals = regionProgressStats().stats;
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
