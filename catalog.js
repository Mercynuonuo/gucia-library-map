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
const bookCatalog = (() => {
  'use strict';
  const esc = SilverMap.escapeHTML;
  const collection = categories.find(c=>c.id==='collect');
  const original = new Map(collection.items.map(item=>[item.id,item]));
  const book = {...original.get('gather_paper'), id:'catalog_book', name:'典籍馆藏'};
  const story = {id:'catalog_story', name:'街谈巷议', icon:'./assets/icons/errand_talk.svg',
    markerSize:35, iconInset:.78, color:book.color, visible:true};
  const scraps = {...original.get('gather_notice'), id:'catalog_scraps', name:'散页与告示'};
  collection.items = [book, story, original.get('gather_painting'), original.get('gather_phonograph'), scraps, original.get('collect_special')];
  const safeId = 'SF0302';

   
  const links = {
    1:'PP0501', 2:'PP0503', 3:'NT0501', 4:'PP0502', 5:'PP0401', 6:'PP1001', 7:'PP0903',
    8:'PP0901', 9:'PP1104', 11:'PP1105', 12:'PP1106', 13:'PP1101', 14:'PP1103', 15:'PP1102',
    16:'PP0902', 17:'NT0701', 18:'NT0702', 19:'PP0301', 24:'PP0005', 25:'PP0003',
    26:'NT0001', 27:'PP0004', 28:'NT0002', 29:'NT0003', 30:'PP0002', 31:'PP0001',
    33:'PP0103', 34:'PP0102', 35:'PP0101', 36:'PP0904', 39:'PP0905', 40:'PP0701',
    41:'PP0702', 44:'SF0302', 45:'PP0801', 46:'PP0802', 47:'PP0302', 49:'NT0301',
    51:'PP1004', 55:'PP0203', 56:'PP0204', 57:'PP0205', 58:'PP1202', 59:'PP1401',
    60:'PP1402', 61:'PP1201', 62:'PP1203', 66:'NT0502', 67:'PP0505'
  };
  const orderById = new Map(Object.entries(links).map(([order,id])=>[id,Number(order)]));
  const linked = new Map();
   
  for (const point of markersData) {
    const order = point.catalog?.order ?? orderById.get(point.id);
    const item = point.catalog?.kind==='story' ? story : book;
    if (order != null) {
      const title = point.id===safeId ? '没有落款的信件' : point.title || point.rewards[0].name;
      linked.set(point.id,{point,order,title,item});
    }
    if (point.itemId!=='gather_paper' && point.itemId!=='gather_notice') continue;
    const target = order == null ? scraps : item;
    point.name = point.name.replace(original.get(point.itemId).name,target.name);
    point.itemId = target.id;
  }
  function titleOf(m) {
    if (m.id===safeId) return `${LMark(m)} · ${LReward(linked.get(m.id).title)}`;
    if (linked.has(m.id) || m.itemId===scraps.id) return LMark(m);
  }
   
  function inheritVisibility(items) {
    if (!items || typeof items!=='object' || !('gather_paper' in items || 'gather_notice' in items)) return;
    const visible = items.gather_paper===true || items.gather_notice===true;
    items[book.id] ??= visible;
    items[scraps.id] ??= visible;
  }

   
  function syncSafeLayer() {
    const rec = markerRecords.get(safeId);
    if (!rec) return;
    const id = activeItem(rec.data,rec.item).id;
    const group = markerGroups[id];
    if (!group || rec.group===group) return;
    rec.group.removeLayer(rec.marker);
    rec.shown = false;
    rec.group = group;
    rec.marker.options.itemId = id;
  }
  function activeItem(point,item) {
    return point.id===safeId && !item.visible && book.visible ? book : item;
  }
  function matchesItem(point,item) {
    return point.itemId===item.id || (point.id===safeId && item.id===book.id);
  }
  function countReward(stats) {
    const safe = markerRecords.get(safeId)?.data;
    if (!safe) return;
    const row = stats.get(book.id) || {total:0,collected:0};
    row.total++;
    if (safe.collected) row.collected++;
    stats.set(book.id,row);
  }

  function clue(m,key) {
    const label = 'catalog.'+m.id+'.'+key;
    return L10n.has(label) ? T(label) : m.catalog[key];
  }
  function addSearchFields(m,fields) {
    const row = linked.get(m.id);
    if (!row) return;
    fields.push(row.title,LReward(row.title),row.item.name,LItem(row.item));
    if (m.catalog) {
      for (const key of ['gate','speakers','place','opening','hint','textStart']) {
        if (m.catalog[key]) fields.push(m.catalog[key],clue(m,key));
      }
    }
  }
  function describe(m, panel) {
    const row = linked.get(m.id);
    if (!row) return;
    const info = m.catalog;
    const lines = [];
    if (info) {
      const label = key => T('catalog.'+key,{value:clue(m,key)});
      if (info.textStart) lines.push(label('textStart'));
      if (info.kind==='task') lines.push(T('catalog.task'));
      if (info.gate) lines.push(clue(m,'gate'));
      if (info.hint) lines.push(clue(m,'hint'));
      if (info.speakers) lines.push(label('speakers'));
      if (info.opening) lines.push(label('opening'));
      if (m.range) lines.push(T(info.kind==='task' ? 'catalog.radius' : info.shared ? 'catalog.shared' : 'catalog.area'));
    } else if (m.id===safeId) {
      lines.push(T('catalog.safe'));
    } else if (m.id==='PP1001') {
      lines.push(T('catalog.bank'));
    } else if (['PP1102','PP1103','PP1104'].includes(m.id)) {
      lines.push(T('catalog.police'));
    }
    let heading = `${LItem(row.item)} · ${String(row.order).padStart(2,'0')}`;
    panel.querySelector('.detail-desc').insertAdjacentHTML('afterend',
      `<section class="location-hint quest-info book-info"><b>${esc(heading)}</b>
        ${m.id===safeId ? `<strong>${esc(LReward(row.title))}</strong>` : ''}
        ${lines.map(line=>`<p>${esc(line)}</p>`).join('')}
        ${m.range ? `<div class="quest-areas"><button type="button" id="seeRange">${esc(T('ui.rumorFocus'))}</button></div>` : ''}</section>`);
  }
  return {
    describe,titleOf,addSearchFields,inheritVisibility,syncSafeLayer,countReward,activeItem,matchesItem
  };
})();
