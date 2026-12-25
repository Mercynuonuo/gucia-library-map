// The desktop host owns consent, download targets and version checks.
// Render publisher text literally. Never navigate to a release-provided URL.
window.setupProgram = (send, closeMenu) => {
  const el = name => document.getElementById('sc-program-' + name);
  const dialog = document.getElementById('sc-program');
  const open = document.getElementById('sc-open-program'), tip = el('tip');
  const settings = document.getElementById('sc-settings');
  const input = el('repo'), save = el('save'), check = el('check'), auto = el('auto');
  const status = el('state'), log = el('log'), notes = log.querySelector('pre');
  const install = el('install'), cancel = el('cancel'), progress = el('progress');
  const choices = el('choices'), sources = el('sources'), forget = el('forget');
  let value, editingSource = false, seenResult = false;
  const request = (action, args = {}) => send({type:'program', request:{action, ...args}});
  function controls() {
    const changed = input.value.trim() !== value.source;
    const busy = !!value.busy;
    save.disabled = busy || !changed;
    const selected = input.value.trim();
    const known = value.sources.includes(selected);
    sources.value = known ? selected : '';
    sources.title = sources.value;
    sources.disabled = busy;
    input.title = selected;
    forget.disabled = busy || !known;
    save.textContent = changed && !selected ? '停用更新源' : changed && known ? '切换并检查' : '保存并检查';
    check.disabled = auto.disabled = busy || !value.source || changed;
    install.disabled = changed;
    input.disabled = busy;
    return changed;
  }
  function draw() {
    const u = value;
    const busy = u.busy, checking = busy === 'check', ready = busy === 'ready';
    const changed = controls();
    const editing = editingSource && changed;
    const error = !editing && u.error;
    const timestamp = u.checked ? ' · ' + new Date(u.checked * 1000).toLocaleString('zh-CN', {
      month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false
    }) + ' 检查' : '';
    const latest = u.latest?.tag;
    const size = u.latest ? ' · ' + (u.latest.size / 1048576).toFixed(1) + ' MiB' : '';
    open.disabled = !u.enabled;
    open.querySelector('small').textContent = u.available ? '有新版 ' + latest : u.current;
    settings.classList.toggle('sc-has-program', !!u.available);
    tip.hidden = !(u.available || (u.result && !seenResult));
    tip.textContent = ready ? '等待重启' : busy === 'download' ? '下载程序 ' + u.progress + '%'
      : u.result && !seenResult ? u.result : '程序 ' + latest + ' 可更新';
    el('current').textContent = u.current;
    el('latest').textContent = changed ? '待确认' : latest || (u.source ? '待检查' : '未配置');
    auto.checked = !!u.source && u.automatic;
    status.classList.toggle('sc-error', !!error);
    status.textContent = error || (editing ? (input.value.trim()
      ? '请核对更新源地址，确认由你信任的发布者提供。'
      : '停用后将停止检查，已保存的地址仍可重新选择。')
      : checking ? '正在检查最新正式版…'
      : ready ? '校验通过，关闭地图详情或结束编辑后自动重启。'
      : busy === 'download' ? (u.progress >= 92 ? '正在校验程序并备份当前版本…' : '正在下载更新… ' + u.progress + '%')
      : (!seenResult && u.result) || (!u.source ? '设置更新源后，可在这里查看新版和更新说明。'
      : u.available ? '发现新版 ' + latest + size
      : !latest ? '点击「检查更新」查询最新正式版。'
      : latest === u.current ? '已是最新正式版' + timestamp : '当前程序比发布版本更新。'));
    log.hidden = !u.available || changed;
    const body = u.latest?.notes || '此版本未提供更新说明。';
    if (notes.textContent !== body) notes.textContent = body;
    progress.hidden = busy !== 'download';
    progress.value = u.progress;
    install.hidden = busy || !u.available || changed;
    cancel.hidden = !busy;
    cancel.textContent = checking ? '取消检查' : ready ? '取消重启' : '取消下载';
    el('done').hidden = !!busy || (u.available && !changed);
    el('done').textContent = changed ? '取消' : '完成';
  }
  open.onclick = tip.onclick = () => {
    closeMenu();
    input.value = value.source;
    draw();
    dialog.showModal();
  };
  dialog.querySelector('.sc-close').onclick = el('done').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (value) {
      editingSource = false;
      input.value = value.source;
      if (value.result) seenResult = true;
      draw();
    }
    settings.focus();
  };
  sources.onchange = () => {
    input.value = sources.value;
    input.oninput();
    if (!sources.value) input.focus();
  };
  forget.onclick = () => request('forget', {source:sources.value});
  input.onfocus = () => send({type:'editing',active:true});
  input.onblur = () => send({type:'editing',active:false});
  input.oninput = () => { editingSource = true; draw(); };
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && !save.disabled) {
      event.preventDefault();
      input.blur();
      save.click();
    }
  };
  save.onclick = () => {
    editingSource = false;
    request('save',{source:input.value.trim()});
  };
  auto.onchange = () => request('automatic',{enabled:auto.checked});
  check.onclick = () => request('check');
  install.onclick = () => request('download');
  cancel.onclick = () => request('cancel');
  return state => {
    const listChanged = !value || state.source !== value.source ||
      JSON.stringify(state.sources) !== JSON.stringify(value.sources);
    if (listChanged) {
      choices.hidden = !state.sources.length;
      sources.replaceChildren(new Option('＋ 添加其他更新源', ''));
      for (const source of state.sources) {
        const label = source.startsWith('https://') ? source.slice(8).replace(/\/latest\.json$/, '') : 'GitHub · ' + source;
        sources.add(new Option((source === state.source ? '使用中 · ' : '') + label, source));
      }
    }
    if (listChanged || !dialog.open || state.busy) {
      input.value = state.source;
      editingSource = false;
    }
    value = state;
    draw();
  };
};
