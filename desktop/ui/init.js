// Bootstrap only the isolated demo or an explicitly supplied first-run desktop profile.
(function (demo, seed) {
  if (window !== window.top || location.pathname !== '/desktop.html') return;
  if (!demo) {
    const items = Object.entries(seed).filter(([name]) => /^(game_map_|sp_|silver_follow_zoom$)/.test(name));
    if (items.length && !localStorage.length) {
      try {
        for (const [name, value] of items) localStorage.setItem(name, value);
        if (items.some(([name, value]) => localStorage.getItem(name) !== value)) throw new Error();
        window.ipc.postMessage(JSON.stringify({type:'seeded'}));
      } catch {
        window.ipc.postMessage(JSON.stringify({type:'error', message:'旧版存档未完整导入，请保留原目录并核对进度'}));
      }
    }
    return;
  }

  localStorage.setItem('sp_lang', 'zh');
  localStorage.setItem('sp_player_language_confirmed', '1');
  localStorage.setItem('sp_intro_seen_ver', 'v1');
  sessionStorage.setItem('sp_intro_seen', '1');
  localStorage.setItem('game_map_item_visibility', JSON.stringify({items:{explore_LostPackage:true, MailBox:true}}));
  localStorage.setItem('sp_free_notice_seen', '1');
  localStorage.setItem('sp_offline_import_seen', '1');
  localStorage.setItem('sp_music', '0');
  localStorage.setItem('game_map_first_hint_seen', '1');
})
