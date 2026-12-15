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

function syncCategoryVisibility(cat, div) {
  const count = cat.items.filter(item=>item.visible).length;
  const partial = count > 0 && count < cat.items.length;
  div.classList.toggle('disabled', count === 0);
  const eye = div.querySelector('.category-eye');
  eye.classList.toggle('partial', partial);
  eye.title = T(count === 0 ? 'ui.catHideAll' : partial ? 'ui.catPartial' : 'ui.catHide');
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
  const previous = container.querySelector('.rumor-index');
  const openSections = new Set(Array.from(previous?.querySelectorAll('details[open]') || [],el=>el.dataset.region));
  const listOpen = previous?.open;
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
  categories.forEach((cat, catIndex) => {
     
    const visibleCount = cat.items.filter(i => i.visible).length;
    const allHidden = cat.items.length === 0 || visibleCount === 0;
    const partial = visibleCount > 0 && visibleCount < cat.items.length;

    const div = document.createElement('div');
    div.className = 'category' + (cat.expanded ? ' expanded' : '') + (allHidden ? ' disabled' : '');
    div.dataset.id = cat.id;

     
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
      saveItemVisibility();
      renderCategories();
      if (cat.expanded) animateCategoryCards(container.querySelector(`[data-id="${CSS.escape(cat.id)}"]`));
    });
    const eyeBtn = header.querySelector('.category-eye');
    eyeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const anyVisible = cat.items.some(item => item.visible);
      cat.items.forEach(item => { item.visible = !anyVisible; });
      saveItemVisibility();
      syncCategoryVisibility(cat, div);
      syncQuickActions();
      renderFilterMarkers();
    });
    div.appendChild(header);

     
    if (cat.expanded && cat.items.length > 0) {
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
          syncCategoryVisibility(cat, div);
          syncQuickActions();
          renderFilterMarkers();
        });
        grid.appendChild(card);
      });
      div.appendChild(grid);
      const rumors = markersData.filter(m=>m.itemId==='explore_rumor'&&m.categoryId===cat.id);
      if (rumors.length) {
        const index = document.createElement('details');
        index.className='rumor-index';
        index.open=!!listOpen;
        index.innerHTML=`<summary>${esc(T('ui.rumorList'))} · ${rumors.filter(m=>m.collected).length}/${rumors.length}</summary>`;
        for (const region of new Set(rumors.map(regionOf))) {
          const rows=rumors.filter(m=>regionOf(m)===region);
          const section=document.createElement('details');
          section.dataset.region=region;
          section.open=openSections.has(region);
          section.innerHTML=`<summary>${esc(LRegion(region))} · ${rows.filter(m=>m.collected).length}/${rows.length}</summary>`+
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

    container.appendChild(div);
  });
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
    const searchable = markersData;
    const exact = searchable.find(m => m.id.toLowerCase() === q);
    const matches = searchable.filter(m => {
      if (m===exact) return false;
      const fields=[m.id,m.name,LMark(m),regionOf(m),LRegion(regionOf(m))];
      if (m.itemId==='explore_rumor') fields.push(T('item.explore_rumor'),T('rumor.'+m.id), ...m.rewards.map(r=>LReward(r.name)));
      return fields.some(v=>String(v).toLowerCase().includes(q));
    }).slice(0,exact?49:50);
    if (exact) matches.unshift(exact);
    searchResults.innerHTML = matches.length
      ? matches.map(m => {
          const item = findItemOfMarker(m);
          const icon = (item && item.icon && (item.icon.startsWith('./') || item.icon.startsWith('http')))
            ? `<img src="${esc(item.icon)}" alt="">`
            : '<span class="search-result-emoji">📍</span>';
          const tag = m.indoor ? '<em class="sr-indoor">' + T('ui.indoorBadge') + '</em>' : '';
          return `<div class="search-result-item${m.collected ? ' collected' : ''}" data-id="${esc(m.id)}">${icon}<span>${esc(LMark(m))}${tag}</span><span class="search-result-id">${esc(m.id)}</span></div>`;
        }).join('')
      : '<div class="search-result-empty">' + T('ui.searchEmpty') + '</div>';
    searchResults.classList.add('active');

    searchResults.querySelectorAll('.search-result-item[data-id]').forEach(el => {
      el.addEventListener('click', () => {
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
