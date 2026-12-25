// Only listen for a new key while the user is editing the outer settings dialog.
window.setupKeyboard = (send, closeMenu) => {
  const $ = id => document.getElementById(id);
  const dialog = $('sc-keyboard'), status = $('sc-key-status');
  const hint = '支持 Ctrl 或 Alt 搭配字母、数字，也可使用 F1 至 F11。';
  const rows = new Map();
  let current = {}, editing = '', pending = false;
  const labels = {
    collect:'收录当前资源', undo:'撤销快捷收录', photo:'游戏内看大图',
    peek:'按住展开半透明地图', toggle:'切换地图与游戏', calibrate:'校准小地图', bind:'手动绑定或解除'
  };
  function notice(message = hint, error = false) {
    status.textContent = message;
    status.classList.toggle('sc-error',error);
  }
  function draw() {
    for (const [key, {record,clear}] of rows) {
      const active = editing === key;
      const label = current[key] === '`' ? '反引号（1 左侧）' : current[key];
      record.textContent = active ? '请按新键位…' : label || '未设置';
      record.setAttribute('aria-pressed', String(active));
      record.setAttribute('aria-label', labels[key] + '，' + record.textContent);
      record.disabled = pending;
      clear.disabled = pending || !current[key];
    }
    $('sc-key-reset').disabled = pending;
  }
  function commit(value) {
    if (pending) return;
    editing = '';
    pending = true;
    draw();
    send({type:'keys', value});
  }
  for (const [key, title] of Object.entries(labels)) {
    const row = document.createElement('div');
    row.className = 'sc-key-row';
    row.dataset.key = key;
    const label = document.createElement('span');
    label.textContent = title;
    const record = document.createElement('button');
    record.className = 'sc-record';
    record.onclick = () => {
      editing = editing === key ? '' : key;
      const help = key === 'peek' ? '也可按数字 1 左侧的反引号键。Esc 取消，Delete 清空。'
        : '按新组合键保存，按 Esc 取消，按 Delete 清空。';
      notice(editing ? help : hint);
      draw();
    };
    const clear = document.createElement('button');
    clear.textContent = '清空';
    clear.className = 'sc-clear';
    clear.title = '清空「' + title + '」快捷键';
    clear.setAttribute('aria-label',clear.title);
    clear.onclick = () => commit({...current,[key]:''});
    rows.set(key,{record,clear});
    row.append(label,record,clear);
    $('sc-bindings').append(row);
  }
  $('sc-edit-keys').onclick = () => {
    closeMenu();
    send({type:'recording',active:true});
    editing = '';
    notice();
    draw();
    dialog.showModal();
  };
  $('sc-key-reset').onclick = () => commit(null);
  $('sc-key-close').onclick = $('sc-key-done').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    editing = '';
    send({type:'recording',active:false});
    $('sc-settings').focus();
  };
  window.addEventListener('blur', () => {
    if (editing) { editing=''; draw(); notice(); }
  });
  dialog.addEventListener('keydown', e => {
    if (!editing || pending) return;
    if (e.key === 'Tab') { editing=''; draw(); notice(); return; }
    e.preventDefault();
    if (e.repeat || ['Alt','Shift','Control','Meta'].includes(e.key)) return;
    if (e.key === 'Escape') { editing=''; draw(); notice('已取消本次录入'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { commit({...current,[editing]:''}); return; }
    const code = e.code;
    if (editing === 'peek' && code === 'Backquote' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      commit({...current,peek:'`'});
      return;
    }
    const letter = /^(Key[A-Z]|Digit[0-9])$/.test(code);
    if (e.metaKey || (!/^F([1-9]|10|11)$/.test(code) && !(letter && (e.ctrlKey || e.altKey)))) {
      notice(hint,true);
      return;
    }
    const key = [e.ctrlKey && 'Ctrl',e.altKey && 'Alt',e.shiftKey && 'Shift',code.replace(/^(Key|Digit)/,'')]
      .filter(Boolean).join('+');
    commit({...current,[editing]:key});
  });
  function display(keys) {
    current = keys;
    for (const action of ['collect','undo']) {
      const button = document.querySelector('[data-act="' + action + '"]');
      const kbd = button.querySelector('kbd');
      kbd.textContent = keys[action];
      kbd.hidden = !keys[action];
      button.title = labels[action] + (keys[action] ? ' · ' + keys[action] : '');
      button.setAttribute('aria-label',button.title);
    }
    document.getElementById('sc-bar').classList.toggle('sc-long-keys',
      keys.collect.length + keys.undo.length > 15);
    if (dialog.open) draw();
  }
  function result(response) {
    pending = false;
    if (response.ok) {
      display(response.keys);
      notice(response.reset ? '已恢复默认键位，其他偏好和收录进度保持不变。' : '已保存。' + hint);
    } else {
      draw();
      notice(response.error,true);
    }
  }
  return {display,result};
};
