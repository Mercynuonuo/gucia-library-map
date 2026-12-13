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
function loadProgress() {
  try {
    const saved = storage.get(STORAGE_KEY_PROGRESS);
    if (!saved) return;
    const progress = JSON.parse(saved);  
    if (Array.isArray(progress)) {
      const ids = new Set(progress);
      markersData.forEach(m => { m.collected = ids.has(m.id); });
      return;
    }
    markersData.forEach(m => {
      if (progress[m.id] !== undefined) {
        m.collected = progress[m.id];
      }
    });
  } catch (e) {}
}

function saveProgress() {
  storage.set(STORAGE_KEY_PROGRESS, JSON.stringify(markersData.filter(m => m.collected).map(m => m.id)));
  document.dispatchEvent(new Event('sp:progresschange'));
}

function exportProgress() {
  const progress = { __idScheme: POINT_ID_SCHEME };
  markersData.forEach(m => progress[m.id] = m.collected);
   
  const notes = {};
  markersData.forEach(m => { if (m.note) notes[m.id] = m.note; });
  if (Object.keys(notes).length) progress.__notes = notes;
  const blob = new Blob([JSON.stringify(progress, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'silver_palace_progress.json';
  a.click();
  URL.revokeObjectURL(url);
}

function resetProgress() {
  if (!confirm(T('ui.confirmReset'))) return;
  markersData.forEach(m => m.collected = false);
  saveProgress();
  renderMarkers();
  renderCategories();
}

 
 
 
 
 
function loadNotes() {
  try {
    const saved = JSON.parse(storage.get(STORAGE_KEY_NOTES, '{}'));
    markersData.forEach(m => {
      if (typeof saved[m.id] === 'string') m.note = saved[m.id];
    });
  } catch (e) {}
}
 
function validateProgressFile(saved) {
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!object(saved) || saved.__idScheme !== POINT_ID_SCHEME) throw Error('incompatible point numbering');
  const ids = new Set(markersData.map(m => m.id));
  const progress = {};
  for (const [id, value] of Object.entries(saved)) {
    if (id === '__idScheme' || id === '__notes') continue;
    if (!ids.has(id) || typeof value !== 'boolean') throw Error('invalid point progress');
    progress[id] = value;
  }
  if (!Object.keys(progress).length) throw Error('empty point progress');
  let notes = null;
  if (Object.prototype.hasOwnProperty.call(saved, '__notes')) {
    if (!object(saved.__notes)) throw Error('invalid notes');
    notes = {};
    for (const [id, value] of Object.entries(saved.__notes)) {
      if (!ids.has(id) || typeof value !== 'string') throw Error('invalid point note');
      notes[id] = value;
    }
  }
  return {progress, notes};
}
