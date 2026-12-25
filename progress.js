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
 
function progressMarkers() {
  return markerArchive;
}

 
let saveRows;
function saveRecords() {
  if (saveRows) return saveRows;
  const rows = progressMarkers().slice();
  const active = new Set(rows.map(m=>m.id));
  const ranges = [
    ['CN05',2,5], ['CN05',7,40],
    ['GM05',1,2], ['GM05',12,18], ['GM05',24,58]
  ];
  for (const [prefix, first, last] of ranges) {
    for (let n=first; n<=last; n++) {
      const id = prefix + String(n).padStart(2,'0');
      if (!active.has(id)) rows.push({id, collected:false, saveOnly:true});
    }
  }
  for (const id of ['DZ0202','HR0202']) {
    if (!active.has(id)) rows.push({id, collected:false, saveOnly:true});
  }
  saveRows = rows;
  return rows;
}

function countsForExploration(marker) {
  return marker.categoryId !== 'gather';
}

 
const indoorRegions = new Map((window.INDOOR?.scenes || []).map(scene => [scene.id, scene.region]));

function regionProgressStats() {
  const stats = Object.create(null);
  let total = 0, totalCollected = 0;
  for (const marker of markersData) {
    const scene = marker.indoor?.s;
    const name = scene ? indoorRegions.get(scene) || regionOf(marker).split('·')[0] : regionOf(marker);
    const row = stats[name] ??= { total: 0, collected: 0 };
    if (!countsForExploration(marker)) continue;
    const done = marker.collected ? 1 : 0;
    row.total++;
    row.collected += done;
    total++;
    totalCollected += done;
  }
  return { stats, total, totalCollected };
}

const HISTORY_KEY = 'sp_progress_history_region_v1';
const VERSION_KEY = 'sp_progress_version_region_v1';
const REMINDER_KEY = 'sp_backup_reminder_at';
const REMINDER_PERIOD = 7 * 24 * 60 * 60 * 1000;
const saveVersion = String(window.APP_VERSION || '').split(' · ')[0];
const originalNotes = new Map();
let noticeKind = '', saveUiReady = false, storageWarning = false;

function writeSave(key, value) {
  const ok = storage.set(key,value);
  if (!ok) warnStorage();
  return ok;
}
function warnStorage() {
  if (storageWarning) return;
  storageWarning = true;
  byId('saveWarning').hidden = false;
  if (saveUiReady) showSaveNotice('unavailable');
}
function showSaveNotice(kind) {
  noticeKind = kind;
  byId('saveNotice').hidden = !kind;
  if (!kind) return;
  firstHint.classList.remove('show');
  byId('saveNoticeText').textContent = T('save.'+kind);
  byId('saveNoticeAction').textContent = T(kind==='offline'?'ui.importProgress':'ui.exportProgress');
}
function backupDue() {
  const last = Number(storage.get(REMINDER_KEY));
  return byId('backupReminders').checked && last>0 && Date.now()-last>=REMINDER_PERIOD &&
    progressMarkers().some(m=>m.collected);
}
function remindLater() {
  storage.set(REMINDER_KEY,String(Date.now()));
  showSaveNotice('');
}
function readSnapshots() {
  try {
    const rows = JSON.parse(storage.get(HISTORY_KEY,'[]'));
    if (Array.isArray(rows)) return rows.filter(r=>r && Number.isFinite(r.time) &&
      ['upgrade','import','reset','restore'].includes(r.reason) && Array.isArray(r.ids) &&
      r.notes && typeof r.notes==='object' && !Array.isArray(r.notes));
  } catch {}
  return [];
}
function snapshot(reason, ids = collectedIds(), notes = editedNotes(), version = saveVersion) {
  const history = readSnapshots();
  const row = {reason, time:Date.now(), version, ids, notes};
   
  const rows = [row,...history];
  const update = rows.find(r=>r.reason==='upgrade');
  const kept = rows.slice(0,5);
  if (update && !kept.includes(update)) kept[4]=update;
  const ok = writeSave(HISTORY_KEY,JSON.stringify(kept));
  renderHistory();
  return ok;
}
function renderHistory() {
  const rows = readSnapshots();
  byId('historyCount').textContent = `(${rows.length})`;
  const list = byId('historyRows');
  list.replaceChildren();
  if (!rows.length) list.textContent = T('save.empty');
  for (const row of rows) {
    const entry = document.createElement('div');
    const label = document.createElement('span');
    const date = new Date(row.time).toLocaleString(LANGCUR(),{
      year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
    });
    const version = /^v[\d.]+$/.test(row.version) ? ' · '+row.version : '';
    label.textContent = T('save.'+row.reason)+version;
    const sub = document.createElement('small');
    sub.textContent = date+' · '+T('save.count',{n:new Set(row.ids.map(savedPointId)).size});
    label.append(sub);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = T('save.recover');
    button.onclick = ()=>restoreSnapshot(row);
    entry.append(label,button);
    list.append(entry);
  }
}
function collectedIds() {
  return saveRecords().filter(m=>m.collected).map(m=>m.id);
}
function editedNotes() {
  const notes = {};
  for (const m of saveRecords()) {
    if ((m.note||'')!==originalNotes.get(m.id)) notes[m.id]=m.note||'';
  }
  return notes;
}
function initSaveProtection() {
  for (const m of saveRecords()) originalNotes.set(m.id,m.note||'');
  const previous = storage.get(VERSION_KEY);
  const raw = storage.get(STORAGE_KEY_PROGRESS);
  const rawNotes = storage.get(STORAGE_KEY_NOTES);
  if (!storage.canWrite()) warnStorage();
  let canStamp = true;
  if (previous!==saveVersion && (raw || rawNotes)) {
    try {
      const state = JSON.parse(raw||'[]');
      const notes = JSON.parse(rawNotes||'{}');
      if (!state || typeof state!=='object' || !notes || typeof notes!=='object' || Array.isArray(notes)) throw Error();
      if (!Array.isArray(state)) migratePointKeys(state, true);
      const ids = Array.isArray(state) ? state : Object.keys(state).filter(k=>state[k]===true);
      if (ids.length || Object.keys(notes).length) canStamp=snapshot('upgrade',ids,notes,previous || '');
    } catch { canStamp=false; warnStorage(); }
  }
  if (previous!==saveVersion && canStamp) writeSave(VERSION_KEY,saveVersion);
  const reminders=byId('backupReminders');
  reminders.checked=storage.get('sp_backup_reminders')!=='0';
  reminders.onchange=()=>{
    storage.set('sp_backup_reminders',reminders.checked?'1':'0');
    if (noticeKind==='remind') showSaveNotice('');
    if (reminders.checked) storage.set(REMINDER_KEY,String(Date.now()));
  };
  if (raw && !storage.get(REMINDER_KEY)) storage.set(REMINDER_KEY,String(Date.now()));
  byId('saveNoticeClose').onclick=()=>{
    const startTips=noticeKind==='offline';
    if (noticeKind==='remind') remindLater();
    else showSaveNotice('');
    if (startTips) showFirstHintOnce();
  };
  byId('saveNoticeAction').onclick=()=>{
    if (noticeKind==='offline') { showSaveNotice(''); importFileInput.click(); }
    else exportProgress();
  };
  byId('saveHistory').addEventListener('toggle',renderHistory);
  document.addEventListener('sp:langchange',()=>{ renderHistory(); showSaveNotice(noticeKind); });
  document.addEventListener('sp:introready',()=>{
    saveUiReady=true;
    if (storageWarning) showSaveNotice('unavailable');
    else if (location.protocol==='file:' && !raw && !rawNotes && !storage.get('sp_offline_import_seen')) {
      storage.set('sp_offline_import_seen','1');
      showSaveNotice('offline');
    } else if (backupDue()) showSaveNotice('remind');
  },{once:true});
  renderHistory();
}

const mergedPointIds = new Map([
  ['RR0103', 'RR0102'],
  ['EG0901', 'EG0902']
]);
const savedPointAliases = new Map([
  ...mergedPointIds,
  ['NT1201', 'PP1202'],
  ['NT1202', 'PP1203']
]);
function savedPointId(id) {
  return savedPointAliases.get(id) || id;
}
function migratePointKeys(values, isProgress = false) {
  for (const [oldId, id] of savedPointAliases) {
    if (values[oldId] === undefined) continue;
     
    if (values[id] === undefined || (isProgress && mergedPointIds.has(oldId) && values[oldId] === true)) {
      values[id] = values[oldId];
    }
    delete values[oldId];
  }
}

function loadProgress() {
  try {
    const saved = storage.get(STORAGE_KEY_PROGRESS);
    if (!saved) return;
    const progress = JSON.parse(saved);  
    if (Array.isArray(progress)) {
      const ids = new Set(progress.map(savedPointId));
      saveRecords().forEach(m => { m.collected = ids.has(m.id); });
      return;
    }
    migratePointKeys(progress, true);
    saveRecords().forEach(m => {
      if (progress[m.id] !== undefined) {
        m.collected = progress[m.id];
      }
    });
  } catch (e) {}
}

function saveProgress() {
  const ok=writeSave(STORAGE_KEY_PROGRESS, JSON.stringify(collectedIds()));
  if (!storage.get(REMINDER_KEY)) storage.set(REMINDER_KEY,String(Date.now()));
  if (!storageWarning && saveUiReady && backupDue() && !noticeKind) showSaveNotice('remind');
  document.dispatchEvent(new Event('sp:progresschange'));
  return ok;
}

function exportProgress() {
  const progress = { __idScheme: POINT_ID_SCHEME };
   
  const notes = {};
  for (const m of saveRecords()) {
    if (m.saveOnly && !m.collected && !m.note) continue;
    progress[m.id] = m.collected;
    if (m.note) notes[m.id] = m.note;
  }
  if (Object.keys(notes).length) progress.__notes = notes;
  const blob = new Blob([JSON.stringify(progress, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'silver_palace_progress_'+new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  remindLater();
}

function resetProgress() {
  if (!confirm(T('ui.confirmReset'))) return;
  if (!snapshot('reset') && !confirm(T('save.noBackup'))) return;
  saveRecords().forEach(m => m.collected = false);
  if (noticeKind==='remind') showSaveNotice('');
  saveProgress();
  renderMarkers();
  renderCategories();
}

 
 
 
 
 
function loadNotes() {
  try {
    const saved = JSON.parse(storage.get(STORAGE_KEY_NOTES, '{}'));
    migratePointKeys(saved);
    saveRecords().forEach(m => {
      if (typeof saved[m.id] === 'string') m.note = saved[m.id];
    });
  } catch (e) {}
}
 
function validateProgressFile(saved) {
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!object(saved) || saved.__idScheme !== POINT_ID_SCHEME) throw Error('incompatible point numbering');
  const ids = new Set(saveRecords().map(m => m.id));
  const skipped = new Set();
  function known(id) {
    if (ids.has(id)) return true;
    if (!/^[A-Z]+\d{4}$/.test(id) || id.endsWith('0000')) throw Error('invalid point ID');
    skipped.add(id);
    return false;
  }
  const progress = {};
  for (const [id, value] of Object.entries(saved)) {
    if (id === '__idScheme' || id === '__notes') continue;
    if (typeof value !== 'boolean') throw Error('invalid point progress');
    if (known(savedPointId(id))) progress[id] = value;
  }
  migratePointKeys(progress, true);
  if (!Object.keys(progress).length) throw Error('empty point progress');
  let notes = null;
  if (Object.prototype.hasOwnProperty.call(saved, '__notes')) {
    if (!object(saved.__notes)) throw Error('invalid notes');
    notes = {};
    for (const [id, value] of Object.entries(saved.__notes)) {
      if (typeof value !== 'string') throw Error('invalid point note');
      if (known(savedPointId(id))) notes[id] = value;
    }
    migratePointKeys(notes);
  }
  return {progress, notes, skipped:skipped.size};
}

function applySavedState(state,reason) {
  if (!snapshot(reason) && !confirm(T('save.noBackup'))) return;
  for (const m of saveRecords()) {
    if (Object.prototype.hasOwnProperty.call(state.progress,m.id)) m.collected=state.progress[m.id];
    if (reason==='restore') m.note=originalNotes.get(m.id);
    if (state.notes && Object.prototype.hasOwnProperty.call(state.notes,m.id)) m.note=state.notes[m.id];
  }
  const notesSaved=writeSave(STORAGE_KEY_NOTES,JSON.stringify(editedNotes()));
  const progressSaved=saveProgress();
  renderMarkers();
  renderCategories();
  if (!notesSaved || !progressSaved) {
    alert(T('save.unavailable'));
    return;
  }
  remindLater();
  const result=T(reason==='restore'?'save.restored':'ui.alertImportOk');
  alert(result+(state.skipped?'\n'+T('save.skipped',{n:state.skipped}):''));
}

function restoreSnapshot(row) {
  const file=Object.create(null);
  file.__idScheme=POINT_ID_SCHEME;
  file.__notes=row.notes;
  for (const m of saveRecords()) file[m.id]=false;
  for (const id of row.ids) {
    if (typeof id!=='string' || !/^[A-Z]+\d{4}$/.test(id)) return alert(T('ui.alertImportBad'));
    file[savedPointId(id)]=true;
  }
  let state;
  try { state=validateProgressFile(file); }
  catch { return alert(T('ui.alertImportBad')); }
  if (row.ids.length && !Object.values(state.progress).some(Boolean)) return alert(T('ui.alertImportBad'));
  if (confirm(T('save.confirmRestore',{n:new Set(row.ids.map(savedPointId)).size}))) applySavedState(state,'restore');
}

function importProgress(file) {
  const reader=new FileReader();
  reader.onerror=()=>alert(T('ui.alertImportBad'));
  reader.onload=()=>{
    let state;
    try { state=validateProgressFile(JSON.parse(reader.result.replace(/^\uFEFF/,''))); }
    catch { return alert(T('ui.alertImportBad')); }
    applySavedState(state,'import');
  };
  reader.readAsText(file);
}
