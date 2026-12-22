// This document owns only the companion controls. The atlas has its own viewport and CSS.
(() => {
  const send = data => window.ipc.postMessage(JSON.stringify(data));
  send({type:'page_ready'});
  const $ = selector => document.querySelector(selector);
  const button = name => $('[data-act="' + name + '"]');
  const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  const pressed = (name, value) => button(name).setAttribute('aria-pressed', String(value));
  const action = name => send({type: 'action', action: name});
  const atlas = $('#atlas');
  // The held map and miniature read a small rectangle of Leaflet's decoded image. No second
  // atlas, progress store or screen capture is needed in the passive window.
  const tiles = new BroadcastChannel('gucia-hud-tile');
  tiles.onmessage = ({data}) => {
    if (data?.type !== 'request' || !Number.isInteger(data.x) || !Number.isInteger(data.y)) return;
    const image = atlas.contentDocument?.querySelector('img.leaflet-image-layer[src$="assets/map.webp"]');
    if (!image?.naturalWidth) return;
    const x = Math.min(6144 - 896, Math.max(0, data.x - 448));
    const y = Math.min(4096 - 768, Math.max(0, data.y - 384));
    const tile = new OffscreenCanvas(896,768);
    const ctx = tile.getContext('2d', {willReadFrequently:true});
    ctx.drawImage(image, x, y, tile.width, tile.height, 0, 0, tile.width, tile.height);
    tiles.postMessage({type:'tile', x, y, pixels:ctx.getImageData(0, 0, tile.width, tile.height)});
  };
  const bridge = () => atlas.contentWindow.companion;
  const settings = $('#sc-settings'), menu = $('#sc-menu');
  const unlock = $('#sc-unlock');
  unlock.onclick = () => bridge()?.unlock();
  const openPhoto = $('#sc-photo-open');
  openPhoto.onclick = () => bridge()?.preview(openPhoto.dataset.id);
  function toggleMenu(open) {
    settings.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
  }
  settings.onclick = () => toggleMenu(menu.hidden);
  document.addEventListener('pointerdown', e => {
    if (!menu.contains(e.target) && !settings.contains(e.target)) toggleMenu(false);
  },true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menu.hidden) {toggleMenu(false);settings.focus();}
  });
  for (const el of document.querySelectorAll('.sc [data-act]')) {
    el.setAttribute('aria-label',el.title || el.textContent.trim());
    el.onclick = () => {
      action(el.dataset.act);
      if (['connect','detach','choose_map','restart_reader'].includes(el.dataset.act)) toggleMenu(false);
    };
  }
  const keyboard = window.setupKeyboard(send, () => toggleMenu(false));
  const display = window.setupDisplay(send, () => toggleMenu(false));
  const updates = window.setupUpdates(action, () => toggleMenu(false));
  const program = window.setupProgram(send, () => toggleMenu(false));
  $('#sc-filter').onchange = e => send({type:'filter',value:e.target.value});
  $('#sc-radius').onchange = e => send({type:'radius',value:parseInt(e.target.value,10)});

  let previous = '', lastFix = '', lastEpoch = -1;
  function update(frame) {
    const {prefs, fix, target, locked, center, follow, connected, demo, status, hz, coordinates, near, epoch} = frame;
    const hints = display.hints(prefs.display, frame.multiple);
    updates(frame);
    if (frame.program) program(frame.program);
    const signature = JSON.stringify([prefs,frame.folder,frame.updates?.online,frame.multiple,frame.compatibility,connected,demo,!!fix,target,locked,frame.hasPhoto,frame.collect,frame.undo]);
    if (signature !== previous) {
      previous = signature;
      $('#sc-filter').value = prefs.filter;
      $('#sc-radius').value = prefs.radius + ' px';
      for (const key of ['auto_bind','map_card','alt_click','follow']) pressed(key,prefs[key]);
      for (const key of ['auto_bind','connect','detach','choose_map','restart_reader']) button(key).disabled = demo;
      const folder = button('choose_map').querySelector('small');
      if (frame.folder) {
        text(folder, frame.updates?.online ? '当前 · 在线版（按需缓存）' : '当前 · ' + frame.folder);
        folder.title = frame.folder;
      }
      button('alt_click').disabled = demo || prefs.map_card;
      text(button('alt_click').querySelector('small'), prefs.map_card ? '请先关闭「仅在随行地图显示」' : '按 Alt 调出鼠标，移入图片后点击');
      keyboard.display(prefs.keys);
      display.update(prefs.display, frame.multiple, prefs.keys.peek);
      const compat = button('compatibility');
      compat.hidden = frame.compatibility == null || !hints.peek || !prefs.keys.peek;
      pressed('compatibility', !!frame.compatibility);
      text(compat.querySelector('small'), frame.compatibility
        ? '本次已开启 · 跟随展开键设置'
        : '游戏正以管理员权限运行 · 点击开启');
      button('map_card').disabled = demo || !hints.cards;
      text(button('map_card').querySelector('small'), hints.cards ? '关闭时，资源卡浮在游戏画面上' : '已在「显示与提示」中关闭资源卡');
      button('connect').hidden = connected;
      button('detach').hidden = !connected;
      button('center').disabled = !fix;
      button('detail').disabled = !target;
      const detail = button('detail');
      text(detail.querySelector('span'), locked ? '锁定点' : '最近点');
      detail.title = locked ? '查看锁定点详情' : '查看最近点详情 · 右键地图上的点位可锁定';
      detail.setAttribute('aria-label',detail.title);
      unlock.hidden = !locked;
      openPhoto.hidden = !frame.hasPhoto;
      openPhoto.dataset.id = target || '';
      button('collect').disabled = !frame.collect;
      button('undo').disabled = !frame.undo;
    }
    const state = $('#sc-status');
    if (state.title !== status) state.title = status;
    text(state.querySelector('span'), status);
    text(state.querySelector('small'), hz);
    text($('#sc-near'), near);
    text($('#sc-coordinates'), coordinates);
    window.showCard(frame.card);
    const identity = [fix?.x, fix?.y, fix?.heading, target, follow, locked, hints.directions].join('/');
    if (center || lastEpoch !== epoch || lastFix !== identity) {
      bridge()?.draw(fix, target, center, follow, locked, hints.directions);
      lastFix = identity;
      lastEpoch = epoch;
    }
  }
  window.desktop = {
    update,
    keysResult:keyboard.result,
    preview(id) { bridge()?.preview(id); },
    save(...args) {
      if (bridge()) bridge().save(...args);
      else send({type:'saved',message:'请等待地图载入'});
    },
    detail(id) { bridge()?.detail(id); }
  };

  // Load the unchanged site, then add only the companion's Leaflet layer and adapter.
  atlas.addEventListener('load', async () => {
    const doc = atlas.contentDocument;
    if (!doc || doc.location.pathname !== '/index.html') return;
    doc.addEventListener('pointerdown', () => toggleMenu(false), true);
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/pointer.css';
    doc.head.append(link);
    try {
      for (const src of ['/pointer.js', '/adapter.js']) {
        await new Promise((resolve, reject) => {
          const script = doc.createElement('script');
          script.src = src;
          script.onload = resolve;
          script.onerror = reject;
          doc.head.append(script);
        });
      }
      if (!bridge()) throw new Error();
    } catch {
      const message = '随行定位未连接，请检查地图版本';
      text($('#sc-status span'), message);
      send({type:'error', message});
    }
  });
  atlas.src = '/index.html';
})();
