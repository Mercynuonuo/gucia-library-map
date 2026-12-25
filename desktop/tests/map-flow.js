// Runs in the disposable --demo WebView2 profile only.
(async () => {
  const map = document.querySelector('#atlas').contentWindow;
  const doc = map.document;
  const action = name => document.querySelector('[data-act="' + name + '"]');
  const check = (ok, label) => { if (!ok) throw new Error(label); };
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const waitFor = async (condition, label) => {
    window.flowResult = label;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (condition()) return;
      await delay(65);
    }
    throw new Error(label);
  };
  const card = id => !action('collect').disabled &&
    document.querySelector('.sc-card:not([hidden]) small')?.textContent.includes(id);
  const noCard = () => action('collect').disabled && !document.querySelector('.sc-card:not([hidden])');
  const noOverlay = () => noCard() && !doc.querySelector('.silver-player');
  const toggle = () => doc.querySelector('[data-item="explore_LostPackage"]').click();
  const marker = id => doc.querySelector('.leaflet-marker-icon[data-point="' + id + '"]');
  const rightClick = el => !el.dispatchEvent(new map.MouseEvent('contextmenu',
    {button:2, bubbles:true, cancelable:true}));
  const locked = id => !document.querySelector('#sc-unlock').hidden &&
    doc.querySelector('.silver-locked')?.textContent.includes(id) &&
    document.querySelector('#sc-near').textContent.includes('已锁定');
  const automatic = () => document.querySelector('#sc-unlock').hidden && !doc.querySelector('.silver-locked');
  const fullPhoto = id => {
    const photo = doc.querySelector('#lightbox.active #lightboxImg');
    return photo && photo.getAttribute('src') === map.silverPointer.byPoint.get(id).image &&
      photo.naturalWidth > 0 && noOverlay();
  };
  const select = (name, value) => {
    const el = document.querySelector('#sc-' + name);
    el.value = value;
    el.dispatchEvent(new Event('change'));
  };

  const settings = document.querySelector('#sc-display');
  check(action('compatibility').hidden, 'demo must not offer administrator compatibility');
  check(document.querySelector('#sc-open-program').disabled, 'demo cannot install a program update');
  check(action('choose_map').disabled && action('restart_reader').disabled &&
    document.querySelector('#sc-open-updates').disabled, 'demo never changes live map files');
  const mode = name => settings.querySelector('[data-mode="' + name + '"]');
  const hint = name => settings.querySelector('[data-hint="' + name + '"]');
  const barVisible = () => !doc.querySelector('.silver-nav').hidden;
  const profile = name => mode(name).getAttribute('aria-pressed') === 'true';
  check(settings.open && profile('single'), 'open single-screen settings');
  check(hint('bar').checked && hint('peek').checked && hint('cards').checked, 'single defaults');
  const mini = settings.querySelector('#sc-mini-enabled');
  check(!mini.checked && !settings.querySelector('#sc-mini-edit').disabled, 'mini opt-in even when preview is available');
  mini.click();
  await waitFor(() => mini.checked && settings.querySelector('#sc-mini-hint').textContent.includes('90%') &&
    card('LP0910') && hint('bar').checked && hint('peek').checked, 'mini independent of hold and card');
  hint('cards').click();
  await waitFor(() => noCard() && !hint('cards').checked && action('map_card').disabled, 'disabled cards');
  await delay(850);
  check(noCard() && barVisible() && !map.collectedIds().length, 'cards stay off without changing the map');
  hint('directions').click();
  await waitFor(() => !barVisible() && doc.querySelector('.silver-player'), 'hide only the direction bar');
  hint('bar').click();
  await waitFor(() => hint('anchor').disabled, 'independent navigation switch');
  hint('peek').click();
  await waitFor(() => hint('zoom').disabled && hint('opacity').disabled,'held map disabled');
  mode('dual').click();
  await waitFor(() => profile('dual') && !hint('bar').checked && !hint('peek').checked &&
    !mini.checked && hint('cards').checked && card('LP0910') && barVisible(), 'unchanged dual profile');
  mode('single').click();
  await waitFor(() => profile('single') && !hint('cards').checked && !hint('directions').checked &&
    mini.checked && noCard() && !barVisible(), 'single preferences survived profile switch');
  mini.click();
  await waitFor(() => !mini.checked && !hint('peek').checked && !hint('bar').checked, 'mini toggles alone');
  for (const name of ['bar','peek','cards','directions']) {
    hint(name).click();
    await delay(180);
  }
  await waitFor(() => card('LP0910') && barVisible(), 'restore card and direction');
  settings.querySelector('#sc-peek-key').click();
  const dialog = document.querySelector('#sc-keyboard');
  const row = key => dialog.querySelector('[data-key="' + key + '"]');
  const record = key => row(key).querySelector('.sc-record');
  const bind = (key, code, mods = {}) => {
    record(key).click();
    record(key).dispatchEvent(new KeyboardEvent('keydown',{code, key:code, bubbles:true,cancelable:true,...mods}));
  };
  const toolbar = key => action(key).querySelector('kbd').textContent;
  const cardKeys = () => document.querySelector('.sc-keys').textContent;
  check(dialog.open && record('collect').textContent === 'Alt+G', 'default bindings');
  check(record('peek').textContent === '反引号（1 左侧）','default hold key');
  bind('peek','F9');
  await waitFor(() => record('peek').textContent === 'F9' &&
    document.querySelector('#sc-peek-hint').textContent.includes('F9'),'hold key saved and reflected in hint');
  bind('peek','KeyM',{altKey:true});
  await waitFor(() => dialog.querySelector('.sc-error') && !record('peek').disabled, 'reject hold conflict');
  check(record('peek').textContent === 'F9','keep previous hold key');
  row('peek').querySelector('.sc-clear').click();
  await waitFor(() => record('peek').textContent === '未设置','unbind hold key');
  bind('peek','Backquote');
  await waitFor(() => record('peek').textContent === '反引号（1 左侧）','rebind backquote');
  bind('peek','F9');
  await waitFor(() => record('peek').textContent === 'F9','assign hold key before reset');
  bind('collect','KeyQ',{altKey:true});
  await waitFor(() => toolbar('collect') === 'Alt+Q' && cardKeys().includes('Alt+Q'), 'custom collect on card and bar');
  bind('undo','KeyQ',{altKey:true});
  await waitFor(() => dialog.querySelector('.sc-error') && !record('undo').disabled, 'reject duplicate key');
  check(toolbar('undo') === 'Alt+U', 'duplicate preserves previous binding');
  bind('undo','KeyZ',{ctrlKey:true});
  await waitFor(() => toolbar('undo') === 'Ctrl+Z' && cardKeys().includes('Ctrl+Z'), 'custom undo on card and bar');
  bind('photo','F6');
  await waitFor(() => record('photo').textContent === 'F6', 'game photo shortcut');
  bind('photo','Escape');
  check(dialog.open && record('photo').textContent === 'F6', 'Esc cancels recording');
  row('collect').querySelector('.sc-clear').click();
  await waitFor(() => toolbar('collect') === '' && !cardKeys().includes('Alt+Q'), 'unbind without changing progress');
  dialog.querySelector('#sc-key-reset').click();
  await waitFor(() => toolbar('collect') === 'Alt+G' && toolbar('undo') === 'Alt+U' &&
    record('photo').textContent === '未设置' && record('peek').textContent === '反引号（1 左侧）' &&
    cardKeys().includes('Alt+G'), 'restore defaults');
  dialog.querySelector('#sc-key-done').click();
  check(!dialog.open && map.collectedIds().length === 0, 'shortcut edits leave the map unchanged');
  check(!rightClick(doc.querySelector('.leaflet-container')), 'ignore background');
  check(rightClick(marker('LP0910')), 'lock the nearest point');
  await waitFor(() => locked('LP0910') && card('LP0910'), 'lock without changing target');
  check(rightClick(marker('MB0905')), 'switch directly to another target');
  await waitFor(() => locked('MB0905') && card('MB0905'), 'switch to farther mailbox');
  const zoom = document.querySelector('.sc-zoom');
  check(getComputedStyle(zoom).pointerEvents === 'auto' && !zoom.disabled, 'interactive map thumbnail');
  zoom.click();
  await waitFor(() => fullPhoto('MB0905'), 'thumbnail opens original full-size photo');
  doc.dispatchEvent(new map.KeyboardEvent('keydown', {key:'Escape',bubbles:true,cancelable:true}));
  await waitFor(() => locked('MB0905') && card('MB0905'), 'Esc resumes locked target');
  select('radius','20 px');
  await waitFor(() => noCard() && locked('MB0905'), 'out of range still tracked');
  await delay(850);
  check(noCard() && locked('MB0905'), 'no distant quick collect');
  const preview = document.querySelector('#sc-photo-open');
  check(!preview.hidden, 'preview available outside the prompt radius');
  preview.click();
  await waitFor(() => fullPhoto('MB0905'), 'footer opens original full-size photo');
  doc.querySelector('#lightboxClose').click();
  await waitFor(() => noCard() && locked('MB0905'), 'closing photo keeps out-of-range lock');
  select('filter','package');
  select('radius','45 px');
  await waitFor(() => card('MB0905') && locked('MB0905'), 'manual lock overrides automatic filter');
  action('collect').click();
  await waitFor(() => automatic() && card('LP0910'), 'locked pickup returns to automatic');
  check(map.collectedIds().join() === 'MB0905', 'collect only the locked point');
  if (marker('MB0905')) check(!rightClick(marker('MB0905')), 'cannot lock a collected marker');
  action('undo').click();
  await waitFor(() => automatic() && card('LP0910') && !map.collectedIds().length, 'undo does not relock');
  select('filter','selected');
  check(rightClick(marker('MB0905')), 'relock after undo');
  await waitFor(() => locked('MB0905') && card('MB0905'), 'relocked after undo');
  document.querySelector('#sc-unlock').click();
  await waitFor(() => automatic() && card('LP0910'), 'outer cancel button');
  rightClick(marker('LP0910'));
  await waitFor(() => locked('LP0910') && card('LP0910'), 'lock before hiding');
  toggle();
  // Simulate a collect command racing the original sidebar's click.
  action('collect').click();
  await waitFor(() => automatic() && card('MB0905'), 'hidden package unlocks and is excluded');
  check(map.collectedIds().length === 0, 'a hidden point must not be saved');
  toggle();
  await waitFor(() => automatic() && card('LP0910'), 'package visible again');

  rightClick(marker('LP0910'));
  await waitFor(() => locked('LP0910') && card('LP0910'), 'lock before opening details');
  marker('LP0910').click();
  await waitFor(() => doc.querySelector('#detailPanel.active #btnCollect') && noCard(), 'original detail takes priority');
  map.closeDetailPanel();
  await waitFor(() => locked('LP0910') && card('LP0910'), 'closing untouched detail keeps lock');
  action('detail').click();
  await waitFor(() => doc.querySelector('#detailPanel.active #btnCollect') && noCard(), 'locked detail button');
  const box = doc.querySelector('#btnCollect');
  box.click();
  await waitFor(() => map.collectedIds().includes('LP0910'), 'original detail collects');
  check(action('undo').disabled, 'local undo must not touch an original UI edit');
  box.click();
  map.closeDetailPanel();
  await waitFor(() => automatic() && card('LP0910'), 'original collection releases the lock after undo');
  check(map.collectedIds().length === 0, 'detail progress round trip');

  map.IndoorMap.open(map.INDOOR.scenes[0].id);
  await waitFor(() => map.IndoorMap.current() && noOverlay(), 'suspend indoors');
  action('center').click();
  await delay(550);
  check(map.IndoorMap.current() && noOverlay(), 'remain indoors during tracking');
  map.IndoorMap.close();
  await waitFor(() => card('LP0910'), 'resume on surface');

  map.setProvisionalView(true);
  await waitFor(() => doc.querySelector('#showProvisional').checked && noOverlay(), 'suspend unverified view');
  map.setProvisionalView(false);
  await waitFor(() => card('LP0910'), 'resume verified view');
  check(map.collectedIds().length === 0, 'test profile restored');
  window.flowResult = 'passed';
})().catch(error => { window.flowResult = 'failed ' + error.message; });
