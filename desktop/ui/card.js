(() => {
  const overlay = document.body.classList.contains('sc-overlay');
  const post = data => window.ipc.postMessage(JSON.stringify(data));
  const card = document.createElement('aside');
  card.className = 'sc sc-card';
  card.hidden = true;
  card.innerHTML = `
    <div class="sc-card-top"><div class="sc-medal"><img alt=""></div>
      <div class="sc-title"><b></b><small></small><h2></h2></div>
    </div>
    <div class="sc-bearing"></div>
    <button class="sc-zoom" type="button" title="点击看大图" aria-label="查看资源实机大图">
      <img class="sc-photo" alt="资源实机图">
      <span class="sc-image-help" hidden></span>
    </button>
    <p></p>
    <div class="sc-keys"></div>`;
  document.body.appendChild(card);
  const get = s => card.querySelector(s);
  const photo = get('.sc-photo'), zoom = get('.sc-zoom'), help = get('.sc-image-help');
  const distanceLabel = get('b'), bearing = get('.sc-bearing');
  const keys = get('.sc-keys');
  const theme = day => {
    const name = day ? 'parchment' : 'night';
    if (overlay && document.documentElement.dataset.theme !== name) document.documentElement.dataset.theme = name;
  };
  let key = '', generation, hints = '', full, ready = false;
  function showGesture(el, altClick, shortcut, action, suffix = '') {
    const gesture = [altClick && 'Alt 调出鼠标 · 左键' + action, shortcut && shortcut + ' ' + action]
      .filter(Boolean).join(' / ');
    el.dataset.idle = gesture ? gesture + suffix : '';
    el.dataset.ready = '左键' + action + suffix;
    el.textContent = ready && altClick ? el.dataset.ready : el.dataset.idle;
    el.hidden = !gesture;
  }
  function measure() {
    if (!overlay || card.hidden) return;
    let rect = null;
    if (!zoom.hidden && zoom.dataset.id) {
      const box = photo.getBoundingClientRect();
      const px = v => Math.round(v * devicePixelRatio);
      if (box.width && box.height) {
        rect = {x:px(box.left), y:px(box.top), width:px(box.width), height:px(box.height)};
      }
    }
    post({type:'popup',height:card.offsetHeight,photo:rect,id:zoom.dataset.id || null,generation});
  }
  function showKeys(data) {
    const {collect,undo,photo} = data.keys || {};
    const click = overlay && data.altClick;
    const next = [collect,undo,photo,click,!!data.point].join('/');
    if (hints === next) return;
    hints = next;
    keys.replaceChildren();
    for (const [chord,label] of [[collect,'收录'],[undo,'撤销']]) {
      if (!chord || !data.point) continue;
      const span = document.createElement('span'), kbd = document.createElement('kbd');
      kbd.textContent = chord;
      span.append(kbd,' ' + label);
      keys.append(span);
    }
    keys.hidden = !keys.childElementCount;
    if (overlay) showGesture(help, click, photo, '放大');
  }
  photo.onerror = () => {zoom.hidden = true; measure();};
  photo.onload = measure;
  if (overlay) {
    zoom.disabled = true;
    full = document.createElement('section');
    full.className = 'sc-full';
    full.hidden = true;
    full.innerHTML = '<header><strong></strong><span></span></header><img alt="目标实机图"><p hidden>图片未能加载</p>';
    document.body.append(full);
    const picture = full.querySelector('img'), error = full.querySelector('p');
    const fullHelp = full.querySelector('span');
    window.setPhotoReady = active => {
      ready = active;
      document.body.classList.toggle('sc-photo-ready', active);
      for (const el of [help, fullHelp]) {
        if (el.dataset.idle) el.textContent = active ? el.dataset.ready : el.dataset.idle;
      }
    };
    picture.onerror = () => {picture.hidden=true; error.hidden=false;};
    window.showPhoto = data => {
      card.hidden = true;
      key = '';
      theme(data.day);
      full.querySelector('strong').textContent = data.id + '  ·  ' + data.name;
      showGesture(fullHelp, data.altClick, data.key, '收起', '  ·  暂停快捷收录');
      error.hidden = true;
      picture.hidden = false;
      picture.src = data.src;
      full.hidden = false;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(card);
    resize.observe(photo);
    window.addEventListener('resize',measure);
  } else {
    zoom.onclick = () => window.desktop?.preview(zoom.dataset.id);
  }
  window.showCard = data => {
    if (full && !full.hidden) {
      full.hidden = true;
      full.querySelector('img').removeAttribute('src');
    }
    if (!data) {
      if (!card.hidden) card.hidden = true;
      key = '';
      return;
    }
    theme(data.day);
    showKeys(data);
    const {point, message, distance, direction} = data;
    const next = point ? point.id + '/' + data.generation : message;
    const changed = key !== next;
    if (changed) {
      key = next;
      generation = data.generation;
      const [name, area] = point?.name.split('-') ?? [];
      get('small').textContent = point ? (area || '附近资源') + '  ·  ' + point.id : '白银之城  ·  随行地图';
      get('h2').textContent = name || message;
      const icon = get('.sc-medal img');
      icon.src = point?.icon || './assets/icons/icon_character_head_1016.png';
      zoom.hidden = !point?.image;
      zoom.dataset.id = point?.id || '';
      if (point?.image) photo.src = point.image;
      get('p').textContent = point?.note || '';
      get('p').hidden = !point?.note;
    }
    const pixels = point ? distance.toFixed(1) + ' px' : '';
    if (distanceLabel.textContent !== pixels) distanceLabel.textContent = pixels;
    if (bearing.textContent !== (direction || '')) bearing.textContent = direction || '';
    if (bearing.hidden !== !direction) bearing.hidden = !direction;
    if (card.hidden) card.hidden = false;
    if (changed) {
      measure();
      if (point) requestAnimationFrame(() => {
        if (key===next && !card.hidden) post({type:'offered',id:point.id,generation:data.generation});
      });
    }
  };
})();
