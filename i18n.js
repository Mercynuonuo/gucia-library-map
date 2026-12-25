/*!
Copyright (c) 2026 Hyperlayer
SPDX-License-Identifier: MulanPSL-1.0
Gucia Library is licensed under the Mulan PSL v1.
You can use this software according to the terms and conditions of the Mulan PSL v1.
You may obtain a copy of Mulan PSL v1 at:
    http://license.coscl.org.cn/MulanPSL
THIS SOFTWARE IS PROVIDED ON AN "AS IS" BASIS, WITHOUT WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO NON-INFRINGEMENT, MERCHANTABILITY OR FIT FOR A PARTICULAR PURPOSE.
See the Mulan PSL v1 for more details.
*/


(function () {
  'use strict';

  var LANGS = [
    { code: 'zh', label: '简体中文' },
    { code: 'zh-TW', label: '繁體中文' },
    { code: 'en', label: 'English' },
    { code: 'ja', label: '日本語' },
    { code: 'ko', label: '한국어' }
  ];
  var STORE = 'sp_lang';
  var D = window.I18N || { zh: {} };

  function detect() {
    var saved = null;
    saved = SilverMap.storage.get(STORE);
    if (saved && D[saved]) return saved;
    var n = (navigator.language || 'zh').toLowerCase();
    if (n.indexOf('ja') === 0) return 'ja';
    if (n.indexOf('ko') === 0) return 'ko';
    if (n.indexOf('en') === 0) return 'en';
     
    if (/^zh-(tw|hk|mo|hant)/.test(n)) return 'zh-TW';
    return 'zh';
  }

  var lang = detect();

   
  var zhMap = { region: {}, cat: {}, reward: {}, rewardNote: {}, markerNote: new Map(), item: {}, title: {} };
  Object.keys(D.zh || {}).forEach(function (k) {
    var v = D.zh[k];
    if (!v) return;
    if (k.indexOf('region.') === 0) zhMap.region[v] = k;
    else if (k.indexOf('cat.') === 0) zhMap.cat[v] = k;
    else if (k.indexOf('reward.') === 0) zhMap.reward[v] = k;
    else if (k.indexOf('rewardNote.') === 0) zhMap.rewardNote[v] = k;
    else if (k.indexOf('markerNote.') === 0) zhMap.markerNote.set(v, k);
    else if (k.indexOf('item.') === 0) zhMap.item[v] = k;
    else if (k.indexOf('title.') === 0) zhMap.title[v] = k;
  });

  function t(key, vars) {
    if (!key) return '';
    var s = (D[lang] && D[lang][key]) || (D.zh && D.zh[key]) || key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), vars[k]);
      });
    }
    return s;
  }

  function has(key) {
    return !!(D[lang] && D[lang][key]) || !!(D.zh && D.zh[key]);
  }

   
  function regionKey(zhName) {
    return zhMap.region[zhName] || null;
  }

  function regionName(zhName) {
    if (!zhName) return '';
    var k = regionKey(zhName);
    if (k) return t(k);
    var suffix = D.zh['ui.indoorSuffix'];
    if (suffix && zhName.endsWith(suffix)) {
      var area = regionKey(zhName.slice(0, -suffix.length));
      if (area) return t(area) + (/^(en|ko)$/.test(lang) ? ' ' : '') + t('ui.indoorSuffix');
    }
    return zhName === D.zh['ui.unknownRegion'] ? t('ui.unknownRegion') : zhName;
  }

  function catLabel(cat) {
    if (!cat) return '';
    var k = zhMap.cat[cat.name];
    return k ? t(k) : cat.name;
  }

  function itemLabel(item) {
    if (!item) return '';
    var k = 'item.' + item.id;
    return has(k) ? t(k) : item.name;
  }

   
   
  function rewardLabel(zhName) {
    if (!zhName) return '';
    var k = zhMap.reward[zhName];
    if (k) return t(k);
    k = zhMap.item && zhMap.item[zhName];
    if (k) return t(k);
     
    k = zhMap.title && zhMap.title[zhName];
    if (k) return t(k);
    return zhName;
  }

  function markerName(data) {
    if (!data) return '';
     
    if (data.title) {
      var tk = 'title.' + data.id;
      if (!has(tk)) tk = zhMap.title[data.title];
      return tk ? t(tk) : data.title;
    }
     
    if ((data.itemId==='catalog_book' || data.itemId==='catalog_scraps') && data.rewards?.[0]?.name) {
      return rewardLabel(data.rewards[0].name);
    }
    var raw = data.name || '';
    var p = raw.lastIndexOf('-');
    if (p < 0) return has('item.' + data.itemId) ? t('item.' + data.itemId) : raw;
    var regionZh = raw.slice(p + 1).trim();
    var k = 'item.' + data.itemId;
    var itemPart = has(k) ? t(k) : raw.slice(0, p);
    return itemPart + '-' + regionName(regionZh);
  }

   
  function applyStatic(root) {
    var scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.title = t(el.getAttribute('data-i18n-title'));
      if (el.matches('button')) el.setAttribute('aria-label', el.title);
    });
    scope.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
      el.placeholder = t(el.getAttribute('data-i18n-ph'));
    });
  }

  function setLang(code) {
    if (!D[code]) return;
    lang = code;
    SilverMap.storage.set(STORE, code);
    document.documentElement.lang = code === 'zh' ? 'zh-CN' : code;
    applyStatic();
    var sel = document.getElementById('langSelect');
    if (sel && sel.value !== code) sel.value = code;    
    document.dispatchEvent(new CustomEvent('sp:langchange', { detail: { lang: code } }));
  }

   
  window.L10n = {
    LANGS: LANGS,
    get lang() { return lang; },
    t: t,
    has: has,
    setLang: setLang,
    applyStatic: applyStatic,
    regionKey: regionKey,
    regionName: regionName,
    catLabel: catLabel,
    itemLabel: itemLabel,
    rewardLabel: rewardLabel,
    rewardNote: function (note) { return zhMap.rewardNote[note] ? t(zhMap.rewardNote[note]) : note; },
    markerNote: function (note) { return zhMap.markerNote.has(note) ? t(zhMap.markerNote.get(note)) : note; },
    markerName: markerName
  };

   
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  document.addEventListener('DOMContentLoaded', function () {
    applyStatic();

     
    var sel = document.getElementById('langSelect');
    if (sel) {
      sel.innerHTML = LANGS.map(function (l) {
        return '<option value="' + l.code + '">' + l.label + '</option>';
      }).join('');
      sel.value = lang;
      sel.addEventListener('change', function () { setLang(sel.value); });
    }
  });
})();
