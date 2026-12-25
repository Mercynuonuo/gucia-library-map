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

   

  const INTRO_VERSION = 'v1';
  const INTRO_VIDEO = './assets/intro/gucia.mp4';
  const SEEN_KEY = 'sp_intro_seen_ver';
  const FREE_SEEN_KEY = 'sp_free_notice_seen';

   
  function demoSearch(q) {
    const box = document.querySelector('#searchInput');
    if (!box) return;
    box.value = q;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }

   
  const TOUR = [
    {sel:'#zoomBar', text:'Zoom'}, {sel:'#searchInput', text:'3', side:true},
    {sel:'.category-header', text:'2', side:true}, {sel:'#regionDdPanel .rd-tabs', text:'7'},
    {sel:'.detail-footer', text:'4'}, {sel:'.settings-header', text:'13'}
  ];

  const CHANNELS = [
    { id: 'qq', name: 'QQ/TIM 群', url: 'https://qm.qq.com/q/FzN2gFCqw', color: '#12b7f5' },
    { id: 'discord', name: 'Discord', url: 'https://discord.gg/mnrDpgySS3', color: '#5865f2' },
    { id: 'bilibili', name: 'bilibili', url: 'https://space.bilibili.com/544927780', color: '#fb7299' },
    { id: 'douyin', nameKey: 'ui.douyin', url: 'https://v.douyin.com/n4wzt1tmx9Q/', color: '#fe2c55' },
    { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/@Hyperlayer-08', color: '#ff0000' },
    { id: 'x', name: 'X · @Mercynuonuo', url: 'https://x.com/Mercynuonuo', color: '#777777' },
    { id: 'github', name: 'GitHub', url: 'https://github.com/Mercynuonuo/gucia-library-map', color: '#777777' },
  ];

  document.getElementById('supportBilibili').href = CHANNELS.find(ch => ch.id === 'bilibili').url;

   
   
   
   
  const LANG_CHANNELS = {
    'zh':    ['qq', 'bilibili', 'douyin'],
    'zh-TW': ['qq', 'discord', 'bilibili', 'douyin', 'tiktok', 'youtube', 'x'],
    'en':    ['discord', 'youtube', 'tiktok', 'x'],
    'ja':    ['discord', 'youtube', 'tiktok', 'x'],
    'ko':    ['discord', 'youtube', 'tiktok', 'x'],
  };
  const currentLang = () => (window.L10n ? L10n.lang : 'zh');
  const channelsFor = (lang) => {
    const ids = LANG_CHANNELS[lang] || LANG_CHANNELS['zh'];
    return [...ids, 'github'].map(id => CHANNELS.find(c => c.id === id))
              .filter(c => c && (c.url || c.pendingLabel));
  };

  const CHANGELOG = [
    {
      v: '1.0.3',
      date: '2026-12-25',
      items: [
        'ui.changeQuickMark', 'ui.changeCollectibleMap',
        'ui.changeQuestScenes', 'ui.changeFineChestHints',
        'ui.changeRegionTotals', 'ui.changeSurfacePins',
        'ui.changeTextSize', 'ui.changePlatformTracks',
      ],
    },
    {
      v: '1.0.2',
      date: '2026-12-18',
      items: ['ui.changeChallenges', 'ui.changeErrands', 'ui.changePhotos', 'ui.changeMusicSelection', 'ui.changeFree'],
    },
    {
      v: '1.0.1',
      date: '2026-12-15',
      items: ['save.changelog', 'ui.changeRumors', 'ui.changePreview', 'ui.changeIndoorIcons'],
    },
    {
      v: '1.0.0',
      date: '2026-12-14',
      items: ['ui.changeMobileLayout', 'ui.changeSidebarCompat', 'ui.changeMusicIntro'],
    },
    {
      v: '0.9.2.5',
      date: '2026-12-13',
      items: ['ui.changeSoundDefault', 'ui.changeProgressGlow', 'ui.changeCategoryGlow'],
    },
    {
      v: '0.9.2',
      date: '2026-12-13',
      items: ['ui.changeLockpick', 'ui.changeLocations', 'ui.changeGatherRoutes'],
    },
    {
      v: '0.9.1',
      date: '2026-12-13',
      items: ['ui.changeName', 'ui.changeRewards', 'ui.changeSafe', 'ui.changeSupport'],
    },
    {
      v: '0.9.0',
      date: '',
      items: [
        'ui.changeIndoor',
        'ui.changeLang',
        'ui.changeIntro',
        'ui.changeFloor',
      ],
    },
  ];

  const T = (k, v) => (window.L10n ? L10n.t(k, v) : k);
  const VERSION = window.APP_VERSION;

   

  const store = SilverMap.storage;
  const PLAYER_LANG_CONFIRMED = 'sp_player_language_confirmed';
  const savedLang = store.get('sp_lang');
  const hasValidLang = !!window.L10n?.LANGS.some(l => l.code === savedLang);
  const needLang = !hasValidLang || store.get(PLAYER_LANG_CONFIRMED) !== '1';
  const needTour = needLang || store.get(SEEN_KEY) !== INTRO_VERSION;

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

   

  function channelButton(c) {
    const b = el(c.url ? 'a' : 'button', 'chan-btn');
    if (c.url) {
      b.href = c.url;
      b.target = '_blank';
      b.rel = 'noopener noreferrer';
    } else {
      b.type = 'button';
      b.disabled = true;
    }
    b.dataset.ch = c.id;
    b.style.setProperty('--c', c.color || '#8a8272');
    b.title = c.url ? (c.nameKey ? T(c.nameKey) : c.name) : T(c.pendingLabel);
    b.setAttribute('aria-label', b.title);
    const icon = el('img', 'chan-ic');
    icon.alt = '';
    icon.src = './assets/channel-icons/' + c.id + '.svg';
    b.appendChild(icon);
    return b;
  }

  const RAIL_KEY = 'sp_channels_collapsed';

  function setRailCollapsed(rail, collapsed) {
    const toggle = rail.querySelector('.chan-toggle');
    const links = rail.querySelector('.chan-links');
    if (links.hidden !== collapsed) store.set(RAIL_KEY, collapsed ? '1' : '0');
    links.hidden = collapsed;
    rail.classList.toggle('is-collapsed', collapsed);
    if (collapsed) rail.classList.remove('pulse');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.title = T(collapsed ? 'ui.expandChannels' : 'ui.collapseChannels');
    toggle.setAttribute('aria-label', toggle.title);
  }

  function mountRail() {
    if (document.querySelector('.chan-rail')) return;
    const rail = el('div', 'chan-rail');
    const toggle = el('button', 'chan-toggle',
      '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>');
    const links = el('div', 'chan-links');
    links.id = 'officialChannelLinks';
    links.hidden = store.get(RAIL_KEY) === '1';
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', links.id);
    toggle.addEventListener('click', () => setRailCollapsed(rail, !links.hidden));
    rail.append(toggle, links);
    document.body.appendChild(rail);

    function renderRail() {
      const channels = channelsFor(currentLang());
      rail.hidden = !channels.length;
      document.getElementById('btnOfficialChannels').hidden = !channels.length;
      links.replaceChildren(...channels.map(channelButton));
      setRailCollapsed(rail, links.hidden);
    }
    renderRail();
    document.addEventListener('sp:langchange', renderRail);
  }

  function pulseRail() {
    const rail = document.querySelector('.chan-rail');
    if (!rail) return;
    setRailCollapsed(rail, false);
    rail.classList.remove('pulse');
    void rail.offsetWidth;
    rail.classList.add('pulse');
    setTimeout(() => rail.classList.remove('pulse'), 1800);
  }

   

   
  const tIn = (code, key) => {
    const dict = window.I18N && window.I18N[code];
    const v = dict && dict[key];
    return v || T(key);
  };

  function pickLanguage(onConfirm) {
    return new Promise(resolve => {
      const langs = (window.L10n && L10n.LANGS) || [{ code: 'zh', label: '简体中文' }];
      const layer = el('div', 'lang-layer show');
      layer.innerHTML =
        '<div class="lang-card">' +
          '<h2 class="lang-title"></h2>' +
          '<p class="lang-sub"></p>' +
          '<div class="lang-list">' +
            langs.map(l => '<button type="button" class="lang-item" lang="' + l.code + '" data-lang="' + l.code + '">' + l.label + '</button>').join('') +
          '</div>' +
          '<button type="button" class="lang-go" disabled></button>' +
        '</div>';
      const titleEl = layer.querySelector('.lang-title');
      const subEl = layer.querySelector('.lang-sub');
      const go = layer.querySelector('.lang-go');
      let picked = '';

       
      const preview = (code) => {
        titleEl.textContent = '🌐 ' + tIn(code, 'ui.obLangTitle');
        subEl.textContent = tIn(code, 'ui.obLangSub');
        go.textContent = tIn(code, 'ui.obConfirm');
        document.querySelectorAll('#map [data-region-label-key]').forEach(label => {
          label.textContent = tIn(code, label.dataset.regionLabelKey);
        });
        document.documentElement.lang = code === 'zh' ? 'zh-CN' : code;
      };

      const cur = currentLang();
      const hit = layer.querySelector('.lang-item[data-lang="' + cur + '"]');
      if (hit) { hit.classList.add('on'); picked = cur; go.disabled = false; }
      preview(cur);

      layer.querySelectorAll('.lang-item').forEach(btn => {
        btn.addEventListener('click', () => {
          layer.querySelectorAll('.lang-item').forEach(b => b.classList.remove('on'));
          btn.classList.add('on');
          picked = btn.dataset.lang;
          go.disabled = false;
          preview(picked);
        });
      });

      go.addEventListener('click', () => {
        if (!picked || go.disabled) return;
        go.disabled = true;
        if (window.L10n) L10n.setLang(picked);
        store.set(PLAYER_LANG_CONFIRMED, '1');
        store.set(FREE_SEEN_KEY, '1');
        layer.classList.add('closing');
        layer.classList.remove('show');
        onConfirm();
        setTimeout(() => { layer.remove(); resolve(); }, 320);
      });

      document.body.appendChild(layer);
    });
  }

  function runTour() {
    return new Promise(resolve => {
      const layer = el('div', 'tour-layer');
      layer.innerHTML = `<div class="tour-hole"></div><section class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title">
        <progress max="${TOUR.length}"></progress><div class="tour-step"></div><h3 class="tour-title" id="tour-title"></h3><p class="tour-desc"></p>
        <div class="tour-foot"><button class="tour-skip"></button><div class="tour-nav"><button class="tour-prev"></button><button class="tour-next"></button></div></div></section>`;
      document.body.append(layer);
      const q = s => layer.querySelector(s), card = q('.tour-card'), hole = q('.tour-hole');
      const prev = q('.tour-prev'), next = q('.tour-next'), skip = q('.tour-skip');
      const controller = new AbortController(), on = {signal:controller.signal};
      const cat = categories[0], initial = {
        collapsed:sidebar.classList.contains('collapsed'), scroll:categoryList.scrollTop,
        search:searchInput.value, results:searchResults.classList.contains('active'), expanded:cat?.expanded,
        visible:cat?.items.map(i => i.visible), region:regionDdPanel.classList.contains('open'), tab:ddTab,
        selected:selectedId, detailScroll:detailPanel.scrollTop, settings:settingsPanel.classList.contains('active'),
        focus:document.activeElement
      };
      let idx = -1, closed = false, frame = 0, target;
      const previousInert = [...document.body.children].filter(el => el !== layer && el.tagName !== 'SCRIPT' && !el.inert);
      previousInert.forEach(el => { el.inert = true; });
      const observer = window.ResizeObserver && new ResizeObserver(schedule);
      function schedule() { if (!closed && !frame) frame = requestAnimationFrame(paint); }
      function paint() {
        frame = 0; if (closed) return;
        const w = document.documentElement.clientWidth, h = window.innerHeight, pad = 10;
        const cw = card.offsetWidth, ch = card.offsetHeight;
        const clamp = (v,lo,hi) => Math.max(lo,Math.min(v,hi));
        const r = target?.getBoundingClientRect();
        const visible = r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < h;
        hole.hidden = !visible;
        let x = (w-cw)/2, y = (h-ch)/2;
        if (visible) {
          const l = Math.max(0,r.left-4), t = Math.max(0,r.top-4), right = Math.min(w,r.right+4), bottom = Math.min(h,r.bottom+4);
          Object.assign(hole.style,{display:'block',left:l+'px',top:t+'px',width:Math.max(0,right-l)+'px',height:Math.max(0,bottom-t)+'px'});
          if (isCompactLayout()) { y = h-ch-pad; if (y < bottom+pad && t >= ch+pad) y = pad; }
          else if (right+cw+2*pad <= w) {x = right+pad; y=t;}
          else if (l >= cw+2*pad) {x=l-cw-pad; y=t;}
          else y = bottom+ch+2*pad <= h ? bottom+pad : t-ch-pad;
        }
        Object.assign(card.style,{left:clamp(x,pad,w-cw-pad)+'px',top:clamp(y,pad,h-ch-pad)+'px'});
      }
      function labels() {
        const step = TOUR[idx]; if (!step) return;
        q('progress').value=idx+1; q('.tour-step').textContent=T('ui.obStep',{v:(idx+1)+'/'+TOUR.length});
        q('.tour-title').textContent=T('ui.obGuide'+step.text+'T');
        q('.tour-desc').textContent=T('ui.obGuide'+step.text+'D', {regions:T('ui.allRegions'), indoor:T('ui.indoorTab')});
        prev.hidden=idx===0; prev.textContent=T('ui.obPrev'); next.textContent=T(idx===TOUR.length-1?'ui.obEnter':'ui.obNext'); skip.textContent=T('ui.obSkipAll'); schedule();
      }
      function setSidebar(collapsed) { if (sidebar.classList.contains('collapsed') !== collapsed) toggleSidebar(); }
      function resetCategory() {
        if (!cat) return;
        cat.expanded=initial.expanded; cat.items.forEach((it,i)=>{it.visible=initial.visible[i];}); renderCategories(); renderMarkers();
      }
      function show(i) {
        if (closed || i<0 || i>=TOUR.length) return;
        if (idx===2) resetCategory();
        idx=i; const step=TOUR[i];
        setSidebar(step.side ? false : (isCompactLayout() || initial.collapsed));
        if (idx!==4) closeDetailPanel();
        if (idx===5) openSettings(); else closeSettings();
        demoSearch(idx===1 ? T('item.chest_white') : '');
        if (idx===2 && cat) {cat.expanded=true;cat.items.forEach(it=>{it.visible=true;});renderCategories();renderMarkers();categoryList.scrollTop=0;}
        ddTab='region'; syncDdBtnLabel(); renderRegionDropdown(); regionDdPanel.classList.toggle('open',idx===3);
        if (idx===4) {
          const all=markersData.filter(m=>!m.indoor && m.image && m.image !== PLACEHOLDER_IMAGE);
          const sample=all.find(m=>!m.collected) || all[0] || markersData[0];
          if (sample) {openDetailPanel(sample,findItemOfMarker(sample));detailPanel.scrollTop=0;}
        }
        target=document.querySelector(step.sel); observer?.disconnect();
        for (const el of [card,target,sidebar,detailPanel]) if(el) observer?.observe(el);
        labels(); paint(); next.focus({preventScroll:true});
      }
      function close() {
        if (closed) return; closed=true; controller.abort(); observer?.disconnect(); cancelAnimationFrame(frame);
        previousInert.forEach(el => { el.inert = false; });
        if (idx===2) resetCategory();
        setSidebar(initial.collapsed); categoryList.scrollTop=initial.scroll;
        demoSearch(initial.search); searchResults.classList.toggle('active',initial.results);
        ddTab=initial.tab; renderRegionDropdown(); syncDdBtnLabel(); regionDdPanel.classList.toggle('open',initial.region);
        const rec=markerRecords.get(initial.selected); if(rec){openDetailPanel(rec.data,rec.item);detailPanel.scrollTop=initial.detailScroll;} else closeDetailPanel();
        if(initial.settings) openSettings(); else closeSettings();
        store.set(SEEN_KEY,INTRO_VERSION); layer.remove(); if(initial.focus?.isConnected) initial.focus.focus({preventScroll:true}); resolve();
      }
      layer.addEventListener('click',e=>e.stopPropagation(),on);
      skip.addEventListener('click',close,on); prev.addEventListener('click',()=>show(idx-1),on);
      next.addEventListener('click',()=>idx===TOUR.length-1?close():show(idx+1),on);
      document.addEventListener('keydown',e=>{
        if (e.key==='Tab') {const buttons=[skip,prev,next].filter(b=>!b.hidden);if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();next.focus();}else if(!e.shiftKey&&document.activeElement===next){e.preventDefault();skip.focus();}}
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();(e.key==='ArrowRight'?next:prev).click();}
      },on);
      window.addEventListener('resize',schedule,on); document.addEventListener('transitionend',schedule,on);
      document.addEventListener('scroll',schedule,{capture:true,signal:on.signal}); document.addEventListener('sp:langchange',labels,on);
      show(0);
    });
  }

   

  const notice = document.getElementById('freeNotice');
  notice.querySelector('a').href = CHANNELS.find(c => c.id === 'github').url;
  notice.querySelectorAll('button').forEach(button => button.addEventListener('click', () => notice.close()));
  notice.addEventListener('close', () => store.set(FREE_SEEN_KEY, '1'));
  function showFreeNotice() {
    if (notice.open) return;
    if (typeof notice.showModal !== 'function') return openAbout();
    notice.querySelector('.about-close').setAttribute('aria-label', T('ui.closePanel'));
    notice.showModal();
    notice.scrollTop = 0;
  }
  document.getElementById('btnFreeNotice').addEventListener('click', () => {
    closeSettings();
    showFreeNotice();
  });

  function mountVersion() {
                       
    if (!needLang && !store.get(FREE_SEEN_KEY)) {
      document.addEventListener('sp:introready', showFreeNotice, {once:true});
    }
    const b = el('button', 'app-ver');
    const dateStart = VERSION.indexOf(' · ');
    b.textContent = dateStart < 0 ? VERSION : VERSION.slice(0, dateStart);
    if (dateStart >= 0) {
      const date = el('span', 'app-ver-date');
      date.textContent = VERSION.slice(dateStart);
      b.appendChild(date);
    }
    b.type = 'button';
    b.dataset.i18nTitle = 'ui.verTitle'; b.title = T('ui.verTitle');
    b.addEventListener('click', openAbout);
    document.body.appendChild(b);
  }

  function openAbout() {
    const old = document.querySelector('.about-mask');
    if (old) { old.remove(); return; }
    const mask = el('div', 'about-mask');
    mask.innerHTML =
      '<div class="about">' +
        '<div class="about-head"><h3>' + T('ui.verTitle') + '</h3>' +
          '<button type="button" class="about-close" aria-label="' + T('ui.closePanel') + '">✕</button></div>' +
        '<div class="about-body">' +
          CHANGELOG.map(c =>
            '<div class="about-rel"><div class="about-ver"><b>v' + c.v + '</b><span>' + c.date + '</span></div>' +
            '<ul>' + c.items.map(t => '<li>' + T(t) + '</li>').join('') + '</ul></div>').join('') +
        '<p class="about-credit">' + T('ui.credit') + '</p>' +
        '<p class="about-credit">' + T('ui.creditShort') + ' · ' +
          '<a class="about-source" style="color:var(--ink-primary);text-underline-offset:.2em" href="' + CHANNELS.find(c => c.id === 'github').url + '" target="_blank" rel="noopener noreferrer">' + T('free.link') + '</a></p></div>' +
        '<div class="about-foot">' +
          '<button type="button" class="ob-btn ghost about-replay">' + T('ui.replayIntro') + '</button>' +
          '<button type="button" class="ob-btn ghost about-chan" ' + (channelsFor(currentLang()).length ? '' : 'hidden') + '>' + T('ui.officialChan') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
    mask.querySelector('.about-close').addEventListener('click', () => mask.remove());
    mask.querySelector('.about-replay').addEventListener('click', () => {
      mask.remove(); window.Onboarding.replay();
    });
    mask.querySelector('.about-chan').addEventListener('click', () => { mask.remove(); pulseRail(); });
  }

   

  let replaying;
  function playAll(firstConfirmation = false) {
    if (!replaying) replaying = SilverMap.playIntro(INTRO_VIDEO,T('ui.obSkip'), {firstConfirmation}).then(runTour).finally(()=>{replaying=null;});
    return replaying;
  }
  async function boot() {
    let firstRun;
    if (needLang) await pickLanguage(() => {
      if (needTour) firstRun = playAll(true);
    });
    mountVersion();
    mountRail();
    if (needTour) await (firstRun || playAll());
    else if (!needLang && !SilverMap.session.get('sp_intro_seen')) {
      const clips=['gucia1','gucia2','gucia3'];
      await SilverMap.playIntro('./assets/intro/'+clips[Math.floor(Math.random()*clips.length)]+'.mp4',T('ui.introSkip'));
      SilverMap.session.set('sp_intro_seen','1');
    }
    document.dispatchEvent(new Event('sp:introready'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

   
  window.Onboarding = {
    replay: () => {
      store.set(SEEN_KEY, '');
      if (!document.querySelector('.chan-rail')) mountRail();
      document.dispatchEvent(new Event('sp:introstart'));
      playAll().finally(() => document.dispatchEvent(new Event('sp:introready')));
    },
    channels: () => {
      if (!document.querySelector('.chan-rail')) mountRail();
      pulseRail();
    },
  };
})();
