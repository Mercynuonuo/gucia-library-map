// Only this temporary, explicitly opened surface accepts the mouse. The live
// map always uses a transparent native hit test, even while a layout is changed.
(() => {
  const surface = document.getElementById('surface');
  document.body.classList.add('editing');
  document.body.insertAdjacentHTML('beforeend', `
    <div id="avoid" aria-hidden="true">小地图</div>
    <aside id="editor" aria-label="置顶小窗布局">
      <div class="intro">
        <strong>置顶小窗</strong>
        <span id="source"></span>
        <span id="measure"></span>
        <button id="reset">恢复默认</button>
      </div>
      <div class="tools">
        <label>不透明度 <input id="opacity" type="range" min="50" max="100" step="1">
          <output for="opacity"></output></label>
        <label>范围 <select id="zoom">
          <option value="close">近景</option><option value="normal">标准</option><option value="wide">远景</option>
        </select></label>
        <button id="cancel">取消</button><button id="save">保存布局</button>
      </div>
      <p id="hint" role="status"></p>
    </aside>`);
  surface.insertAdjacentHTML('beforeend', '<div id="grip" title="拖动缩放"></div>');
  const $ = id => document.getElementById(id);
  const send = data => window.ipc.postMessage(JSON.stringify(data));
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const fraction = (v, total) => clamp(Math.round(v * 1000 / Math.max(1,total)), 0, 1000);
  let sample, limits, mini, drag, closed = false;
  const zooms = {close:210, normal:350, wide:560};
  function rect() {
    const {pad, min, max, width, height} = limits;
    const w = min + Math.round((max-min) * mini.size / 1000), h = Math.round(w * 10 / 16);
    return {x:pad+Math.round((width-w-2*pad)*mini.x/1000),
      y:pad+Math.round((height-h-2*pad)*mini.y/1000), w,h};
  }
  function place(el, x,y,w,h) {
    Object.assign(el.style, {left:x*100/limits.width+'%',top:y*100/limits.height+'%',
      width:w*100/limits.width+'%',height:h*100/limits.height+'%'});
  }
  function draw() {
    const {x,y,w,h} = rect(), a = limits.avoid;
    place(surface,x,y,w,h);
    surface.style.opacity = mini.opacity/100;
    $('measure').textContent = w+' × '+h;
    document.querySelector('output').textContent = mini.opacity+'%';
    const invalid = x < a.x+a.width && x+w > a.x && y < a.y+a.height && y+h > a.y;
    $('save').disabled = invalid;
    document.body.classList.toggle('blocked',invalid);
    $('hint').textContent = invalid ? '请将小窗移出小地图识别区' :
      '拖动地图移动，滚轮或拖右下角缩放。Esc 取消。' +
      (mini.enabled ? '游戏中鼠标穿透。' : '保存后仍需手动开启。');
    // Keep controls opposite the miniature. During a drag, they never swallow its pointer.
    $('editor').classList.toggle('bottom',y+h/2 < limits.height/2);
  }
  function refresh() {
    $('opacity').value = mini.opacity;
    $('zoom').value = mini.zoom;
    draw();
    window.hud.show({...sample,span:zooms[mini.zoom]});
  }
  function move(x,y,w) {
    const {pad,min,max,width,height} = limits;
    if (w !== undefined) mini.size = fraction(Math.round(w)-min, max-min);
    const size = rect();
    mini.x = fraction(x-pad, width-size.w-2*pad);
    mini.y = fraction(y-pad, height-size.h-2*pad);
    draw();
  }
  function zoom(delta) {
    const {x,y,w,h} = rect();
    mini.size = clamp(mini.size+delta,0,1000);
    const next = rect();
    move(x+(w-next.w)/2,y+(h-next.h)/2);
  }
  function finish(save) {
    if (closed || (save && (!mini || $('save').disabled))) return;
    closed = true;
    send({type:'mini_result',value:save ? mini : null});
  }
  surface.onpointerdown = e => {
    if (!limits || drag || e.button !== 0) return;
    e.preventDefault();
    drag = {id:e.pointerId, resize:e.target === $('grip'), cx:e.clientX, cy:e.clientY, ...rect()};
    surface.setPointerCapture(e.pointerId);
    document.body.classList.add('dragging');
  };
  surface.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = (e.clientX-drag.cx)*limits.width/innerWidth;
    const dy = (e.clientY-drag.cy)*limits.height/innerHeight;
    if (drag.resize) {
      const delta = Math.abs(dx)>Math.abs(dy) ? dx : dy*1.6;
      move(drag.x,drag.y,drag.w+delta);
    } else move(drag.x+dx,drag.y+dy);
  };
  surface.onlostpointercapture = surface.onpointercancel = surface.onpointerup = e => {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    document.body.classList.remove('dragging');
  };
  surface.onwheel = e => {
    e.preventDefault();
    if (!drag && e.deltaY) zoom(e.deltaY < 0 ? 50 : -50);
  };
  $('opacity').oninput = e => { mini.opacity = Number(e.target.value); draw(); };
  $('zoom').onchange = e => { mini.zoom = e.target.value; refresh(); };
  $('save').onclick = () => finish(true);
  $('cancel').onclick = () => finish(false);
  // Avoid leaving an input-blocking, always-on-top editor over another app.
  window.addEventListener('blur', () => {
    setTimeout(() => { if (!document.hasFocus()) finish(false); }, 180);
  });
  $('reset').onclick = () => {
    mini = {...window.miniEditor.defaults,enabled:mini.enabled};
    refresh();
  };
  window.onkeydown = e => {
    if (e.key === 'Escape') return finish(false);
    if (!mini || drag || /^(SELECT|INPUT)$/.test(e.target.tagName)) return;
    const delta = e.shiftKey ? 1 : 10, {x,y} = rect();
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') finish(true);
    else if (e.key === 'ArrowUp') move(x,y-delta);
    else if (e.key === 'ArrowDown') move(x,y+delta);
    else if (e.key === 'ArrowLeft') move(x-delta,y);
    else if (e.key === 'ArrowRight') move(x+delta,y);
    else if (e.key === '+' || e.key === '=') zoom(50);
    else if (e.key === '-') zoom(-50);
    else return;
    e.preventDefault();
  };
  window.miniEditor = {
    open(data) {
      ({sample,limits,mini} = data);
      this.defaults = data.defaults;
      $('source').textContent = data.example ? '布局预览 · 示例位置' : '布局预览 · 上次定位';
      const a = limits.avoid;
      place($('avoid'),a.x,a.y,a.width,a.height);
      refresh();
    }
  };
  send({type:'mini_editor_ready'});
})();
