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
(() => {
  'use strict';
  const key = 'sp_reading_size';
  const sizes = ['auto', '70', '85', '100', '115', '130', '150'];
  const labels = {
    zh: ['字体大小', '自动适配', '紧凑', '小号', '标准', '较大', '大号', '特大'],
    'zh-TW': ['字體大小', '自動調整', '精簡', '小號', '標準', '較大', '大號', '特大'],
    en: ['Text size', 'Automatic', 'Compact', 'Small', 'Standard', 'Medium', 'Large', 'Extra large'],
    ja: ['文字サイズ', '自動調整', 'コンパクト', '小さめ', '標準', 'やや大きめ', '大', '特大'],
    ko: ['글자 크기', '자동 조절', '아주 작게', '작게', '기본', '약간 크게', '크게', '아주 크게']
  };
  const row = document.createElement('div');
  row.className = 'setting-item reading-setting';
  row.innerHTML = '<label class="setting-label" for="readingSize"></label><select class="atlas-select" id="readingSize"></select>';
  document.querySelector('.settings-body').prepend(row);
  const select = row.querySelector('select');

  const saved = SilverMap.storage.get(key);
  let current = sizes.includes(saved) ? saved : 'auto';
  function translate() {
    const [title, auto, ...names] = labels[L10n.lang] || labels.en;
    row.querySelector('label').textContent = title;
    select.replaceChildren(...sizes.map((value, i) =>
      new Option(i ? `${names[i - 1]} · ${value}%` : auto, value)));
    select.value = current;
  }
  function apply() {
    const root = document.documentElement;
    if (current === 'auto') root.style.removeProperty('--manual-reading-scale');
    else root.style.setProperty('--manual-reading-scale', Number(current) / 100);
  }
  select.addEventListener('change', () => {
    current = select.value;
    SilverMap.storage.set(key, current);
    apply();
  });
  document.addEventListener('sp:langchange', translate);
  translate();
  apply();
})();
