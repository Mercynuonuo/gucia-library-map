// A north-up, read-only crop. Only the arrow in the header is player-relative.
(() => {
  const $ = s => document.querySelector(s);
  const section = $('section'), canvas = $('canvas'), ctx = canvas.getContext('2d');
  document.body.classList.toggle('mini', !!window.__mini);
  const tiles = new BroadcastChannel('gucia-hud-tile');
  const icons = new Map();
  const needle = new Path2D('M0 -19.5L14.5 10.5L9.3 10L0 -7.5L-9.3 10L-14.5 10.5Z ' +
    'M0 -1.8L6.5 9.8Q1.8 11.5 0 19.8Q-1.8 11.5 -6.5 9.8Z');
  let state, tile, request, release, queued;
  const label = (el, value) => { if (el.textContent !== value) el.textContent = value; };

  function header(s) {
    const p = s.target;
    const theme = s.day ? 'parchment' : 'night';
    if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
    document.body.classList.toggle('expanded',s.expanded);
    section.hidden = !s.expanded;
    label($('.target strong'), s.locating ? '正在定位' : p?.name || '周边地图');
    label($('.target small'), p ? (s.locked ? '锁定 · ' : '') + p.id : '');
    label($('#direction'), s.locating ? '请保持游戏小地图可见' : p ? s.text : s.facing);
    $('.distance').hidden = !p;
    label($('.distance b'),p ? p.distance.toFixed(p.distance < 100 ? 1 : 0) : '');
    const near = s.locating || (p && s.turn == null);
    $('#turn').style.display = near ? 'none' : '';
    $('#here').style.display = near ? '' : 'none';
    $('#turn').setAttribute('transform','rotate(' + (s.turn ?? s.heading ?? 0) + ')');
  }

  function invalidate() {
    if (!queued && state?.expanded) {
      queued = requestAnimationFrame(() => { queued = null; paint(); });
    }
  }

  function requestCrop(s) {
    if (request) return;
    tiles.postMessage({type:'request', x:Math.round(s.x), y:Math.round(s.y)});
    request = setTimeout(() => { request = null; invalidate(); }, 650);
  }

  tiles.onmessage = ({data}) => {
    if (data?.type !== 'tile' || !state?.expanded || !(data.pixels instanceof ImageData)) return;
    clearTimeout(request);
    request = null;
    const surface = new OffscreenCanvas(data.pixels.width, data.pixels.height);
    surface.getContext('2d').putImageData(data.pixels,0,0);
    tile = {x:data.x, y:data.y, surface};
    invalidate();
  };

  function colorCircle(x,y,r,fill,stroke,width=1) {
    ctx.beginPath();
    ctx.arc(x,y,r,0,2*Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function pin(x,y,src,active) {
    const size = active ? 29 : 21;
    colorCircle(x,y, size*.72, active ? '#382c1dee' : '#141924dd',
      active ? '#ffda83' : '#ebe1c8bd', active ? 2.5 : 1.1);
    let image = icons.get(src);
    if (!image && src && /^(\.\/|\/)?assets\/icons\//.test(src)) {
      image = new Image();
      image.onload = invalidate;
      image.src = src;
      icons.set(src,image);
    }
    if (image?.naturalWidth) ctx.drawImage(image,x-size/2,y-size/2,size,size);
    else colorCircle(x,y,3,'#fff1bf','#fff1bf');
  }

  function destination(s,dx,dy,inside) {
    const angle = Math.atan2(dy,dx), length = Math.hypot(dx,dy);
    if (length < 30) return;
    ctx.save();
    ctx.rotate(angle);
    if (length > 54) {
      ctx.beginPath();
      ctx.moveTo(23,0);
      ctx.lineTo(length-24,0);
      ctx.setLineDash([6,5]);
      ctx.lineWidth = 2.3;
      ctx.strokeStyle = '#ffe49b';
      ctx.shadowColor = '#140e07';
      ctx.shadowBlur = 3;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (!inside) {
      ctx.translate(length,0);
      ctx.beginPath();
      ctx.moveTo(14,0);
      ctx.lineTo(-10,-10);
      ctx.lineTo(-5,0);
      ctx.lineTo(-10,10);
      ctx.closePath();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#332510';
      ctx.stroke();
      ctx.fillStyle = '#ffdc87';
      ctx.fill();
    }
    ctx.restore();
    if (inside) {
      if (s.locked) colorCircle(dx,dy,26,'#ffda8322','#ffda83',1.7);
      pin(dx,dy,s.target.icon,true);
    }
  }

  function paint() {
    const s = state;
    if (!s?.expanded) return;
    const w = Math.round(canvas.clientWidth * devicePixelRatio);
    const h = Math.round(canvas.clientHeight * devicePixelRatio);
    if (w < 1 || h < 1) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const scale = w/s.span, width = s.span, height = h/scale;
    const left = s.x-width/2, top = s.y-height/2;
    const covered = margin => tile && tile.x <= Math.max(0,left-margin) && tile.y <= Math.max(0,top-margin)
      && tile.x+tile.surface.width >= Math.min(6144,left+width+margin)
      && tile.y+tile.surface.height >= Math.min(4096,top+height+margin);
    if (!covered(60)) requestCrop(s);
    $('#loading').hidden = !!covered(0);
    if (!covered(0)) return;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.fillStyle = '#141925';
    ctx.fillRect(0,0,w,h);
    ctx.drawImage(tile.surface, left-tile.x,top-tile.y,width,height,0,0,w,h);
    ctx.fillStyle = '#0c122329';
    ctx.fillRect(0,0,w,h);
    // Render symbols at a stable screen size, independent of world-map zoom.
    const unit = window.__mini ? Math.min(.95,Math.max(.54,w/595)) : Math.max(.72, w/880);
    const halfW = w/(2*unit), halfH = h/(2*unit);
    ctx.setTransform(unit,0,0,unit,w/2,h/2);
    const project = (x,y) => [(x-s.x)*scale/unit,(y-s.y)*scale/unit];
    const target = s.target && project(s.target.x,s.target.y);
    const used = [[0,0]];
    if (target) used.push(target);
    for (const [x,y,src] of s.points) {
      const [dx,dy] = project(x,y);
      if (Math.abs(dx) > halfW-16 || Math.abs(dy) > halfH-16 ||
          used.some(([a,b]) => Math.hypot(dx-a,dy-b)<34)) continue;
      pin(dx,dy,src,false);
      used.push([dx,dy]);
    }
    if (target) {
      const [dx,dy] = target;
      const edge = Math.max(1,Math.abs(dx)/(halfW-31),Math.abs(dy)/(halfH-31));
      destination(s,dx/edge,dy/edge,edge === 1);
    }
    ctx.save();
    ctx.rotate(s.heading*Math.PI/180);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#624421';
    ctx.shadowColor = '#130d04';
    ctx.shadowBlur = 4;
    ctx.stroke(needle);
    ctx.fillStyle = '#fff2bc';
    ctx.fill(needle);
    ctx.restore();
    const ruler = s.span >= 500 ? 100 : s.span >= 300 ? 50 : 25;
    $('.scale').style.width = (100*ruler/width) + '%';
    label($('.scale'), ruler + ' px');
  }

  function idle() {
    clearTimeout(request);
    request = null;
    if (!release) release = setTimeout(() => {
      tile = null;
      icons.clear();
      canvas.width = canvas.height = 1;
      release = null;
    },15000);
  }
  window.hud = {
    show(s) {
      const wasExpanded = state?.expanded;
      state = s;
      header(s);
      if (s.expanded) {
        clearTimeout(release);
        release = null;
        if (!wasExpanded) $('#loading').hidden = false;
        invalidate();
      } else if (wasExpanded) idle();
    },
    clear() {
      state = null;
      section.hidden = true;
      idle();
    }
  };
  new ResizeObserver(invalidate).observe(canvas);
  if (!window.__miniEditor) {
    window.ipc.postMessage(JSON.stringify({type:window.__mini ? 'mini_ready' : 'hud_ready'}));
  }
})();
