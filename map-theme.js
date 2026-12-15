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
const UI_EXTRA_LABELS = {
  progress: {
    zh: '档案收集进度',
    'zh-TW': '檔案收集進度',
    en: 'Archive Progress',
    ja: '収集進捗',
    ko: '수집 진행도'
  },
  copyPwd: {
    zh: '点击复制密码',
    'zh-TW': '點擊複製密碼',
    en: 'Click to copy code',
    ja: 'クリックしてコピー',
    ko: '클릭하여 복사'
  },
  hideCollected: {
    zh: '隐藏已收集',
    'zh-TW': '隱藏已收集',
    en: 'Hide Done',
    ja: '収集済を隠す',
    ko: '수집 숨김'
  },
  clearAll: {
    zh: '清空显示',
    'zh-TW': '清空顯示',
    en: 'Clear Map',
    ja: '全非表示',
    ko: '표시 비우기'
  },
  showAll: {
    zh: '全部显示',
    'zh-TW': '全部顯示',
    en: 'Show All',
    ja: 'すべて表示',
    ko: '모두 표시'
  },
  resetView: {
    zh: '重置视角',
    'zh-TW': '重設視角',
    en: 'Reset View',
    ja: '視点リセット',
    ko: '시점 초기화'
  },
  archived: {
    zh: '已归档',
    'zh-TW': '已歸檔',
    en: 'ARCHIVED',
    ja: '収集済',
    ko: '수집 완료'
  },
  parchmentTheme: {
    zh: '暖羊皮纸昼间主题',
    'zh-TW': '暖羊皮紙晝間主題',
    en: 'Warm Parchment (Day)',
    ja: '羊皮紙・昼テーマ',
    ko: '양피지 주간 테마'
  },
  toDayTheme: {
    zh: '切换暖羊皮纸昼间主题',
    'zh-TW': '切換暖羊皮紙晝間主題',
    en: 'Switch to Warm Parchment Day Theme',
    ja: '羊皮紙・昼テーマに切替',
    ko: '양피지 주간 테마로 전환'
  },
  toNightTheme: {
    zh: '切换深靛暗夜主题',
    'zh-TW': '切換深靛暗夜主題',
    en: 'Switch to Indigo Night Theme',
    ja: '深藍・夜テーマに切替',
    ko: '인디고 야간 테마로 전환'
  },
  toggleView: {
    zh: '切换卡片 / 紧凑列表视图',
    'zh-TW': '切換卡片 / 緊湊列表視圖',
    en: 'Toggle Grid / Compact List',
    ja: 'カード / リスト表示切替',
    ko: '카드 / 목록 보기 전환'
  },
  centerMarker: {
    zh: '居中定位',
    'zh-TW': '居中定位',
    en: 'Center on Map',
    ja: '地図で中央表示',
    ko: '지도 중앙 이동'
  },
  nextUncollected: {
    zh: '最近未收集',
    'zh-TW': '最近未收集',
    en: 'Nearest Undone',
    ja: '最寄りの未収集',
    ko: '가까운 미수집'
  },
  allSubCollected: {
    zh: '该分类已全部收集完成！',
    'zh-TW': '該分類已全部收集完成！',
    en: 'All items in this group collected!',
    ja: 'この分類はすべて収集済みです！',
    ko: '이 분류는 모두 수집 완료!'
  },
  locateRegion: {
    zh: '定位到该区域',
    'zh-TW': '定位到該區域',
    en: 'Fly to region',
    ja: 'このエリアへ移動',
    ko: '이 지역으로 이동'
  }
};
function uiExtra(key) {
  const map = UI_EXTRA_LABELS[key] || {};
  return map[LANGCUR()] || map.zh || '';
}

 
 
 
let hoverCardEl = null;
function hideHoverCard() {
  if (!hoverCardEl) hoverCardEl = document.getElementById('mapHoverCard');
  if (hoverCardEl) hoverCardEl.classList.remove('show');
}
function showHoverCard(data, item, marker) {
   
  if (window.matchMedia && window.matchMedia('(hover: none)').matches) return;
  if (detailPanel && detailPanel.classList.contains('active')) return;
  if (!hoverCardEl) hoverCardEl = document.getElementById('mapHoverCard');
  const container = document.querySelector('.map-container');
  if (!hoverCardEl || !container || !marker) return;

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pt = map.latLngToContainerPoint(marker.getLatLng());
  const pwd = extractPasswords(data.note || '');
  const hasImg = data.image && data.image !== PLACEHOLDER_IMAGE;
  const pwdBadge = pwd.length
    ? `<span class="hc-pwd">🔑 ${esc(pwd[0])}</span>`
    : '';
  const doneBadge = data.collected
    ? `<span class="hc-done">${esc(uiExtra('archived'))}</span>`
    : '';
  const thumb = hasImg
    ? `<div class="hc-thumb"><img src="${SilverMap.escapeHTML(data.image)}" alt=""></div>`
    : '';

  hoverCardEl.innerHTML =
    thumb +
    `<div class="hc-body">` +
      `<div class="hc-top"><span class="hc-id">${esc(data.id)}</span>${doneBadge}${pwdBadge}</div>` +
      `<div class="hc-title">${esc(LMark(data))}</div>` +
      `<div class="hc-sub">${esc(LItem(item))} · ${esc(LRegion(regionOf(data)))}</div>` +
      (data.range || data.provisional || data.photoSoon ?
        `<div class="hc-sub">${esc(T(data.range?'ui.rumorRange':data.provisional?'ui.checkPoint':'ui.photoSoon'))}</div>` : '') +
    `</div>`;

  hoverCardEl.classList.add('show');
   
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const cardW = hoverCardEl.offsetWidth || 230;
  const cardH = hoverCardEl.offsetHeight || 90;
  let left = pt.x - cardW / 2;
  let top = pt.y - cardH - 26;
  if (top < 64) top = pt.y + 28;
  left = Math.max(14, Math.min(cw - cardW - 14, left));
  top = Math.max(14, Math.min(ch - cardH - 14, top));
  hoverCardEl.style.left = Math.round(left) + 'px';
  hoverCardEl.style.top = Math.round(top) + 'px';
}

 
 
 
const THEME_KEY = 'sp_theme';
const VIEW_KEY = 'sp_cat_view';

function isParchmentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'parchment';
}
function applyTheme(theme) {
  const day = theme === 'parchment';
  if (day) document.documentElement.setAttribute('data-theme', 'parchment');
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem(THEME_KEY, day ? 'parchment' : 'night'); } catch (e) {}
  syncThemeControls();
}
function syncThemeControls() {
  const day = isParchmentTheme();
  const btn = document.getElementById('themeToggleBtn');
  const sw = document.getElementById('parchmentThemeSwitch');
  const lbl = document.getElementById('parchmentThemeLabel');
  if (btn) {
    const tip = day ? uiExtra('toNightTheme') : uiExtra('toDayTheme');
    btn.title = tip;
    btn.setAttribute('aria-label', tip);
  }
  if (sw) sw.checked = day;
  if (lbl) lbl.textContent = uiExtra('parchmentTheme');
}
function applyCatView(mode) {
  const isList = mode === 'list';
  if (categoryList) categoryList.classList.toggle('list-view', isList);
  const btn = document.getElementById('catViewToggleBtn');
  if (btn) {
    btn.classList.toggle('is-list', isList);
    btn.title = uiExtra('toggleView');
    btn.setAttribute('aria-label',btn.title);
    btn.setAttribute('aria-pressed',String(isList));
  }
  try { localStorage.setItem(VIEW_KEY, isList ? 'list' : 'grid'); } catch (e) {}
}

function syncSearchPlaceholder() {
  if (!searchInput || !searchInput.placeholder) return;
  searchInput.placeholder = searchInput.placeholder.replace(/^🔍\s*/, '');
}

function syncQuickActions() {
  const hideBtn = document.getElementById('btnQuickHideCollected');
  const hideLbl = document.getElementById('quickHideLabel');
  const clearBtn = document.getElementById('btnQuickClearAll');
  const clearLbl = document.getElementById('quickClearLabel');
  const resetBtn = document.getElementById('btnResetView');

  if (hideLbl) hideLbl.textContent = uiExtra('hideCollected');
  if (hideBtn && typeof hideCollectedSwitch !== 'undefined' && hideCollectedSwitch) {
    hideBtn.classList.toggle('on', !!hideCollectedSwitch.checked);
  }
  const anyVisible = categories.some(c => c.items.some(i => i.visible));
  if (clearLbl) clearLbl.textContent = anyVisible ? uiExtra('clearAll') : uiExtra('showAll');
  if (clearBtn) clearBtn.classList.toggle('has-active', anyVisible);
  if (resetBtn) {
    resetBtn.title = uiExtra('resetView');
    resetBtn.setAttribute('aria-label', uiExtra('resetView'));
  }
}

function updateGlobalProgress() {
  const labelEl = document.getElementById('globalProgressLabel');
  const countEl = document.getElementById('globalProgressCount');
  const pctEl = document.getElementById('globalProgressPct');
  const fillEl = document.getElementById('globalProgressFill');
  const ringEl = document.getElementById('globalProgressRing');
  const wrapEl = document.getElementById('globalProgress');
  if (!countEl || !fillEl) return;

  const validItemIds = new Set();
  categories.forEach(cat => cat.items.forEach(it => validItemIds.add(it.id)));
  let total = 0;
  let collected = 0;
  markersData.forEach(m => {
    if (!validItemIds.has(m.itemId)) return;
    total++;
    if (m.collected) collected++;
  });
  const pct = total > 0 ? (collected / total) * 100 : 0;
  const pctText = total > 0 && collected >= total
    ? '100%'
    : (pct > 0 && pct < 10 ? pct.toFixed(1) + '%' : Math.round(pct) + '%');

  if (labelEl) labelEl.textContent = provisionalView ? T('ui.provisionalLabel') : uiExtra('progress');
  countEl.textContent = `${collected} / ${total}`;
  if (pctEl) pctEl.textContent = pctText;
  fillEl.style.width = `${pct.toFixed(2)}%`;
  if (ringEl) {
    const circ = 119.38;
    ringEl.style.strokeDashoffset = (circ * (1 - pct / 100)).toFixed(2);
  }
  if (wrapEl) wrapEl.classList.toggle('is-complete', total > 0 && collected >= total);
  syncQuickActions();
}

document.addEventListener('DOMContentLoaded', () => {
  const dust = document.querySelector('.map-dust');
  for (let i=0; i<24; i++) {
    const mote = document.createElement('i');
    const size = 1.4 + Math.random() * 2.4;
    const duration = 1 / (.007 + Math.random() * .012);
    mote.style.width = mote.style.height = size+'px';
    mote.style.left = Math.random()*100+'%';
    mote.style.setProperty('--drift', (Math.random()-.5)*duration*.4+'vw');
    mote.style.setProperty('--rise', duration+'s');
    mote.style.setProperty('--phase', -Math.random()*duration+'s');
    dust.append(mote);
  }
  document.addEventListener('click', event=>{
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const control = event.target.closest('.item-card, #catViewToggleBtn, #btnQuickHideCollected, #btnQuickClearAll, #regionDdBtn, #routeMenu summary, #routeStart');
    if (!control) return;
    const box = control.getBoundingClientRect();
    const x = event.detail ? event.clientX : box.left+box.width/2;
    const y = event.detail ? event.clientY : box.top+box.height/2;
    if (control.matches('.item-card, #catViewToggleBtn, #routeStart')) {
      spawnRefinedSparks(x,y, control.id==='routeStart' ? .9 : .75);
    }
    const ripple = document.createElement('span');
    ripple.className = 'click-ripple';
    ripple.setAttribute('aria-hidden', 'true');
    ripple.style.left = (x-box.left)+'px';
    ripple.style.top = (y-box.top)+'px';
    ripple.style.width = ripple.style.height = Math.max(box.width,box.height)*2+'px';
    control.append(ripple);
    setTimeout(()=>ripple.remove(),540);
  }, true);
   
  setTimeout(() => {

    syncQuickActions();
    syncThemeControls();
  }, 0);

   
  try {
    applyCatView(localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid');
  } catch (e) { applyCatView('grid'); }

  const viewToggleBtn = document.getElementById('catViewToggleBtn');
  if (viewToggleBtn) {
    viewToggleBtn.addEventListener('click', () => {
      const next = categoryList && categoryList.classList.contains('list-view') ? 'grid' : 'list';
      applyCatView(next);
      animateCategoryCards(categoryList);
    });
  }

   
  const themeBtn = document.getElementById('themeToggleBtn');
  const themeSw = document.getElementById('parchmentThemeSwitch');
  if (themeBtn) {
    let flashTimer;
    themeBtn.addEventListener('click', event => {
      applyTheme(isParchmentTheme() ? 'night' : 'parchment');
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const rect = themeBtn.getBoundingClientRect();
      const veil = document.getElementById('themeRippleVeil');
      veil.style.setProperty('--tx', (event.detail ? event.clientX : rect.left+rect.width/2)+'px');
      veil.style.setProperty('--ty', (event.detail ? event.clientY : rect.top+rect.height/2)+'px');
      veil.classList.add('flash');
      clearTimeout(flashTimer);
      flashTimer = setTimeout(()=>veil.classList.remove('flash'),340);
    });
  }
  if (themeSw) {
    themeSw.addEventListener('change', () => {
      applyTheme(themeSw.checked ? 'parchment' : 'night');
    });
  }

   
  const btnQuickHide = document.getElementById('btnQuickHideCollected');
  if (btnQuickHide && hideCollectedSwitch) {
    btnQuickHide.addEventListener('click', () => {
      hideCollectedSwitch.checked = !hideCollectedSwitch.checked;
      hideCollectedSwitch.dispatchEvent(new Event('change'));
      syncQuickActions();
    });
    hideCollectedSwitch.addEventListener('change', syncQuickActions);
  }

   
  const btnQuickClear = document.getElementById('btnQuickClearAll');
  if (btnQuickClear) {
    btnQuickClear.addEventListener('click', () => {
      const anyVisible = categories.some(c => c.items.some(i => i.visible));
      categories.forEach(c => c.items.forEach(i => { i.visible = !anyVisible; }));
      saveItemVisibility();
      categoryList.querySelectorAll('.category').forEach(div=>{
        syncCategoryVisibility(categories.find(cat=>cat.id === div.dataset.id), div);
      });
      syncQuickActions();
      renderFilterMarkers();
    });
  }

   
  const btnResetView = document.getElementById('btnResetView');
  if (btnResetView) {
    btnResetView.addEventListener('click', () => {
      map.fitBounds(bounds, { animate: ZOOM_ANIM, duration: 0.45 });
    });
  }

   
  const coordValEl = document.getElementById('mapCoordVal');
  if (map) {
    map.on('movestart zoomstart', hideHoverCard);
    if (coordValEl) {
      map.on('mousemove', (e) => {
        const x = Math.round(e.latlng.lng);
        const y = Math.round(e.latlng.lat);
        if (x >= 0 && x <= MAP_WIDTH && y >= 0 && y <= MAP_HEIGHT) {
          coordValEl.textContent = `${x} · ${y}`;
        }
      });
    }
  }

});
document.addEventListener('sp:langchange', () => {syncThemeControls();syncQuickActions();applyCatView(categoryList.classList.contains('list-view') ? 'list' : 'grid');hideHoverCard();});
