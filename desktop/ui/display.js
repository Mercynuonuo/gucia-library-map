// Physical monitor count picks a profile in Auto. Edits always stay in that profile.
window.setupDisplay = (send, closeMenu) => {
  const $ = id => document.getElementById(id);
  const dialog = $('sc-display'), open = $('sc-edit-display');
  const buttons = [...dialog.querySelectorAll('[data-mode]')];
  const inputs = [...dialog.querySelectorAll('[data-hint]')];
  const mini = $('sc-mini-enabled');
  const profile = (value, multiple) => value.mode === 'auto' ? (multiple ? 'dual' : 'single') : value.mode;
  const hints = (value, multiple) => value[profile(value, multiple)];
  let settings, multi, key;
  function draw() {
    if (!settings) return;
    const selected = hints(settings, multi);
    const name = profile(settings, multi) === 'single' ? '单屏' : '双屏';
    $('sc-mode-badge').textContent = (settings.mode === 'auto' ? '自动 · ' : '') + name;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === settings.mode));
    }
    $('sc-display-info').textContent = '当前使用' + name + '提示。更改自动保存，单屏与双屏分别记忆。';
    mini.checked = selected.mini.enabled;
    $('sc-mini-hint').textContent = mini.checked
      ? '鼠标穿透 · ' + ({close:'近景',normal:'标准',wide:'远景'})[selected.mini.zoom] +
        ' · 不透明度 ' + selected.mini.opacity + '%'
      : '游戏前台跟随，鼠标穿透';
    $('sc-peek-hint').textContent = key
      ? '按住 ' + (key === '`' ? '反引号键（数字 1 左侧）' : key) + ' 查看周边，松开收起'
      : '展开键未设置，请在下方设置键位';
    for (const input of inputs) {
      const field = input.dataset.hint;
      if (input.type === 'checkbox') input.checked = selected[field];
      else input.value = String(selected[field]);
      if (field === 'anchor') input.disabled = !selected.bar;
      if (field === 'opacity') input.disabled = !selected.peek && !selected.bar;
      if (field === 'size' || field === 'zoom') input.disabled = !selected.peek;
    }
  }
  function commit() {
    draw();
    send({type:'display', value:settings});
  }
  mini.onchange = () => {
    hints(settings, multi).mini.enabled = mini.checked;
    commit();
  };
  $('sc-mini-edit').onclick = () => send({type:'edit_mini'});
  for (const button of buttons) {
    button.onclick = () => {
      if (settings && settings.mode !== button.dataset.mode) {
        settings.mode = button.dataset.mode;
        commit();
      }
    };
  }
  for (const input of inputs) {
    input.onchange = () => {
      const field = input.dataset.hint;
      const value = input.type === 'checkbox' ? input.checked
        : field === 'opacity' ? Number(input.value) : input.value;
      hints(settings, multi)[field] = value;
      commit();
    };
  }
  open.disabled = true;
  open.onclick = () => {
    closeMenu();
    draw();
    dialog.showModal();
  };
  dialog.querySelector('.sc-close').onclick = dialog.querySelector('.sc-done').onclick = () => {
    dialog.close();
    $('sc-settings').focus();
  };
  $('sc-peek-key').onclick = () => {
    dialog.close();
    $('sc-edit-keys').click();
    dialog.ownerDocument.querySelector('[data-key=peek] .sc-record').focus();
  };
  function update(value, multiple, shortcut) {
    settings = structuredClone(value);
    multi = multiple;
    key = shortcut;
    open.disabled = false;
    draw();
  }
  return {hints, update};
};
