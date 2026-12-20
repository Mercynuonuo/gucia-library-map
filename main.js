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
 
 
 
const MAP_WIDTH = 6144;
const MAP_HEIGHT = 4096;

 
 
 
 
const T = (k, v) => (window.L10n ? L10n.t(k, v) : k);
const LCat = (c) => (window.L10n ? L10n.catLabel(c) : (c && c.name));
const LItem = (it) => (window.L10n ? L10n.itemLabel(it) : (it && it.name));
const LMark = (m) => (window.L10n ? L10n.markerName(m) : (m && m.name));
const LRegion = (r) => (window.L10n ? L10n.regionName(r) : r);
const LReward = (n) => (window.L10n ? L10n.rewardLabel(n) : n);
const LANGCUR = () => (window.L10n ? L10n.lang : 'zh');

 
function extractPasswords(text) {
  return Array.from(new Set(Array.from(String(text || '').matchAll(/(?:密码|密碼|口令)\s*(?:是|为|為)?[：:\s]*(\d{4})(?!\d)/g), hit => hit[1])));
}

 
 
 
 
 
 
 
const ZOOM_ANIM = new URLSearchParams(location.search).get('anim') !== '0';

const map = L.map('map', {
  crs: L.CRS.Simple,
  minZoom: -3,
  maxZoom: 4,
  maxBounds: [[-1000, -1000], [MAP_HEIGHT + 1000, MAP_WIDTH + 1000]],
  maxBoundsViscosity: 1.0,
  zoomControl: false,
  attributionControl: false,
  scrollWheelZoom: false,    
  doubleClickZoom: false,    
  zoomSnap: 0,               
  zoomAnimation: ZOOM_ANIM
});

const bounds = [[0, 0], [MAP_HEIGHT, MAP_WIDTH]];
L.imageOverlay('./assets/map.webp', bounds).addTo(map);
map.fitBounds(bounds);
 
(function initZoomBar() {
  const bar = document.getElementById('zoomBar');
  if (!bar) return;
  const val = document.getElementById('zoomVal');
   
  const sync = () => {
    const base = map.getBoundsZoom(bounds, false);
    const pct = Math.pow(2, map.getZoom() - base) * 100;
    val.textContent = (pct >= 100 ? Math.round(pct) : Math.round(pct * 10) / 10) + '%';
    map.getContainer().classList.toggle('region-labels-soft', pct > 245);
  };
   
  const ZOOM_STEP = Math.log2(1.15);   
  const clampZoom = z => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z));
  const step = d => {
    const target = clampZoom(map.getZoom() + d * ZOOM_STEP);
    if (Math.abs(target - map.getZoom()) < 1e-6) return;
    map.setZoom(target, { animate: false });
  };
  document.getElementById('zoomIn').addEventListener('click', () => step(1));
  document.getElementById('zoomOut').addEventListener('click', () => step(-1));

   
  const mapEl = document.getElementById('map');
  let dragging = false;
  map.on('dragstart', () => { dragging = true; });
  map.on('dragend', () => { dragging = false; });
   
  ['mouseup', 'touchend', 'pointerup', 'blur'].forEach(ev =>
    window.addEventListener(ev, () => { dragging = false; }, true));

  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
     
     
    if (dragging) return;
    map.stop();    
    const dir = e.deltaY < 0 ? 1 : -1;
    const target = clampZoom(map.getZoom() + dir * ZOOM_STEP);
    if (Math.abs(target - map.getZoom()) < 1e-6) return;
    const rect = mapEl.getBoundingClientRect();
    const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
    const anchor = map.containerPointToLatLng([cx, cy]);
    map.setZoom(target, { animate: false });
    const after = map.latLngToContainerPoint(anchor);
    map.panBy([after.x - cx, after.y - cy], { animate: false });
  }, { passive: false });
  map.on('zoomend resize', sync);
  sync();
})();

 

 
 
 
const POINT_ID_SCHEME            = 'region-blocks-v1';
const STORAGE_KEY_PROGRESS       = 'game_map_progress_region_v1';
const STORAGE_KEY_REGIONS        = 'game_map_regions';
const STORAGE_KEY_SHOW_REGIONS   = 'game_map_show_regions';
const STORAGE_KEY_HIDE_COLLECTED = 'game_map_hide_collected';
const STORAGE_KEY_ITEM_VIS       = 'game_map_item_visibility';
const STORAGE_KEY_REGION_VIS     = 'game_map_region_visibility';
const STORAGE_KEY_FIRST_HINT     = 'game_map_first_hint_seen';
const STORAGE_KEY_NOTES          = 'game_map_notes_region_v1';    
 
const markerArchive = markersData.slice();
const baseCategories = categories.slice();
const provisionalItems = new Set(markerArchive.filter(m=>m.provisional).map(m=>m.itemId));
const provisionalCategories = baseCategories.map(cat=>({
  ...cat, expanded:true, items:cat.items.filter(i=>provisionalItems.has(i.id)).map(i=>({...i}))
})).filter(cat=>cat.items.length);
let provisionalView = false;
function selectMapView() {
  document.dispatchEvent(new Event('sp:mapview'));
  let viewCategories = provisionalView ? provisionalCategories : baseCategories;
  categories.splice(0, categories.length, ...viewCategories);
  markersData.splice(0, markersData.length, ...markerArchive.filter(availableOnMap));
  showProvisional.checked = provisionalView;
  byId('exitProvisional').hidden = !provisionalView;
}

const { storage, copyToClipboard } = SilverMap;


 
 
 
let hideCollected       = false;             
let indoorOpen          = false;             
let showRegions         = true;              
 
 
 
let isMapMoving         = false;             
let regionVisibility    = {};                
let regions             = DEFAULT_REGIONS;   
const regionLayerGroup  = L.layerGroup().addTo(map);
map.createPane('districtLabels').style.zIndex = '550';  
const districtShapes = new Map();
let focusedRegionTimer;

function emphasizeDistrict(name) {
  clearTimeout(focusedRegionTimer);
  districtShapes.forEach((shape, key)=>shape.getElement()?.classList.toggle('region-focus', key === name));
  focusedRegionTimer = setTimeout(()=>{
    districtShapes.get(name)?.getElement()?.classList.remove('region-focus');
  }, 2800);
}

 
 
 
 
 
 
 
 
 
 
const byId = (id) => document.getElementById(id);

const sidebar             = byId('sidebar');
const sidebarToggleBtn    = byId('sidebarToggleBtn');
const sidebarExpandBtn    = byId('sidebarExpandBtn');
const searchInput         = byId('searchInput');
const searchResults       = byId('searchResults');
const categoryList        = byId('categoryList');
const regionDdBtn         = byId('regionDdBtn');
const regionDdPanel       = byId('regionDdPanel');
let ddTab = 'region';                  
const regionVisibleBadge  = byId('regionVisibleBadge');
const regionVisibleCount  = byId('regionVisibleCount');
const settingsBtn         = byId('settingsBtn');
const firstHint           = byId('firstHint');
const firstHintText       = byId('firstHintText');
const firstHintClose      = byId('firstHintClose');
const settingsOverlay     = byId('settingsOverlay');
const settingsPanel       = byId('settingsPanel');
const settingsClose       = byId('settingsClose');
const showRegionsSwitch   = byId('showRegionsSwitch');
const hideCollectedSwitch = byId('hideCollectedSwitch');
const btnExportProgress   = byId('btnExportProgress');
const btnImportProgress   = byId('btnImportProgress');
const importFileInput     = byId('importFileInput');
const btnResetProgress    = byId('btnResetProgress');
const detailOverlay       = byId('detailOverlay');
const detailPanel         = byId('detailPanel');
const detailContent       = byId('detailContent');
const detailClose         = byId('detailClose');
const lightbox            = byId('lightbox');
const lightboxImg         = byId('lightboxImg');
const lightboxClose       = byId('lightboxClose');

 
 
const PLACEHOLDER_IMAGE = '🐖';

const markerGroups = {};               
const markerRecords = new Map();       

const showProvisional = byId('showProvisional');
function availableOnMap(m) {
  return !!m.provisional === provisionalView;
}
function setProvisionalView(enabled) {
  provisionalView = enabled;
  refreshMapView();
}
showProvisional.addEventListener('change',()=>setProvisionalView(showProvisional.checked));
byId('exitProvisional').addEventListener('click',()=>setProvisionalView(false));

 
const rumorGroups = new Map();
let activeRange = null;
function rumorSiblings(m) {
  return m.range ? rumorGroups.get(m.range.join(',')) || [] : [];
}
function rangeLead(m) {
  return rumorSiblings(m).find(p=>!p.collected) || rumorSiblings(m)[0];
}
function clearRange() {
  if (activeRange) activeRange.layer.remove();
  map.getContainer().querySelector('.range-focus')?.classList.remove('range-focus');
  activeRange = null;
}
function focusQuestArea(data, [y,x,radius]) {
  clearRange();
  const layer = L.circle([y,x], {radius, interactive:false, weight:2, color:'#ffe2a0',
    dashArray:'6 5', fillColor:'#e4ae54', fillOpacity:0.14, className:'rumor-area'}).addTo(map);
  activeRange = {data, layer};
  map.fitBounds(layer.getBounds(), {padding:[48,60], maxZoom:2.3, animate:false});
}
function markRangeLead() {
  const el=markerRecords.get(rangeLead(activeRange.data)?.id)?.marker.getElement();
  el?.classList.add('range-focus');
}
function focusRange(m, fit = true) {
  if (!m.range) return;
  if (indoorOpen) IndoorMap.close();
  clearRange();
  const layer = L.rectangle(m.range,{interactive:false,weight:2,color:'#ffe2a0',dashArray:'6 5',
    fillColor:'#e4ae54',fillOpacity:0.18,className:'rumor-area'}).addTo(map);
  activeRange = {data:m,layer};
  markRangeLead();
  if (fit) {
    const right = map.getSize().x > 850 && detailPanel.classList.contains('active') ? detailPanel.offsetWidth : 0;
    const [[y,x],[y2,x2]]=m.range;
    const maxZoom = Math.min(y2-y,x2-x)<6 ? 3.6 : 2.3;
    map.fitBounds(m.range,{paddingTopLeft:[48,60],paddingBottomRight:[right+48,60],maxZoom,animate:false});
  }
}
map.on('click',clearRange);
document.addEventListener('sp:indoormode',clearRange);
document.addEventListener('sp:mapview',clearRange);

 
markersData.forEach(m => {
  if (!m.rewards && REWARD_TEMPLATES[m.itemId]) m.rewards = REWARD_TEMPLATES[m.itemId];
});

 
 
 
function isMarkerShown(data, item, zoom = map.getZoom()) {
  if (!availableOnMap(data)) return false;
  if (data.range && rangeLead(data)!==data) return false;
  if (indoorOpen) return false;                                          
  if (data.indoor) return false;                                         
  if (hideCollected && data.collected) return false;                     
  if (!isRegionVisible(regionOf(data))) return false;                    
  if (item.minZoom !== undefined && zoom < item.minZoom) return false;   
  return true;
}

 
 
 
 
 
 
const DUP_OFFSETS = [[0, 0], [16, 11], [-16, 11], [0, -16], [16, -11], [-16, -11]];

function collectPoint(data) {
  if (data.collected) return;
  data.collected = true;
  renderMarkers();
  renderCategories();
  return saveProgress();
}

// Handle the press before Leaflet or the browser starts middle-button scrolling.
document.addEventListener('mousedown', e => {
  if (e.button !== 1) return;
  const pin = e.target.closest('.custom-marker[data-point], .id-pin[data-point]');
  if (!pin) return;
  const data = markerRecords.get(pin.dataset.point)?.data;
  if (!data) return;
  e.preventDefault();
  e.stopPropagation();
  if (pickingCoord || window.IndoorMap?.isPicking() || data.collected) return;
  hideHoverCard();
  if (collectPoint(data)) showToast(T('ui.collected') + ' · ' + data.id);
}, true);

function buildMarkers() {
  const posSeen = new Map();
  rumorGroups.clear();
  for (const m of markersData) if (m.range) {
    const key=m.range.join(',');
    if (!rumorGroups.has(key)) rumorGroups.set(key,[]);
    rumorGroups.get(key).push(m);
  }
  categories.forEach(cat => {
    cat.items.forEach(item => {
      const group = L.layerGroup();
      markerGroups[item.id] = group;
      markersData.filter(m => m.itemId === item.id).forEach(data => {
        const key = data.range ? data.id : data.pos.join(',');
        const nth = posSeen.get(key) || 0;
        posSeen.set(key, nth + 1);
        const off = DUP_OFFSETS[nth] || DUP_OFFSETS[DUP_OFFSETS.length - 1];
        const marker = L.marker(data.pos, {
          itemId: item.id,
          icon: createIcon(item.icon, item.color, item.markerSize, off),
          opacity: data.collected ? 0.36 : 1,
          riseOnHover: true,
        });

         
        marker.on('add', () => {
          const el=marker.getElement();
          el.dataset.point=data.id;
          if (data.range) {
            el.classList.add('rumor-marker');
            el.setAttribute('aria-label',LMark(data)+' · '+T('ui.rumorRange'));
            const count=rumorSiblings(data).length;
            if (count>1) {
              const badge=document.createElement('span');
              badge.className='rumor-count';
              badge.textContent=count;
              el.append(badge);
            }
          }
        });
        marker.on('mouseover', () => showHoverCard(data,item,marker));
        marker.on('mouseout remove',hideHoverCard);
        marker.on('click', ({originalEvent}) => {
          if (originalEvent?.detail > 0) spawnRefinedSparks(originalEvent.clientX, originalEvent.clientY, 0.9);
          openDetailPanel(data, item);
        });
        markerRecords.set(data.id, {
          data, item, marker, group,
          shown: false,
          opacity: marker.options.opacity
        });
      });
    });
  });
}

 
 
function rebuildMarkers() {
  Object.values(markerGroups).forEach(g => map.removeLayer(g));
  Object.keys(markerGroups).forEach(k => delete markerGroups[k]);
  markerRecords.clear();
  buildMarkers();
  renderMarkers();
}

 
 
 

 
 
 
const ICON_BOX = {
  'gather_whitesand.svg': [0.137, 0.066, 0.648, 0.879],
  'gather_snail.svg': [0.094, 0.070, 0.805, 0.805],
  'gather_electrocore.svg': [0.086, 0.086, 0.844, 0.828],
  'gather_mistletoe.svg': [0.090, 0.117, 0.820, 0.785],
  'pin.png': [0.133, 0.008, 0.733, 0.983],
   
  'collect_paper.svg': [0.3308, 0.23, 0.3384, 0.54],
  'collect_painting.svg': [0.2408, 0.284, 0.5184, 0.432],
  'collect_record.svg': [0.2525, 0.2525, 0.495, 0.495],
  'collect_notice.svg': [0.275, 0.275, 0.45, 0.45],
   
  'chest_sky.svg': [0.381, 0.194, 0.238, 0.544],
  'mailbox.svg': [0.375, 0.3125, 0.25, 0.4625],
   
  'chest_basic.svg': [0.2625, 0.3875, 0.475, 0.35],
  'chest_fine.svg': [0.2625, 0.375, 0.475, 0.3625],
  'chest_gold.svg': [0.2625, 0.3625, 0.475, 0.375],
  'chest_safe.svg': [0.275, 0.275, 0.45, 0.45],
   
  'suspect.svg': [0.164, 0.164, 0.672, 0.672],
  'calibrate.svg': [0.227, 0.164, 0.609, 0.672],
  'cat.svg': [0.039, 0.133, 0.891, 0.656],
  'doorlock.svg': [0.102, 0.133, 0.734, 0.703],
  'package.svg': [0.160, 0.129, 0.832, 0.738],
  'rumor.svg': [0.119, 0.150, 0.762, 0.700],
  'errand_talk.svg': [0.18, 0.16, 0.64, 0.69],
  'errand_arrival.svg': [0.18, 0.12, 0.64, 0.75],
  'errand_follow.svg': [0.13, 0.14, 0.74, 0.68],
  'anecdote_talk.svg': [0.15, 0.16, 0.70, 0.69],
  'anecdote_arrival.svg': [0.15, 0.13, 0.70, 0.77],
  'anecdote_guide.svg': [0.13, 0.10, 0.76, 0.78],
  'boss.svg': [0.195, 0.148, 0.609, 0.703],
  'rescue.svg': [0.133, 0.133, 0.734, 0.734],
  'wallgame.svg': [0.102, 0.133, 0.797, 0.766],
  'repair.svg': [0.027, 0.039, 0.945, 0.875],
  'grid.svg': [0.148, 0.070, 0.703, 0.844],
  'restart.svg': [0.039, 0.059, 0.922, 0.902],
  'scene.svg': [0.289, 0.055, 0.422, 0.902],
  'danger.svg': [0.164, 0.195, 0.672, 0.641],
  'erosion.svg': [0.102, 0.055, 0.797, 0.891],
  'cell.svg': [0.164, 0.164, 0.672, 0.672]
};
 
function createIcon(iconUrl, color, size, offset) {
  const dx = offset ? offset[0] : 0;
  const dy = offset ? offset[1] : 0;
   
   
  if (iconUrl.startsWith('./') || iconUrl.startsWith('http')) {
    const px = size || 64;
     
    const key = iconUrl.split('/').pop();
    const b = ICON_BOX[key] || [0, 0, 1, 1];
    const PAD = 3;
    let left = b[0] * px - PAD;
    let top = b[1] * px - PAD;
    let w = b[2] * px + PAD * 2;
    let h = b[3] * px + PAD * 2;
    const cw = Math.max(8, Math.round(w));
    const ch = Math.max(8, Math.round(h));
    const ox = -Math.round(left);
    const oy = -Math.round(top);

    return L.divIcon({
      className: 'custom-marker',
      html: `<img src="${iconUrl}" style="position:absolute;left:${ox}px;top:${oy}px;width:${px}px;height:${px}px;object-fit:contain;pointer-events:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.6));">`,
      iconSize: [cw, ch],
       
      iconAnchor: [Math.round(px * 0.5 + ox) + dx, Math.round(px * 0.5 + oy) + dy]
    });
  }
   
  const px = size || 40;
  return L.divIcon({
    className: 'custom-marker',
    html: `<div style="width:${px}px;height:${px}px;display:flex;align-items:center;justify-content:center;` +
          `font-size:${Math.round(px * 0.78)}px;line-height:1;` +
          `filter:drop-shadow(0 2px 4px rgba(0,0,0,0.75));">${iconUrl}</div>`,
    iconSize: [px, px],
    iconAnchor: [px / 2 + dx, px / 2 + dy]
  });
}

 
function applyMarkerVisibility() {
  const z = map.getZoom();
  markerRecords.forEach(rec => {
    const shown = isMarkerShown(rec.data, rec.item, z);
    if (shown !== rec.shown) {
      if (shown) rec.marker.addTo(rec.group);
      else rec.group.removeLayer(rec.marker);
      rec.shown = shown;
    }
    const opacity = rec.data.collected ? 0.36 : 1;
    if (opacity !== rec.opacity) {
      rec.marker.setOpacity(opacity);
      rec.marker.getElement()?.classList.toggle('spot-collected', rec.data.collected);
      rec.opacity = opacity;
    }
  });
}

 
function applyGroupVisibility() {
  const z = map.getZoom();
  categories.forEach(cat => {
     
    cat.items.forEach(item => {
      const g = markerGroups[item.id];
      if (!g) return;
      const vis = item.visible;
       
      const show = vis && (item.minZoom === undefined || z >= item.minZoom);
      if (show && !map.hasLayer(g)) g.addTo(map);
      if (!show && map.hasLayer(g)) map.removeLayer(g);
    });
  });
}

 
function setIndoorMode(on) {
  if (indoorOpen === on) return;
  indoorOpen = on;
   
  if (on) { if (map.hasLayer(regionLayerGroup)) map.removeLayer(regionLayerGroup); }
  else if (!map.hasLayer(regionLayerGroup)) regionLayerGroup.addTo(map);
  document.dispatchEvent(new Event('sp:indoormode'));
  renderMarkers();
}

function renderMarkers() {
  applyMarkerVisibility();
  if (window.IndoorMap) IndoorMap.refresh();    
  applyGroupVisibility();
  if (activeRange) {
    const lead=activeRange.data.range ? rangeLead(activeRange.data) : activeRange.data;
    const rec=lead && markerRecords.get(lead.id);
    if (!rec?.shown || !rec.item.visible) clearRange();
    else if (lead.range) markRangeLead();
  }
  updateVisibleCount();
   
  if (selectedId) applySelection();
}

 
 
function updateVisibleCount() {
  const z = map.getZoom();
  let shown = 0;
  markerRecords.forEach(rec => {
    if (!rec.item.visible) return;
    if (isMarkerShown(rec.data, rec.item, z)) shown++;
  });
  if (!indoorOpen) updateVisibleBadge(shown);    
}

map.on('zoomend', renderMarkers);

 
 
 
 
let pickingCoord = false;
let toastEl = null, toastTimer = 0;

function showToast(msg) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'app-toast';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 1800);
}

const btnPickCoord = byId('btnPickCoord');
const toolCoordSwitch = byId('toolCoordSwitch');

const TOOL_COORD_KEY = 'sp_tool_coord';
const coordToolOn = () => storage.get(TOOL_COORD_KEY) === '1';
window.isCoordToolOn = coordToolOn;

function setPicking(on) {
  pickingCoord = on;
  document.body.classList.toggle('picking-coord', on);
  if (btnPickCoord) btnPickCoord.classList.toggle('on', on);
  if (on) showToast(T('ui.pickHint'));
}

if (btnPickCoord) {
  btnPickCoord.addEventListener('click', (e) => {
    e.stopPropagation();
    if (window.IndoorMap && IndoorMap.isPicking && IndoorMap.isPicking()) IndoorMap.endPick();
    setPicking(!pickingCoord);
  });
}

map.on('click', (e) => {
  if (!pickingCoord) return;
  const coord = e.latlng.lat.toFixed(1) + ', ' + e.latlng.lng.toFixed(1);
  copyToClipboard(coord).then(
    () => showToast(T('ui.copied') + ' · ' + coord),
    () => showToast(T('ui.copyFailed') + ' · ' + coord)
  );
});

 
 
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  const layers = [
    ['.lang-layer', () => {}], ['.intro-layer', el => el.querySelector('.intro-skip').click()],
    ['.about-mask', el => el.remove()], ['.tour-layer', el => el.querySelector('.tour-skip').click()],
    ['#musicPanel:not([hidden])', () => byId('musicClose').click()],
    ['.lightbox.active', closeLightbox], ['.settings-panel.active', closeSettings], ['.detail-panel.active', closeDetailPanel],
    ['body.picking-floor', () => IndoorMap.endPick()], ['body.picking-coord', () => setPicking(false)],
    ['#routeMenu[open]', el => { el.open=false; el.querySelector('summary').focus(); }],
    ['.search-results.active', el => el.classList.remove('active')], ['.region-dd-panel.open', el => el.classList.remove('open')],
    ['.leaflet-popup', () => map.closePopup(), () => {
       
      let open = false; map.eachLayer(layer => { if (layer instanceof L.Popup && layer.isOpen()) open = true; });
      return open;
    }], ['.indoor-drawer.open', () => IndoorMap.close()]
  ];
  for (const [selector, dismiss, isOpen] of layers) {
    const el = document.querySelector(selector);
    if (el && (!isOpen || isOpen())) { e.preventDefault(); e.stopImmediatePropagation(); dismiss(el); break; }
  }
}, true);

document.addEventListener('keydown', (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (!coordToolOn()) return;                     
    if (indoorOpen && window.IndoorMap && IndoorMap.togglePick) IndoorMap.togglePick();
    else if (btnPickCoord) setPicking(!pickingCoord);
  }
});

 
map.on('dblclick', (e) => {
  const t = e.originalEvent && e.originalEvent.target;
  if (t && t.classList && t.classList.contains('region-polygon')) return;
  const dir = (e.originalEvent && e.originalEvent.shiftKey) ? -1 : 1;
  map.setZoomAround(e.latlng, map.getZoom() + dir, { animate: false });
});

map.on('movestart', () => { isMapMoving = true; });
map.on('moveend', () => { isMapMoving = false; });

 
 
map.on('resize', () => {
  requestAnimationFrame(() => {
    regionLayerGroup.eachLayer(layer => { if (layer.redraw) layer.redraw(); });
  });
});

 
 
 
 
function regionOf(data) {
  return data.region || '未知区域';
}

 
 
 
 
function parseRegionFromName(name) {
  const i = name.lastIndexOf('-');
  return i === -1 ? '未知区域' : name.slice(i + 1).trim();
}

 
 
function assignRegions() {
  markersData.forEach(m => {
    if (typeof m.region === 'string' && m.region.trim()) m.region = m.region.trim();
    else m.region = parseRegionFromName(m.name);
  });

   
  const known = new Set(regions.map(r => r.name));
  const unknown = new Map();
  markersData.forEach(m => {
    if (!m.indoor && !known.has(m.region)) unknown.set(m.region, (unknown.get(m.region) || 0) + 1);
  });
  if (unknown.size) {
    console.warn('[区域] 以下名称不在已知区域列表内，请检查点位命名或补 region 字段：',
      Object.fromEntries(unknown));
  }

   
   
  const dirty = markersData.filter(m => m.name.includes('--'));
  if (dirty.length) {
    console.warn(`[区域] ${dirty.length} 条点位名称含有连续连字符，请改为单个「-」：`,
      [...new Set(dirty.slice(0, 10).map(m => m.name))]);
  }

  return unknown;
}

 
 
 
bindDetailControls();

 
 
 
bindSearch();

 
 
 
function regionVisibilityKey() {
  return provisionalView ? STORAGE_KEY_REGION_VIS + '_provisional' : STORAGE_KEY_REGION_VIS;
}
function loadRegionVisibility() {
  try { regionVisibility = JSON.parse(storage.get(regionVisibilityKey(), '{}')); }
  catch (e) { regionVisibility = {}; }
}

 
 
function blockOfRegion(name) {
  return regions.find(r => r && r.name === name) || null;
}
function isRegionVisible(name) {
  if (regionVisibility[name] === false) return false;
  if (provisionalView) return true;
  const block = blockOfRegion(name);
  return !block || block.visible !== false;
}

function setRegionVisible(name, visible) {
  regionVisibility[name] = visible;
  storage.set(regionVisibilityKey(), JSON.stringify(regionVisibility));
}

function updateVisibleBadge(shown) {
  if (regionVisibleCount) regionVisibleCount.textContent = shown;
  const dot = regionVisibleBadge && regionVisibleBadge.querySelector('.dot');
  if (dot) dot.classList.toggle('zero', shown === 0);
}

function renderRegionDropdown() {
  const panel = regionDdPanel;
  if (!panel) return;
  panel.classList.toggle('region-scenic-panel', ddTab === 'region');

  const tabBar =
    '<div class="rd-tabs">' +
      '<button type="button" class="rd-tab' + (ddTab === 'region' ? ' on' : '') + '" data-tab="region">' + T('ui.regionTab') + '</button>' +
      '<button type="button" class="rd-tab' + (ddTab === 'indoor' ? ' on' : '') + '" data-tab="indoor">' + T('ui.indoorTab') + '</button>' +
    '</div>';

  if (ddTab === 'indoor') {
    const scenes = (window.INDOOR && window.INDOOR.scenes) || [];
    const rows = scenes.map(sc => {
       
      const nf = sc.floors.length;
      const meta = nf + ' ' + T(nf === 1 ? 'ui.indoorFloorOne' : 'ui.indoorFloors');
      const scName = (window.IndoorMap && IndoorMap.displayName) ? IndoorMap.displayName(sc.id) : sc.name;
      return '<button type="button" class="in-row" data-scene="' + sc.id + '">' +
        '<span class="in-ic">⌂</span><span class="in-name">' + scName + '</span>' +
        '<span class="in-meta">' + meta + '</span><span class="in-go">›</span></button>';
    }).join('');
    panel.innerHTML = tabBar + (rows || '<div class="rd-empty">' + T('ui.indoorEmpty') + '</div>');
  } else {
    const stats = {};
    let totalOutdoor = 0, totalCollected = 0;
    markersData.forEach(m => {
      if (m.indoor) return;                      
      const r = regionOf(m);
      if (!stats[r]) stats[r] = { total: 0, collected: 0 };
      stats[r].total++;
      totalOutdoor++;
      if (m.collected) { stats[r].collected++; totalCollected++; }
    });
    const masterPct = totalOutdoor > 0 ? Math.min(100, (totalCollected / totalOutdoor) * 100) : 0;
    const rows = [`<div class="region-row master" data-region="__all__" title="${T('ui.regionToggleAll')}">
      <span class="region-dot"></span><span class="region-row-name">${T('ui.allRegions')}</span>
      <span class="region-row-count">${totalCollected}/${totalOutdoor}</span>
      <span class="region-row-bar" aria-hidden="true"><i style="width:${masterPct.toFixed(1)}%"></i></span></div>`];
    Object.keys(stats).sort((a, b) => stats[b].total - stats[a].total).forEach(name => {
      const visible = isRegionVisible(name);
      const st = stats[name];
      const pct = st.total > 0 ? Math.min(100, (st.collected / st.total) * 100) : 0;
      const done = st.total > 0 && st.collected >= st.total;
      const hasPoly = !!(blockOfRegion(name) && blockOfRegion(name).points && blockOfRegion(name).points.length >= 3);
      const locBtn = hasPoly
        ? `<button type="button" class="region-row-locate" data-locate="${SilverMap.escapeHTML(name)}" title="${uiExtra('locateRegion')}" aria-label="${uiExtra('locateRegion')}"><svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button>`
        : '';
      const regionKey = L10n.regionKey(name);
      const photo = regionKey ? `<img class="region-bg-photo" src="./assets/districts/${regionKey.slice(7)}.webp" alt="">` : '';
      rows.push(`<div class="region-row scenic${visible ? '' : ' off'}${done ? ' done' : ''}" data-region="${SilverMap.escapeHTML(name)}" title="${visible ? T('ui.regionHide') : T('ui.regionShow')}">
        ${photo}<span class="region-bg-scrim" aria-hidden="true"></span><span class="region-dot"></span>
        <span class="region-row-titles"><span class="region-row-name">${SilverMap.escapeHTML(LRegion(name))}</span><span class="region-row-en" lang="en">${SilverMap.escapeHTML(I18N.en[regionKey] || '')}</span></span>
        <span class="region-row-right"><span class="region-row-count">${st.collected}/${st.total}</span>${locBtn}</span>
        <span class="region-row-bar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span></div>`);
    });
    panel.innerHTML = tabBar + '<div class="region-scenic-list">' + rows.join('') + '</div>';

    panel.querySelectorAll('.region-row-locate').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const block = blockOfRegion(btn.dataset.locate);
        if (block && block.points && block.points.length >= 3) {
          map.fitBounds(L.latLngBounds(block.points), { padding: [48, 48], animate: ZOOM_ANIM, duration: 0.45 });
          emphasizeDistrict(block.name);
          regionDdPanel.classList.remove('open');
        }
      });
    });

    panel.querySelectorAll('.region-row').forEach(el => {
      const previewShape = on=>districtShapes.get(el.dataset.region)?.getElement()?.classList.toggle('region-hover', on);
      el.addEventListener('pointerenter', ()=>previewShape(true));
      el.addEventListener('pointerleave', ()=>previewShape(false));
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const name = el.dataset.region;
        if (name === '__all__') {
          const anyHidden = Object.keys(stats).some(r => !isRegionVisible(r));
          Object.keys(stats).forEach(r => {
            setRegionVisible(r, anyHidden);
            const block = blockOfRegion(r);
            if (block && !provisionalView) block.visible = anyHidden;
          });
          if (!provisionalView) saveRegionsToStorage();
          renderRegions();
        } else {
          const next = !isRegionVisible(name);
          setRegionVisible(name, next);
          const block = blockOfRegion(name);
          if (block && !provisionalView) { block.visible = next; saveRegionsToStorage(); }
          renderRegions();
        }
        renderRegionDropdown();
        renderFilterMarkers();
      });
    });
  }

   
  panel.querySelectorAll('.rd-tab').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      ddTab = el.dataset.tab;
      syncDdBtnLabel();
      renderRegionDropdown();
    });
  });

   
  panel.querySelectorAll('.in-row').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      regionDdPanel.classList.remove('open');
      if (window.IndoorMap) IndoorMap.open(el.dataset.scene);
    });
  });
}

 
function syncDdBtnLabel() {
  const label = regionDdBtn && regionDdBtn.querySelector('span[data-i18n="ui.allRegions"]');
  if (label) label.textContent = ddTab === 'indoor' ? T('ui.indoorTab') : T('ui.allRegions');
}

document.addEventListener('sp:progresschange', () => {
  if (ddTab === 'region') renderRegionDropdown();
});

regionDdBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  byId('routeMenu').open = false;
  syncDdBtnLabel();
  regionDdPanel.classList.toggle('open');
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.region-dd')) regionDdPanel.classList.remove('open');
});

 
 
 
function loadRegionsFromStorage() {
  try {
    const data = storage.get(STORAGE_KEY_REGIONS);
    if (!data) return;
    const parsed = JSON.parse(data);
     
     
    if (!Array.isArray(parsed)) throw new Error('区域存档不是数组');
    regions = parsed;
     
    regions.forEach(r => { if (typeof r.name === 'string') r.name = r.name.replace(/\s+/g, ''); });
  } catch (e) {
    console.warn('[区域] 存档读取失败，已回退默认区域：', e.message);
    regions = DEFAULT_REGIONS;
  }
}

function saveRegionsToStorage() {
  storage.set(STORAGE_KEY_REGIONS, JSON.stringify(regions));
}

 
function loadShowRegions() {
  showRegions = storage.get(STORAGE_KEY_SHOW_REGIONS) !== '0';
}

 
function regionCentroid(layer) {
  const rings = layer.getLatLngs();
  const ring = Array.isArray(rings[0]) ? rings[0] : rings;
  if (!ring || ring.length < 3) return null;
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[i], q = ring[j];
    const f = q.lat * p.lng - p.lat * q.lng;
    a += f;
    cx += (q.lat + p.lat) * f;
    cy += (q.lng + p.lng) * f;
  }
  a *= 3;
  if (!a) return null;
  return L.latLng(cx / a, cy / a);
}

function renderRegions() {
  regionLayerGroup.clearLayers();
  districtShapes.clear();
  if (!showRegions) return;

  regions.forEach(region => {
    if (!region.points || region.points.length < 3) return;
    if (!isRegionVisible(region.name)) return;

     
     
    const halo = L.polygon(region.points, { className:'district-outline-halo', interactive:false, fill:false });
    halo.addTo(regionLayerGroup);
    const polygon = L.polygon(region.points, { className: 'region-polygon' });
    polygon.addTo(regionLayerGroup);
    districtShapes.set(region.name, polygon);

     
    polygon.on('dblclick', (e) => {
      if (e && e.originalEvent) L.DomEvent.stop(e.originalEvent);    
      const box = polygon.getBounds();
       
      const ctr = regionCentroid(polygon) || box.getCenter();
       
      const z = Math.min(2, map.getBoundsZoom(box, false) - 0.12);
      const from = map.getCenter(), z0 = map.getZoom();
      map.flyTo(ctr, z, { duration: 0.8 });
       
      emphasizeDistrict(region.name);
       
      setTimeout(() => {
        const c = map.getCenter();
        const still = Math.abs(c.lat - from.lat) < 1 && Math.abs(c.lng - from.lng) < 1
                      && Math.abs(map.getZoom() - z0) < 0.01;
        if (still) map.setView(ctr, z, { animate: false });
      }, 800);
    });

     
     
    polygon.on('mouseover', () => {
      if (isMapMoving) return;
      const subtitle = document.querySelector('.map-text p');
      if (subtitle && !subtitle.dataset.hovering) {
        subtitle.dataset.original = subtitle.textContent;
        subtitle.dataset.hovering = 'true';
        subtitle.textContent = LRegion(region.name);    
      }
       
    });
    polygon.on('mouseout', () => {
      if (isMapMoving) return;
      const subtitle = document.querySelector('.map-text p');
      if (subtitle && subtitle.dataset.hovering) {
         
        subtitle.textContent = T('ui.subtitle');
        delete subtitle.dataset.hovering;
        delete subtitle.dataset.original;
      }
       
    });

    const center = polygon.getBounds().getCenter();
     
     
    const caption = document.createElement('span');
    const key = region.name ? L10n.regionKey(region.name) : 'ui.unnamedRegion';
    if (key) caption.dataset.regionLabelKey = key;
    caption.textContent = region.name ? LRegion(region.name) : T('ui.unnamedRegion');
    const plaque = document.createElement('span');
    plaque.className = 'region-plaque';
    caption.className = 'rp-title';
    const row = document.createElement('span');
    row.className = 'rp-wing-row';
    const subtitle = document.createElement('span');
    subtitle.className = 'rp-sub';
    const progressLabel = document.createElement('span');
    progressLabel.dataset.regionLabelKey = 'ui.regionProgress';
    progressLabel.textContent = T('ui.regionProgress');
    const value = document.createElement('span');
    value.dataset.district = region.name;
    subtitle.append(progressLabel, ' · ', value);
    row.append(subtitle);
    plaque.append(caption,row);
    const label = L.divIcon({
      className: 'region-label',
      html: plaque,
      iconSize: null
    });
    const labelMarker = L.marker(center, { icon:label, pane:'districtLabels', interactive:true, title:LRegion(region.name) });
    labelMarker.on('click', () => {
      if (pickingCoord) return;
      map.fitBounds(polygon.getBounds(), { padding:[48,48], animate:ZOOM_ANIM, duration:0.45 });
      emphasizeDistrict(region.name);
    }).addTo(regionLayerGroup);
  });
  document.dispatchEvent(new Event('sp:regionrender'));
}
 
 
 
function openSettings() {
  settingsOverlay.classList.add('active');
  settingsPanel.classList.add('active');
  showRegionsSwitch.checked = showRegions;
  hideCollectedSwitch.checked = hideCollected;
  if (toolCoordSwitch) toolCoordSwitch.checked = coordToolOn();
}
function closeSettings() {
  settingsOverlay.classList.remove('active');
  settingsPanel.classList.remove('active');
}
settingsBtn.addEventListener('click', openSettings);
settingsOverlay.addEventListener('click', closeSettings);
settingsClose.addEventListener('click', closeSettings);

showRegionsSwitch.addEventListener('change', (e) => {
  showRegions = e.target.checked;
  storage.set(STORAGE_KEY_SHOW_REGIONS, showRegions ? '1' : '0');
  renderRegions();
});

 
function applyCoordTool() {
  const on = coordToolOn();
  if (btnPickCoord) btnPickCoord.hidden = !on;
  if (!on) {
    if (pickingCoord) setPicking(false);
    if (window.IndoorMap && IndoorMap.isPicking && IndoorMap.isPicking()) IndoorMap.endPick();
  }
}
if (toolCoordSwitch) {
  toolCoordSwitch.checked = coordToolOn();
  toolCoordSwitch.addEventListener('change', (e) => {
    storage.set(TOOL_COORD_KEY, e.target.checked ? '1' : '0');
    applyCoordTool();
  });
}
applyCoordTool();
const btnReplayIntro = byId('btnReplayIntro');
if (btnReplayIntro) btnReplayIntro.addEventListener('click', () => {
  closeSettings();
  if (window.Onboarding) Onboarding.replay();
});
const btnOfficialChannels = byId('btnOfficialChannels');
if (btnOfficialChannels) btnOfficialChannels.addEventListener('click', () => {
  closeSettings();
  if (window.Onboarding) Onboarding.channels();
});

 
function loadHideCollected() {
  hideCollected = storage.get(STORAGE_KEY_HIDE_COLLECTED) === '1';
  hideCollectedSwitch.checked = hideCollected;
}

 
function refreshMapView() {
  closeDetailPanel();
  hideHoverCard();
  firstHint.classList.remove('show');
  regionDdPanel.classList.remove('open');
  searchInput.value = '';
  searchResults.classList.remove('active');
  searchResults.replaceChildren();
  selectMapView();
  loadRegionVisibility();
  loadItemVisibility();
  renderRegions();
  rebuildMarkers();
  renderCategories();
  categoryList.scrollTop = 0;
  syncQuickActions();
  document.dispatchEvent(new Event('sp:progresschange'));
}
hideCollectedSwitch.addEventListener('change', (e) => {
  hideCollected = e.target.checked;
  storage.set(STORAGE_KEY_HIDE_COLLECTED, hideCollected ? '1' : '0');
  renderFilterMarkers();
  renderCategories();
});
 
 
 
function toggleSidebar() {
  const isCollapsed = sidebar.classList.toggle('collapsed');
  sidebarToggleBtn.title = T(isCollapsed ? 'ui.sidebarExpand' : 'ui.sidebarCollapse');

  syncMapSizeNow();
}

 
 
 
 
 
 
 
let sizeRaf = null;
function syncMapSizeNow() {
  if (sizeRaf) return;                     
  sizeRaf = requestAnimationFrame(() => {
    sizeRaf = null;
    map.invalidateSize({ animate: false });    
  });
}

if (window.ResizeObserver) {
  const box = document.querySelector('.map-container');
  if (box) new ResizeObserver(syncMapSizeNow).observe(box);
}

sidebarToggleBtn.addEventListener('click', toggleSidebar);
sidebarExpandBtn.addEventListener('click', toggleSidebar);

 
sidebar.addEventListener('transitionend', (e) => {
  if (e.propertyName === 'width') {
    requestAnimationFrame(() => map.invalidateSize({ animate: false }));
  }
});

(function initMapViewport() {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  function fitViewport() {
     
    if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
    const height = viewport?.height || window.innerHeight;
    if (height > 0) root.style.setProperty('--visible-height', `${height}px`);
    root.style.setProperty('--visible-top', `${viewport?.offsetTop || 0}px`);
    syncMapSizeNow();
  }
  viewport?.addEventListener('resize', fitViewport);
  viewport?.addEventListener('scroll', fitViewport);
  window.addEventListener('resize', fitViewport);
  window.addEventListener('pageshow', fitViewport);
  fitViewport();

  const button = document.getElementById('fullscreenBtn');
  const standard = document.fullscreenEnabled && root.requestFullscreen && document.exitFullscreen;
  const webkit = document.webkitFullscreenEnabled && root.webkitRequestFullscreen && document.webkitExitFullscreen;
  if (!standard && !webkit) return;

  const active = () => (document.fullscreenElement || document.webkitFullscreenElement) === root;
  function syncButton() {
    const on = active();
    button.classList.toggle('is-fullscreen', on);
    button.dataset.i18nTitle = on ? 'ui.exitFullscreen' : 'ui.enterFullscreen';
    button.title = T(button.dataset.i18nTitle);
    button.setAttribute('aria-label', button.title);
    fitViewport();
  }
  function failed() {
    syncButton();
    showToast(T('ui.fullscreenFailed'));
  }
  document.addEventListener(standard ? 'fullscreenchange' : 'webkitfullscreenchange', syncButton);
  if (!standard) document.addEventListener('webkitfullscreenerror', failed);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      if (standard) {
        if (active()) await document.exitFullscreen();
        else await root.requestFullscreen({ navigationUI: 'hide' });
      } else if (active()) {
        document.webkitExitFullscreen();
      } else {
        root.webkitRequestFullscreen();
      }
    } catch {
      failed();
    } finally {
      button.disabled = false;
    }
  });
  button.hidden = false;
  syncButton();
})();

 
 
 
 
 
 
function itemVisibilityKey() {
  if (provisionalView) return STORAGE_KEY_ITEM_VIS + '_provisional';
  return STORAGE_KEY_ITEM_VIS;
}
function loadItemVisibility() {
  let saved = null;
  try { saved = JSON.parse(storage.get(itemVisibilityKey(), 'null')); } catch (e) {}
  const items = saved && saved.items ? saved.items : (saved || {});
  const expanded = saved && saved.expanded ? saved.expanded : null;
  questMenu.expanded = expanded?.quest ?? true;
  categories.forEach(cat => {
    cat.items.forEach(item => {
       
      item.visible = items[item.id] === true || (provisionalView && items[item.id] === undefined);
    });
     
    if (expanded && expanded[cat.id] !== undefined) cat.expanded = expanded[cat.id];
  });
}

function saveItemVisibility() {
  const items = {}, expanded = {};
  categories.forEach(cat => {
    cat.items.forEach(item => { items[item.id] = item.visible; });
    expanded[cat.id] = !!cat.expanded;
  });
  if (categories.some(c=>c.id==='errand' || c.id==='anecdote')) expanded.quest = questMenu.expanded;
  storage.set(itemVisibilityKey(), JSON.stringify({ items, expanded }));
}

 
 
 
 
 
 
 
 
 
function isCompactLayout() {
  return window.innerWidth <= 768 || window.innerHeight <= 500;
}

function showFirstHintOnce() {
  if (!byId('saveNotice').hidden || firstHint.classList.contains('show') || Number(regionVisibleCount?.textContent) !== 0 || storage.get(STORAGE_KEY_FIRST_HINT) === '1') return;

  firstHintText.textContent = isCompactLayout() ? T('ui.hintMobile') : T('ui.hintDesktop');
  firstHint.classList.add('show');

  const dismiss = () => {
    if (!firstHint.classList.contains('show')) return;   
    firstHint.classList.remove('show');
    storage.set(STORAGE_KEY_FIRST_HINT, '1');
  };
  firstHintClose.addEventListener('click', dismiss);
  setTimeout(dismiss, 8000);
}

 
 
 
 
 
loadRegionsFromStorage();
assignRegions();
initSaveProtection();
loadProgress();
loadNotes();
loadHideCollected();
selectMapView();
loadShowRegions();
loadRegionVisibility();
loadItemVisibility();
buildMarkers();
renderRegions();
renderMarkers();
renderCategories();
renderRegionDropdown();

 
(() => {
  const q = new URLSearchParams(location.search);
  const z = parseFloat(q.get('z'));
  const ll = (q.get('ll') || '').split(',').map(Number);
  if (isFinite(z)) {
    if (ll.length === 2 && ll.every(isFinite)) map.setView(ll, z, { animate: false });
    else map.setZoom(z, { animate: false });
  }
})();

 
(() => {
  const raw = new URLSearchParams(location.search).get('show');
  if (!raw) return;
  const ids = raw.split(',').map(v => v.trim()).filter(Boolean);
  if (!ids.length) return;
  categories.forEach(c => c.items.forEach(it => { if (ids.includes(it.id)) it.visible = true; }));
  renderMarkers();
  renderCategories();
})();

 
(() => {
  const id = new URLSearchParams(location.search).get('open');
  if (!id) return;
  const data = markerArchive.find(m => m.id === id);
  if (data?.provisional && !availableOnMap(data)) setProvisionalView(true);
  if (!data || !availableOnMap(data)) return;
  const item = findItemOfMarker(data) || (() => {
    let hit = null;
    categories.forEach(c => c.items.forEach(it => { if (it.id === data.itemId) hit = it; }));
    return hit;
  })();
  if (item) setTimeout(() => visitMarker(data), 60);
})();

 
 
 
if (isCompactLayout()) sidebar.classList.add('collapsed');
document.addEventListener('sp:introready', showFirstHintOnce, { once: true });

 
btnExportProgress.addEventListener('click', exportProgress);

 
btnImportProgress.addEventListener('click', () => importFileInput.click());
importFileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';  
  if (file) importProgress(file);
});

 
btnResetProgress.addEventListener('click', resetProgress);
 
 
 
 
document.addEventListener('sp:langchange', () => {
  syncDdBtnLabel();
  sidebarToggleBtn.title = T(sidebar.classList.contains('collapsed') ? 'ui.sidebarExpand' : 'ui.sidebarCollapse');
  renderCategories();
  renderRegionDropdown();
  renderRegions();
  if (window.IndoorMap && IndoorMap.relabel) IndoorMap.relabel();
  const selected = markerRecords.get(selectedId);
  for (const {data,marker} of markerRecords.values()) {
    if (data.range) marker.getElement()?.setAttribute('aria-label',LMark(data)+' · '+T('ui.rumorRange'));
  }
  if (selected) { const top = detailPanel.scrollTop; openDetailPanel(selected.data, selected.item); detailPanel.scrollTop = top; }
  if (firstHint.classList.contains('show')) firstHintText.textContent = T(isCompactLayout() ? 'ui.hintMobile' : 'ui.hintDesktop');
  if (searchResults.classList.contains('active')) searchInput.dispatchEvent(new Event('input'));
  updateVisibleCount();
});


 
 
 
 
const KONAMI = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
const RAIN_IMAGES = ['thinking','surprised','thumbsup','shy','goodbye','eyerub','reading','heart','pouting'];
let konamiBuffer = [];
let rainRunning = false;

function spawnCharRain() {
  if (rainRunning) return;
  rainRunning = true;

  const layer = document.createElement('div');
  layer.className = 'char-rain';
  layer.setAttribute('aria-hidden', 'true');

  const hint = document.createElement('div');
  hint.className = 'char-rain-hint';
  hint.textContent = '↑↑↓↓←→←→BA';
  layer.appendChild(hint);

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const count = reduced ? 12 : 72;
  let maxEnd = 0;

  for (let i = 0; i < count; i++) {
    const img = document.createElement('img');
    img.src = './assets/characters/rain/' + RAIN_IMAGES[i % RAIN_IMAGES.length] + '.png';
    img.alt = '';
    const size = 70 + Math.round(Math.random() * 120);      
    const dur = 5.0 + Math.random() * 5.0;                  
    const delay = Math.random() * 3.0;                      
    img.style.setProperty('--s', size + 'px');
    img.style.setProperty('--dur', dur + 's');
    img.style.setProperty('--delay', delay + 's');
    img.style.setProperty('--rot', (Math.random() * 40 - 20) + 'deg');
    img.style.setProperty('--drift', (Math.random() * 180 - 90) + 'px');
    img.style.left = (Math.random() * 96) + 'vw';
    layer.appendChild(img);
    maxEnd = Math.max(maxEnd, delay + dur);
  }

  document.body.appendChild(layer);
   
  setTimeout(() => { layer.remove(); rainRunning = false; }, (maxEnd + 0.6) * 1000);
}

document.addEventListener('keydown', (e) => {
   
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;

  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  konamiBuffer.push(key);
  if (konamiBuffer.length > KONAMI.length) konamiBuffer.shift();

  if (konamiBuffer.join('|') === KONAMI.join('|')) {
    konamiBuffer = [];
    spawnCharRain();
  }
});

