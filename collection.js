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
  'use strict';
  const shortcut = byId('fieldShortcut');
  const idleMs = 5000;
   
  const recent = new Set();
  let quick = false, saving = false, timer;

  function setMode(on) {
    quick = on;
    shortcut.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('field-quick', on);
  }

  function restartTimer() {
    clearTimeout(timer);
    if (quick || recent.size) timer = setTimeout(exit, idleMs);
  }

  function exit() {
    clearTimeout(timer);
    setMode(false);
    if (recent.size) {
      recent.clear();
      renderMarkers();
    }
  }

  shortcut.addEventListener('click', () => {
    if (quick) return exit();
    const hasPins = indoorOpen ? document.querySelector('.id-pin[data-point]') :
      markersData.some(m => findItemOfMarker(m)?.visible && !m.indoor && availableOnMap(m) && isRegionVisible(regionOf(m)));
    if (!hasPins) return showToast(T('field.choose'));
    if (!byId('routeGuide').hidden) byId('routeEnd').click();
    if (!byId('musicPanel').hidden) byId('musicClose').click();
    if (selectedId) closeDetailPanel();
    if (firstHint.classList.contains('show')) firstHintClose.click();
    if (pickingCoord) setPicking(false);
    if (IndoorMap.isPicking()) IndoorMap.endPick();
    if (isCompactLayout() && !sidebar.classList.contains('collapsed')) toggleSidebar();
    hideHoverCard();
    setMode(true);
    restartTimer();
  });

  function enabled() {

    return !pickingCoord && !IndoorMap.isPicking() && byId('routeGuide').hidden;
  }

  function activate(m) {
    if (markerRecords.get(m.id)?.data !== m || !availableOnMap(m)) return;
    if (rumorSiblings(m).length > 1) {
      exit();
      openDetailPanel(m, findItemOfMarker(m));
      return;
    }
    if (selectedId === m.id) closeDetailPanel();
    m.collected = !m.collected;
    if (hideCollected && m.collected) recent.add(m);
    else recent.delete(m);
    restartTimer();
    saving = true;
    let saved;
    try { saved = saveProgress(); } finally { saving = false; }
    hideHoverCard();
    renderMarkers();
    renderCategories();
    document.dispatchEvent(new CustomEvent('sp:fieldmark', {detail:m.collected}));
    if (!saved) showToast(T('field.failed'));
  }

  byId('routeStart').addEventListener('click', exit);
  hideCollectedSwitch.addEventListener('change', exit, true);
  document.addEventListener('sp:progresschange', () => { if (!saving) exit(); });
  document.addEventListener('sp:mapview', exit);
  document.addEventListener('sp:indoormode', () => {
    exit();
    if (indoorOpen) document.querySelector('.indoor-drawer .id-controls').prepend(shortcut);
    else byId('zoomOut').before(shortcut);
  });

  window.QuickMark = {
    exit,
    retain: m => recent.has(m),
    press(m) {
      if (!quick || !enabled()) return false;
      activate(m);
      return true;
    }
  };
  bindCollectionInput({resolve:el => markerRecords.get(el.dataset.point)?.data, activate, enabled, restartTimer});
})();
