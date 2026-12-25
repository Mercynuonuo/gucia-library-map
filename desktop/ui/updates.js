// All URLs, version checks and downloads stay in the native host. The page
// sends named actions only. A passive badge never takes focus from the game.
window.setupUpdates = (action, closeMenu) => {
  const el = id => document.getElementById('sc-' + id);
  const dialog = el('updates'), open = el('open-updates'), tip = el('update-tip');
  const btn = id => dialog.querySelector('[data-act="' + id + '"]');
  const auto = el('auto-update'), state = el('release-state'), progress = el('download');
  const online = btn('online_map'), offline = btn('offline_map'), previous = btn('previous_map');
  open.disabled = true;
  open.onclick = tip.onclick = () => {
    closeMenu();
    dialog.showModal();
  };
  dialog.querySelector('.sc-close').onclick = () => dialog.close();
  dialog.onclose = () => el('settings').focus();
  auto.onchange = () => action('auto_update');
  let signature;
  return ({updates: u, appVersion, waitingToSwitch}) => {
    if (!u) return;
    const key = JSON.stringify([u, waitingToSwitch]);
    if (key === signature) return;
    signature = key;
    const downloading = u.busy === 'download', checking = u.busy === 'check';
    const busy = !!u.busy || waitingToSwitch;
    const available = u.enabled && u.available;
    const newerLocal = u.current && u.latest && u.current !== u.latest && !available;
    open.disabled = !u.enabled;
    open.querySelector('small').textContent = available ? '有新版 ' + u.latest : u.current || '';
    el('settings').classList.toggle('sc-has-update', available);
    tip.hidden = !available && !downloading && !waitingToSwitch;
    tip.textContent = waitingToSwitch ? '等待切换地图' : downloading
      ? '下载地图 ' + u.progress + '%' : '地图 ' + u.latest + ' 可更新';
    el('version').textContent = (u.online ? '在线 ' : '本地 ') + (u.current || '未知版本');
    el('latest').textContent = u.latest || '待检查';
    el('companion-version').textContent = '随行地图 v' + appVersion;
    const stamp = u.checked ? ' · ' + new Date(u.checked * 1000).toLocaleString('zh-CN', {
      month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false
    }) + ' 检查' : '';
    state.classList.toggle('sc-error', !!u.error);
    state.textContent = u.error || (checking ? '正在查询 GitHub 正式版…'
      : waitingToSwitch ? '地图已就绪，返回地表地图后切换。'
      : downloading ? (u.progress >= 93 ? '正在校验地图文件…' : '正在下载地图… ' + u.progress + '%')
      : !u.latest ? '点击「检查更新」获取原作者发布的地图版本。'
      : available ? '发现新版，选择下方版本下载并切换。'
      : newerLocal ? '当前地图比最新正式版更新。'
      : !u.current ? '未识别本地版本，切换前请先导出进度。'
      : '已是最新正式版' + stamp);
    progress.hidden = !downloading;
    progress.value = u.progress;
    auto.checked = u.auto;
    auto.disabled = !u.enabled;
    btn('check_map').disabled = busy;
    btn('cancel_update').hidden = !u.busy;
    btn('cancel_update').textContent = checking ? '取消检查' : '取消下载';
    const canDownload = !busy && u.latest && !newerLocal;
    online.hidden = !canDownload || (u.online && !available);
    offline.hidden = !canDownload || (!u.online && !available && !!u.current);
    online.textContent = u.online ? '更新在线版' : '切换到在线版';
    offline.textContent = '切换到完整包 · ' + Math.round(u.size / 1048576) + ' MiB';
    previous.hidden = !u.previous;
    previous.disabled = busy;
    previous.textContent = '切回上一份地图' + (u.previous ? ' · ' + u.previous : '');
    for (const button of [online, offline, previous, btn('cancel_update')]) {
      button.setAttribute('aria-label', button.textContent);
    }
  };
};
