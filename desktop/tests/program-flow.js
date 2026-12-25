// Driven by the offline WebView test. All IPC is captured by its test host.
(() => {
  const el = name => document.getElementById('sc-program-' + name);
  const dialog = document.querySelector('#sc-program'), input = el('repo');
  const mirror = 'https://downloads.example.com/companion/latest.json';
  const github = 'example/companion';
  const frame = window.programTestFrame;
  const state = {enabled:true, automatic:true, source:'', sources:[], current:frame.appVersion, progress:0};
  const show = update => desktop.update({...frame, program:{...state, ...update}});
  show({});
  document.querySelector('#sc-settings').click();
  document.querySelector('#sc-open-program').click();
  window.showTestRelease = () => {
    const require = (ok, msg) => { if (!ok) throw new Error(msg); };
    const edit = text => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };
    try {
      require(dialog.open && el('check').disabled && el('install').hidden && el('choices').hidden, 'empty');
      require(!document.querySelector('#atlas').contentDocument.querySelector('#sc-program'), 'isolation');
      edit('not a source');
      el('save').click();
      show({error:'地址无效'});
      require(el('state').textContent === '地址无效' && input.value === 'not a source', 'validation');
      edit(github);
      el('save').click();
      Object.assign(state, {source:github, sources:[github,mirror], available:true,
          latest:{tag:'v0.1.2',notes:'<img src="invalid">',size:54123456}});
      show({});
      require(!el('log').querySelector('img') && el('log').textContent.includes('<img'), 'plain text');
      require(!el('install').hidden && el('auto').checked && el('save').disabled, 'release');
      el('sources').value = mirror;
      el('sources').dispatchEvent(new Event('change'));
      require(input.value === mirror && !el('save').disabled && el('install').hidden &&
        el('log').hidden && el('check').disabled, 'isolate sources');
      el('save').click();
      state.source = mirror;
      show({busy:'check', available:false, latest:null});
      require(el('sources').disabled && input.disabled && !el('cancel').hidden, 'pending');
      el('cancel').click();
      show({busy:'download', progress:67});
      require(!el('progress').hidden && el('progress').value === 67, 'download progress');
      show({busy:'ready',progress:100});
      require(el('cancel').textContent === '取消重启', 'ready');
      state.latest.notes = '• 更新说明可直接在随行地图中阅读。\n• 本次为本地演示，未连接外部发布源。';
      show({});
      document.querySelector('#atlas').contentWindow.applyTheme('parchment');
      require(dialog.scrollWidth <= dialog.clientWidth && document.body.scrollWidth <= innerWidth, 'width');
      return 'passed';
    } catch (error) {
      return String(error);
    }
  };
})();
