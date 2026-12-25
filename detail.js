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
function flashCopyResult(btn, ok) {
  const original = btn.textContent;
  btn.textContent = ok ? T('ui.copied') : T('ui.copyFailed');
  btn.style.color = ok ? '#4caf50' : '#ef5350';
  setTimeout(() => {
    btn.textContent = original;
    btn.style.color = '';
  }, 1500);
}

function renderQuestInfo(data, item, quest, text, esc) {
  const {achievement,needed,achievementRegion,entry,first,role,gate,hint,location,steps=[],notes=[],ranges=[]} = quest;
  const target = entry ? text('errand.entrance',{place:T(entry)})
    : location ? text(location)
    : data.itemId==='anecdote_guide' ? text('quest.surface')
    : data.itemId==='anecdote_arrival' ? text('quest.arrivalHint')
    : data.itemId==='anecdote_talk' ? text(data.image && data.image!==PLACEHOLDER_IMAGE ? 'errand.hint.errand_talk' : 'quest.reference')
    : text('errand.hint.'+data.itemId);
  const areaLabel = ranges.length>1 ? 'quest.sequence' : data.itemId==='errand_follow' ? 'quest.previousArea' : 'quest.area';
  return `<section class="location-hint quest-info">
      <b>${esc(LItem(item))}${role ? ' · '+text(role) : ''}</b>
      <p>${target}</p>
      ${first ? `<p class="quest-objective">${text('errand.objective')} · ${text(first)}</p>` : ''}
      ${ranges.length ? `<div class="quest-areas">${ranges.map((_,i)=>
        `<button type="button" data-quest-area="${i}">${text(areaLabel,{n:i+1})}</button>`).join('')}</div>` : ''}
      <div class="quest-gate">
        <b>${text('quest.main')}</b>
        <p class="quest-objective">${text(gate)}</p>
        ${hint ? `<p>${text(hint)}</p>` : ''}
        ${steps.length ? `<b>${text('quest.steps')}</b><ol>${steps.map(k=>`<li>${text(k)}</li>`).join('')}</ol>` : ''}
        ${notes.map(k=>`<p class="quest-note">${text(k)}</p>`).join('')}
      </div>
      ${achievement ? `<div class="quest-gate"><b>${text('errand.achievement')} · ${text(achievement)}</b>
        ${achievementRegion ? `<p>${text('errand.regionNote',{region:LRegion(achievementRegion)})}</p>` : ''}
        ${needed ? `<p>${text('quest.achievement',{n:needed})}</p>` : ''}</div>` : ''}
    </section>`;
}

 
const fineChestSafes = new Set([
  'SF0001', 'SF0002', 'SF0101', 'SF0103', 'SF0203', 'SF0205', 'SF0207', 'SF0208',
  'SF0301', 'SF0401', 'SF0403', 'SF0502', 'SF0503', 'SF0601', 'SF0602', 'SF0603',
  'SF0605', 'SF0606', 'SF0702', 'SF0703', 'SF0706', 'SF0801', 'SF0802', 'SF0901',
  'SF0902', 'SF0903', 'SF0904', 'SF0905', 'SF1001', 'SF1101', 'SF1102', 'SF1105',
  'SF1106', 'SF1205'
]);

function openDetailPanel(data, item) {
  hideHoverCard();
  if (!data.range) clearRange();
  const isCollected = data.collected;
  const quest = data.errand || data.anecdote;
  const esc = SilverMap.escapeHTML;
  const text = (key, vars) => esc(T(key, vars));
  let dossierLine = `ARCHIVE · ${esc(data.id)}`;
  if (data.itemId === 'chest_safe' && fineChestSafes.has(data.id)) {
    dossierLine = `${esc(data.id)} <span class="detail-progress">${text('ui.fineChestProgress')}</span>`;
  }
  const rawNote = (data.note || '').trim();
  const isGuide = data.note === originalNotes.get(data.id);
  const sharedHint = !!rawNote && data.rewardNote === rawNote;
  const noteText = !isGuide ? rawNote : sharedHint ? L10n.rewardNote(rawNote) : L10n.markerNote(rawNote);
  const noteFace = data.noteFace && isGuide ? data.noteFace : '';
  const showOriginal = LANGCUR() !== 'zh' && noteText && noteText === rawNote;
  const district = LRegion(regionOf(data));
  const coords = data.indoor ? [data.indoor.x, data.indoor.y] : [data.pos[1], data.pos[0]];
  const floorName = data.indoor ? T('ui.floorB' + data.indoor.f.slice(-1)) : '';
  const indoorHint = data.indoor?.bounds ? T('ui.indoorBounds') : data.indoor?.approximate ? T('ui.indoorNearby') : '';
  let coordLabel = indoorHint || data.gateReference ? 'ui.indoorRefCoords' : 'dossier.coordinates';

  const showCoords = !data.range && coords.every(Number.isFinite);
  const statusLabel = () => data.collected ? uiExtra('archived') : T('dossier.inProgress');
  const waxSeal = `<div class="detail-wax-seal" aria-hidden="true"><div class="wax-seal-body"><div class="wax-seal-zh">${esc(uiExtra('archived'))}</div>${LANGCUR() === 'en' ? '' : '<div class="wax-seal-en">ARCHIVED</div>'}</div></div>`;

   
  const pwd = extractPasswords(rawNote);
  const pwdChips = pwd.map(code => `<button type="button" class="pwd-chip brass-lock-box" data-pwd="${esc(code)}" title="${esc(uiExtra('copyPwd'))}">
    <span class="brass-lock-label"><span>${text('ui.password')}</span><small>${esc(uiExtra('copyPwd'))}</small></span>
    <span class="brass-wheels">${[...code].map(d=>`<span class="brass-digit">${esc(d)}</span>`).join('')}</span></button>`).join('');
  const showPwdRow = pwd.length > 0 || showOriginal;
  const pwdHtml = showPwdRow
    ? `<div class="detail-note-pwd">
         ${pwdChips}
         ${showOriginal ? `<span class="pwd-src">${T('ui.noteOriginal')}</span>` : ''}
       </div>`
    : '';

   
  const noteHtml = !noteText ? '' : `
    <div class="typewriter-note" id="noteBlock">
      <div class="tn-head">
        <span>${LANGCUR() === 'en' ? '' : 'DETECTIVE FIELD MEMO · '}${text('dossier.memo')}</span>
        ${'<span>TYPEWRITER LOG</span>'}
      </div>
      <div class="detail-note-text tn-body${noteText ? '' : ' is-empty'}" id="noteText">${noteText ? esc(noteText) : T('ui.noteEmpty')}${noteFace ? ' <span style="white-space:nowrap" aria-hidden="true">'+esc(noteFace)+'</span>' : ''}</div>
      ${pwdHtml}
      ${''}
    </div>`;

   
  const imageHtml = (data.image && data.image !== PLACEHOLDER_IMAGE)
    ? `<div class="evidence-photo-wrap">
         <button class="detail-photo evidence-photo-card" type="button" aria-label="${esc(T('ui.enlarge'))}">
           <div class="evidence-photo-inner"><img src="${esc(data.image)}" alt="${esc(T('ui.detailImageTitle',{name:LItem(item)}))}"><div class="evidence-photo-enlarge" aria-hidden="true">⤢</div></div>
           <div class="evidence-photo-caption"><bdi>EVIDENCE PLATE · ${esc(data.id)}</bdi><bdi>${esc(district)}</bdi></div>
         </button>
       </div>`
    : '';

   
  

   
  

   
  const rewardsHtml = (data.rewards && data.rewards.length > 0)
    ? `<div class="detail-rewards">
         <div class="detail-rewards-title">${text('dossier.rewards')}</div>
         ${quest?.rewardPending ? `<div class="detail-rewards-note">${text('quest.rewardHint')}</div>` : ''}
         ${data.rewardNote && !sharedHint ? `<div class="detail-rewards-note">${esc(L10n.rewardNote(data.rewardNote))}</div>` : ''}
         ${data.rewards.map(r => `
           <div class="reward-item">
             <span class="reward-dot"></span>
             <span class="reward-name">${esc(LReward(r.name))}</span>
             <span class="reward-count">×${esc(r.count)}</span>
           </div>
         `).join('')}
       </div>`
    : '';

   
  

  const quickNavHtml = !data.indoor && !data.range ? `
    <div class="detail-nav-bar">
      <button type="button" class="detail-nav-btn" id="btnCenterMarker">
        <svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>
        <span>${esc(uiExtra('centerMarker'))}</span>
      </button>
      <button type="button" class="detail-nav-btn primary" id="btnNextUncollected">
        <svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        <span>${esc(uiExtra('nextUncollected'))}</span>
      </button>
    </div>` : '';

  const siblings = rumorSiblings(data);
  const challengeHtml = data.objective ? `
    <section class="location-hint errand-info">
      <b>${esc(LItem(item))}${data.indoor ? ' · '+text('ui.floorB1') : ''}</b>
      ${data.itemId==='explore_nightmare' ? `<p>${text('challenge.enter')}</p>` : ''}
      <p>${text(data.objective)}</p>
    </section>` : '';
  const questHtml = quest ? renderQuestInfo(data, item, quest, text, esc) : '';
  const rumorHtml = data.itemId==='explore_rumor' ? `
    <div class="rumor-text">${text('rumor.'+data.id)}</div>
    ${data.range ? `<div class="location-hint range-note"><b>${text('ui.rumorRange')}</b>${text('ui.rumorHint')}
      <button type="button" id="seeRange">${text('ui.rumorFocus')}</button></div>` : ''}` : '';
  const relatedPoints = data.indoor ? IndoorMap.overlappingPins(data) : quest ?
    markersData.filter(m => (m.errand || m.anecdote) && !m.indoor &&
      (m===data || !hideCollected || !m.collected) && Math.hypot(m.pos[0]-data.pos[0],m.pos[1]-data.pos[1]) < 44) : siblings;
  const relatedHtml = relatedPoints.length>1 ? `<div class="rumor-related"><b>${text(data.indoor ? 'ui.indoorOverlaps' : quest ? 'quest.nearby' : 'ui.rumorOthers')}</b>
      ${relatedPoints.map(m=>`<button type="button" data-related="${m.id}" ${m===data?'aria-current="true"':''}><small>${m.collected?'✓ ':''}${m.id}</small>${esc(LMark(m))}</button>`).join('')}</div>`:'';
  const locationHint = data.provisional || data.photoSoon ? `
    <div class="location-hint"><b>${text(data.provisional?'ui.checkPoint':'ui.photoSoon')}</b>
      ${data.gateReference ? text('ui.gateReference') : data.provisional && !indoorHint ? text('ui.checkHelp') : ''}
      ${indoorHint ? `<strong>${esc(indoorHint)}</strong>` : ''}
      ${data.floorEstimate?`<strong>${text('ui.floorEstimate')}</strong>`:''}</div>` : '';
  detailContent.innerHTML = `
    <div class="detail-head${isCollected ? ' has-seal' : ''}">
      <div class="detail-dossier-id">${dossierLine}</div>
      <h2 class="detail-title">${esc(data.title || data.itemId==='catalog_book' || data.itemId==='catalog_scraps' ? LMark(data) : LItem(item))}</h2>
      ${isCollected ? waxSeal : ''}
      <div class="detail-rule" aria-hidden="true"></div>
    </div>
    <div class="detail-desc">${text('dossier.district')} <strong>${esc(district)}${floorName ? ' · '+esc(floorName) : ''}</strong>${showCoords ? ` · ${text(coordLabel)} <code>${coords.join(', ')}</code>` : ''}</div>

    ${locationHint}
    ${challengeHtml}
    ${questHtml}
    ${rumorHtml}
    ${relatedHtml}
    
    
    ${imageHtml}
    ${noteHtml}
    ${rewardsHtml}

    

    <div class="detail-meta">
      <span class="detail-meta-tag"><svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>${esc(LRegion(regionOf(data)))}</span>
      <span class="detail-meta-tag"><svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.4"/></svg>${(() => { const c = categories.find(c => c.id === data.categoryId); return c ? esc(LCat(c)) : '';  })()}</span>
      <span class="detail-meta-tag"><svg class="ui-ic ui-ic-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg><span id="dossierStatus">${esc(statusLabel())}</span></span>
    </div>
    ${quickNavHtml}
    <div class="detail-footer${isCollected ? ' is-collected' : ''}">
      <button type="button" class="detail-feedback" id="btnFeedback" title="${T('ui.feedbackTitle')}">${T('ui.feedback')}</button>
      <div class="detail-collect-toggle">
        <span>${T(quest?'errand.done':'ui.collected')}</span>
        <label class="switch">
          <input type="checkbox" id="btnCollect" ${isCollected ? 'checked' : ''}>
          <span class="slider"></span>
        </label>
      </div>
    </div>
  `;

  bookCatalog.describe(data, detailContent);

  for (const button of detailContent.querySelectorAll('[data-quest-area]')) {
    button.addEventListener('click',()=>{
      closeDetailPanel();
      focusQuestArea(data, quest.ranges[button.dataset.questArea]);
    });
  }
  byId('seeRange')?.addEventListener('click',()=>{
    closeDetailPanel();
    focusRange(data);
  });
  for (const button of detailContent.querySelectorAll('[data-related]')) {
    button.addEventListener('click',()=>{
      const other=markerRecords.get(button.dataset.related);
      if (other && quest && other.data !== data) visitMarker(other.data);
      else if (other) openDetailPanel(other.data,other.item);
    });
  }

   
  const btnCenterMarker = document.getElementById('btnCenterMarker');
  if (btnCenterMarker) {
    btnCenterMarker.addEventListener('click', () => {
      map.flyTo(data.pos, Math.max(map.getZoom(), 0), { duration: 0.55 });
    });
  }
   
  const btnNextUncollected = document.getElementById('btnNextUncollected');
  if (btnNextUncollected) {
    btnNextUncollected.addEventListener('click', () => {
      const filter = findItemOfMarker(data) || item;
      const sameType = m=>bookCatalog.matchesItem(m,filter);
      const candidates = markersData.filter(m =>
        availableOnMap(m) && (!m.range || m.catalog) && !m.indoor && !m.collected && m.id !== data.id && sameType(m)
      );
      if (!candidates.length) {
        showToast(uiExtra('allSubCollected'));
        return;
      }
      const [cy, cx] = data.pos;
      let best = candidates[0], bestDist = Infinity;
      candidates.forEach(m => {
        const dy = m.pos[0] - cy, dx = m.pos[1] - cx;
        const d = dy * dy + dx * dx;
        if (d < bestDist) { bestDist = d; best = m; }
      });
       
      if (filter && !filter.visible) {
        filter.visible = true;
        saveItemVisibility();
        renderCategories();
        renderMarkers();
      }
      if (!best.range) map.flyTo(best.pos, Math.max(map.getZoom(), 0), { duration: 0.6 });
      openDetailPanel(best, findItemOfMarker(best) || item);
    });
  }

   
  detailContent.querySelectorAll('.pwd-chip[data-pwd]').forEach(chip => {
    chip.addEventListener('click', () => {
      const code = chip.dataset.pwd;
      if (!code) return;
      copyToClipboard(code).then(
        () => {
          chip.classList.add('copied');
          showToast(`${T('ui.copied')} · ${code}`);
          setTimeout(() => chip.classList.remove('copied'), 1500);
        },
        () => showToast(T('ui.copyFailed'))
      );
    });
  });

  const photo = detailContent.querySelector('.detail-photo');
  if (photo) {
    photo.addEventListener('click', () => openLightbox(data.image));
    photo.querySelector('img').addEventListener('error', () => { photo.parentElement.hidden = true; });
  }
  if (selectedId !== data.id) detailPanel.scrollTop = 0;

   
   
  const btnFeedback = document.getElementById('btnFeedback');
  if (btnFeedback) {
    btnFeedback.addEventListener('click', () => {
       
       
      let feedbackPosition = data.range ? T('ui.rumorRange') : coords.join(', ');
      if (data.indoor) {
        const label = indoorHint || data.gateReference ? T(coordLabel) + ' ' : '';
        feedbackPosition = floorName + ' · ' + label + coords.join(', ');
      }
      const info = [
        T('ui.fbHeader', { game: T('game.name') }),
        T('ui.fbLineId',     { v: data.id }),
        T('ui.fbLineName',   { v: LMark(data) }),
        T('ui.fbLineCat',    { v: LItem(item) }),
        T('ui.fbLineRegion', { v: LRegion(regionOf(data)) }),
        T('ui.fbLineCoord',  { v: feedbackPosition }),
        '',
        T('ui.fbProblemType')
      ].join('\n');
      copyToClipboard(info).then(
        () => flashCopyResult(btnFeedback, true),
        () => {
           
          flashCopyResult(btnFeedback, false);
          window.prompt(T('ui.fbCopyFailed'), info);
        }
      );
    });
  }

   
  const btnCollect = document.getElementById('btnCollect');
  if (btnCollect) {
    btnCollect.addEventListener('change', (e) => {
      data.collected = e.target.checked;
      const head = detailContent.querySelector('.detail-head');
      head.classList.toggle('has-seal', data.collected);
      detailContent.querySelector('.detail-footer').classList.toggle('is-collected', data.collected);
      head.querySelector('.detail-wax-seal')?.remove();
      if (data.collected) head.insertAdjacentHTML('beforeend', waxSeal);
      detailContent.querySelector('#dossierStatus').textContent = statusLabel();
      const related=detailContent.querySelector('[aria-current="true"] small');
      if (related) related.textContent=(data.collected?'✓ ':'')+data.id;
      renderMarkers();
      renderCategories();
      saveProgress();
    });
  }

  detailOverlay.classList.add('active');
  detailPanel.classList.add('active');

  if (data.range) focusRange(data,selectedId!==data.id);
  selectedId = data.id;
  applySelection();
}

 
let selectedId = null;

function applySelection() {
  const selected=markerRecords.get(selectedId)?.data;
  const selectedMarker=selected?.range ? rangeLead(selected)?.id : selectedId;
  markerRecords.forEach((rec, id) => {
    const el = rec.marker && rec.marker.getElement ? rec.marker.getElement() : null;
    if (!el) return;
    const on = (id === selectedMarker);
    el.classList.toggle('is-selected', on);
    rec.marker.setZIndexOffset(on ? 1000 : 0);
  });
  document.dispatchEvent(new Event('sp:selectionchange'));
}

function closeDetailPanel() {
  detailOverlay.classList.remove('active');
  detailPanel.classList.remove('active');
  selectedId = null;
  applySelection();
}


 
 
 
function openLightbox(src) {
  lightboxImg.src = src;
  lightbox.classList.add('active');
}
function closeLightbox() {
  lightbox.classList.remove('active');
  lightboxImg.src = '';
}
function bindDetailControls() {
  detailOverlay.addEventListener('click', closeDetailPanel);
  detailClose.addEventListener('click', closeDetailPanel);
  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', closeLightbox);
}
