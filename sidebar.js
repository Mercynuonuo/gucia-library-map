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
const fireflyIcon = document.getElementById('fireflyTemplate').innerHTML;

 
const questMenu = {id:'quest', name:'任务', icon:'./assets/characters/rain/reading.png', expanded:true};
function sidebarCategories() {
  const groups = categories.filter(c=>c.id==='errand' || c.id==='anecdote');
  if (!groups.length) return categories;
  const parent = {...questMenu, groups, items:groups.flatMap(g=>g.items)};
  return categories.filter(c=>!groups.includes(c) || c===groups[0]).map(c=>c===groups[0] ? parent : c);
}

function syncSidebarVisibility() {
  for (const cat of sidebarCategories()) {
    const root=categoryList.querySelector('.category[data-id="'+CSS.escape(cat.id)+'"]');
    if (!root) continue;
    syncCategoryVisibility(cat,root);
    for (const group of cat.groups || []) {
      const child=root.querySelector('.quest-group[data-id="'+group.id+'"]');
      if (child) syncCategoryVisibility(group,child);
    }
  }
}

function syncCategoryVisibility(cat, div) {
  const count = cat.items.filter(item=>item.visible).length;
  const partial = count > 0 && count < cat.items.length;
  div.classList.toggle('disabled', count === 0);
  const eye = div.querySelector('.category-eye');
  eye.classList.toggle('partial', partial);
  eye.title = T(count === 0 ? 'ui.catHideAll' : partial ? 'ui.catPartial' : 'ui.catHide');
  eye.setAttribute('aria-label',LCat(cat)+' · '+eye.title);
  eye.setAttribute('aria-pressed',partial ? 'mixed' : String(count>0));
  if (cat.groups) return;
  div.querySelectorAll('.item-card').forEach(card=>{
    const visible = cat.items.find(item=>item.id === card.dataset.item).visible;
    card.classList.toggle('hidden', !visible);
    card.setAttribute('aria-pressed', String(visible));
  });
}

function animateCategoryCards(container) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  container.querySelectorAll('.item-card').forEach((card, index)=>{
    card.classList.remove('card-stagger-in');
    card.style.setProperty('--stagger-i', Math.min(index,14));
    card.classList.add('card-stagger-in');
    card.addEventListener('animationend', ()=>card.classList.remove('card-stagger-in'), {once:true});
  });
}

function renderCategories() {
  const esc = SilverMap.escapeHTML;
  const container = categoryList;
  if (!container) return;
  const lists = new Map(Array.from(container.querySelectorAll('.rumor-index'), el=>[
    el.dataset.list, {open:el.open, regions:new Set(Array.from(el.querySelectorAll('details[open]'),r=>r.dataset.region))}
  ]));
  container.innerHTML = '';

   
  const elapsed = document.timeline?.currentTime ?? performance.now();
  function progressFill(pct, offsetMs) {
    if (!pct) return '<span style="width:0%"></span>';
    return `<span class="progress-shimmer" style="width:${pct.toFixed(1)}%;--shimmer-delay:${-elapsed - offsetMs}ms"></span>`;
  }

  const stats = new Map();
  for (const m of markersData) {
    const row = stats.get(m.itemId) || {total:0, collected:0};
    row.total++; if (m.collected) row.collected++; stats.set(m.itemId, row);
  }
  function categoryNode(cat, catIndex, nested=false) {
     
    const visibleCount = cat.items.filter(i => i.visible).length;
    const allHidden = cat.items.length === 0 || visibleCount === 0;
    const partial = visibleCount > 0 && visibleCount < cat.items.length;

    const div = document.createElement('div');
    div.className = 'category' + (cat.expanded ? ' expanded' : '') + (allHidden ? ' disabled' : '');
    div.dataset.id = cat.id;
    if (nested) div.classList.add('quest-group');

     
    const header = document.createElement('div');
    header.className = 'category-header';
    const catTotal = cat.items.reduce((n,i)=>n+(stats.get(i.id)?.total||0),0);
    const catCollected = cat.items.reduce((n,i)=>n+(stats.get(i.id)?.collected||0),0);
    const catComplete = catTotal > 0 && catCollected === catTotal;
    const catPct = catTotal ? catCollected * 100 / catTotal : 0;
    header.innerHTML = `
      <svg class="cat-ornament-svg" viewBox="0 0 170 64" fill="none" aria-hidden="true">
    <path d="M16 10 H156 M56 10 L62 4 L68 10" stroke="currentColor" stroke-width="0.7" opacity="0.55"/>
    <path d="M120 4 V16 M132 7 V13 M144 7 V13" stroke="currentColor" stroke-width="0.6" opacity="0.45"/>
    <circle cx="156" cy="10" r="2" stroke="currentColor" stroke-width="0.7" opacity="0.6"/>
  </svg>
      <div class="category-avatar">
        <img class="category-icon-img" src="${esc(cat.icon)}" alt="">
      </div>
      <div class="category-meta">
        <button type="button" class="category-name" aria-expanded="${!!cat.expanded}">${esc(LCat(cat))}</button>
        <span class="category-progress${catComplete ? ' complete' : ''}">${catCollected} / ${catTotal}</span>
        <div class="cat-mini-bar" aria-hidden="true">${progressFill(catPct, catIndex * 900)}</div>
      </div>
      <span class="category-toggle" aria-hidden="true">
        <svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
      </span>
      <button type="button" class="category-eye${partial ? ' partial' : ''}" title="${allHidden ? T('ui.catHideAll') : (partial ? T('ui.catPartial') : T('ui.catHide'))}">
        ${fireflyIcon}
      </button>
    `;
    header.addEventListener('click', (e) => {
      if (e.target.closest('.category-eye')) return;
      cat.expanded = !cat.expanded;
      if (cat.groups) questMenu.expanded = cat.expanded;
      saveItemVisibility();
      renderCategories();
      const current=container.querySelector('.category[data-id="'+CSS.escape(cat.id)+'"]');
      if (cat.expanded) animateCategoryCards(current);
      if (e.detail===0) current.querySelector('.category-name').focus({preventScroll:true});
    });
    const eyeBtn = header.querySelector('.category-eye');
    eyeBtn.setAttribute('aria-label',LCat(cat)+' · '+eyeBtn.title);
    eyeBtn.setAttribute('aria-pressed',partial ? 'mixed' : String(!allHidden));
    eyeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const anyVisible = cat.items.some(item => item.visible);
      cat.items.forEach(item => { item.visible = !anyVisible; });
      saveItemVisibility();
      syncSidebarVisibility();
      syncQuickActions();
      renderFilterMarkers();
    });
    div.appendChild(header);

     
    if (cat.groups && cat.expanded) {
      const children=document.createElement('div');
      children.className='quest-groups';
      cat.groups.forEach((group,i)=>children.append(categoryNode(group,catIndex+i+1,true)));
      div.append(children);
    } else if (cat.expanded && cat.items.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'category-grid';
      cat.items.forEach((item, itemIndex) => {
        const {total, collected} = stats.get(item.id) || {total:0, collected:0};
        const card = document.createElement('button');
        card.dataset.item = item.id;
        card.type = 'button'; card.setAttribute('aria-pressed', String(item.visible));
                card.className = 'item-card'
          + (total > 0 && collected >= total ? ' completed' : '')
          + (item.visible ? '' : ' hidden');

         
        const isImage = item.icon.startsWith('./') || item.icon.startsWith('http');
        const iconHtml = isImage
          ? `<img src="${esc(item.icon)}" style="object-fit:contain;${item.iconInset && item.iconInset !== 1 ? `transform:scale(${item.iconInset});` : ''}" alt="">`
             : item.icon;

        const isDone = total > 0 && collected === total;
        const pct = total ? collected * 100 / total : 0;
        const doneBadge = isDone
          ? `<span class="item-card-done" aria-hidden="true"><svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg></span>`
          : '';

        card.innerHTML = `
          <span class="card-corner-ornament" aria-hidden="true"></span>
          <span class="item-card-beacon" aria-hidden="true"></span>
          ${doneBadge}
          <div class="item-card-icon">${iconHtml}</div>
          <div class="item-card-info">
            <div class="item-card-name">${esc(LItem(item))}</div>
            <div class="item-card-progress">${collected}/${total}</div>
          </div>
          <div class="item-card-bar" aria-hidden="true">${progressFill(pct, catIndex * 1000 + itemIndex * 1530)}</div>
        `;
        card.addEventListener('click', () => {
          item.visible = !item.visible;
          saveItemVisibility();
          syncSidebarVisibility();
          syncQuickActions();
          renderFilterMarkers();
        });
        grid.appendChild(card);
      });
      div.appendChild(grid);
      const entries = markersData.filter(m=>m.categoryId===cat.id && (m.errand || m.anecdote || m.itemId==='explore_rumor'));
      if (entries.length) {
        const saved=lists.get(cat.id);
        const index = document.createElement('details');
        index.className='rumor-index';
        index.dataset.list=cat.id;
        index.open=!!saved?.open;
        const label = cat.id==='explore' ? 'ui.rumorList' : cat.id+'.list';
        index.innerHTML=`<summary>${esc(T(label))} · ${entries.filter(m=>m.collected).length}/${entries.length}</summary>`;
        for (const region of new Set(entries.map(regionOf))) {
          const rows=entries.filter(m=>regionOf(m)===region);
          const section=document.createElement('details');
          section.dataset.region=region;
          section.open=!!saved?.regions.has(region);
          const achievement=rows[0].errand?.achievement;
          section.innerHTML=`<summary>${esc(LRegion(region))} · ${rows.filter(m=>m.collected).length}/${rows.length}${achievement?`<span>${esc(T(achievement))}</span>`:''}</summary>`+
            rows.filter(m=>!hideCollected||!m.collected).map(m=>
              `<button type="button" data-rm="${m.id}"><small>${m.collected?'✓ ':''}${m.id}</small>${esc(LMark(m))}</button>`).join('');
          index.append(section);
        }
        index.addEventListener('click',e=>{
          const btn=e.target.closest('[data-rm]');
          if (btn) visitMarker(markerRecords.get(btn.dataset.rm).data);
        });
        div.append(index);
      }
    }

    return div;
  }
  sidebarCategories().forEach((cat,i)=>container.append(categoryNode(cat,i)));
  updateGlobalProgress();
}

 
 
 
function findItemOfMarker(data) {
  const rec = markerRecords.get(data.id);
  return rec ? rec.item : null;
}

function visitMarker(data) {
  if (!availableOnMap(data)) return;
  closeDetailPanel();
  const item=findItemOfMarker(data);
  if (!item) return;
  if (!item.visible) {
    item.visible=true;
    saveItemVisibility();
    renderCategories();
    renderMarkers();
    syncQuickActions();
  }
  if (isCompactLayout() && !sidebar.classList.contains('collapsed')) toggleSidebar();
  if (data.indoor && window.IndoorMap) {
    IndoorMap.open(data.indoor.s,data.indoor.f);
    setTimeout(()=>{
      if (IndoorMap.current()?.floorId===data.indoor.f && markerRecords.has(data.id)) openDetailPanel(data,item);
    },420);
    return;
  }
  if (indoorOpen) IndoorMap.close();
  if (!data.range) map.flyTo(data.pos, 0, {duration:0.8});
  openDetailPanel(data,item);
}

function bindSearch() {
  const esc = SilverMap.escapeHTML;
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
      searchResults.classList.remove('active');
      searchResults.innerHTML = '';
      return;
    }
    const entries = [];
    if (window.IndoorMap && !provisionalView) {
      for (const sc of Object.values(IndoorMap.scenes)) {
        for (const e of sc.entries || []) {
          if (!e.id) continue;
          const label = IndoorMap.entryLabel(sc);
          if (e.id.toLowerCase().includes(q) || label.toLowerCase().includes(q)) entries.push({id:e.id,sceneId:sc.id,label});
        }
      }
    }
    const searchable = markersData;
    const exact = searchable.find(m => m.id.toLowerCase() === q) ||
      searchable.find(m => (m.errand || m.anecdote) && (LMark(m).toLowerCase()===q || m.title.toLowerCase()===q));
    const matches = searchable.filter(m => {
      if (m===exact) return false;
      const fields=[m.id,m.name,LMark(m),regionOf(m),LRegion(regionOf(m))];
      if (m.objective) fields.push(T('item.'+m.itemId), m.title, T(m.objective));
      if (m.itemId==='explore_rumor') fields.push(T('item.explore_rumor'),T('rumor.'+m.id), ...m.rewards.map(r=>LReward(r.name)));
      const quest=m.errand || m.anecdote;
      if (quest) {
        const {achievement,first,entry,previous,otherRegion,role,gate,hint,steps=[],notes=[]}=quest;
        fields.push(m.title,T('cat.quest'),T('cat.'+m.categoryId),T('item.'+m.itemId),
          ...[achievement,first,entry,previous,role,gate,hint,...steps,...notes].filter(Boolean).map(k=>T(k)));
        if (otherRegion) fields.push(LRegion(otherRegion));
      }
      return fields.some(v=>String(v).toLowerCase().includes(q));
    }).slice(0,exact?49:50);
    if (exact) matches.unshift(exact);
    const entryRows = entries.map(e =>
      '<div class="search-result-item" data-id="'+esc(e.id)+'" data-entry="'+esc(e.sceneId)+'">' +
      '<img src="./assets/icons/sewer_entrance.svg" alt=""><span>'+esc(e.label)+'</span>' +
      '<span class="search-result-id">'+esc(e.id)+'</span></div>').join('');
    searchResults.innerHTML = entries.length || matches.length
      ? entryRows + matches.slice(0,50-entries.length).map(m => {
          const item = findItemOfMarker(m);
          const icon = (item && item.icon && (item.icon.startsWith('./') || item.icon.startsWith('http')))
            ? `<img src="${esc(item.icon)}" alt="">`
            : '<span class="search-result-emoji">📍</span>';
          const tag = m.indoor ? '<em class="sr-indoor">' + T('ui.indoorBadge') + '</em>' : '';
          return `<div class="search-result-item${m.collected ? ' collected' : ''}" data-id="${esc(m.id)}">${icon}<span>${esc(m.objective || m.errand || m.anecdote ? LMark(m)+' · '+LRegion(regionOf(m)) : LMark(m))}${tag}</span><span class="search-result-id">${esc(m.id)}</span></div>`;
        }).join('')
      : '<div class="search-result-empty">' + T('ui.searchEmpty') + '</div>';
    searchResults.classList.add('active');

    searchResults.querySelectorAll('.search-result-item[data-id]').forEach(el => {
      el.addEventListener('click', () => {
        if (el.dataset.entry) {
          searchInput.value = '';
          searchResults.classList.remove('active');
          closeDetailPanel();
          if (isCompactLayout() && !sidebar.classList.contains('collapsed')) toggleSidebar();
          IndoorMap.open(el.dataset.entry, undefined, el.dataset.id);
          return;
        }
        const data = markersData.find(m => m.id === el.dataset.id);
        if (!data) return;
        searchInput.value = '';
        searchResults.classList.remove('active');
        visitMarker(data);
      });
    });
  });

   
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box')) searchResults.classList.remove('active');
  });
}
