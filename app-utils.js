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
 
window.SilverMap = (() => {
  function safeStorage(name) {
    const memory = new Map();
    let available = true;
    return {
      get(key, fallback = null) {
        if (available) try { return window[name].getItem(key) ?? fallback; } catch { available = false; }
        return memory.get(key) ?? fallback;
      },
      set(key, value) {
        memory.set(key, String(value));
        if (available) try { window[name].setItem(key, value); return true; } catch { available = false; }
        return false;
      },
      remove(key) { memory.delete(key); if (available) try { window[name].removeItem(key); } catch { available = false; } }
    };
  }
  let playing;
  function playIntro(src, label, {firstConfirmation = false} = {}) {
    if (playing) return playing;
    if (!firstConfirmation && matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
    playing = new Promise(resolve => {
      const layer = document.createElement('div'); layer.className = 'intro-layer';
      layer.innerHTML = '<video class="intro-video" muted playsinline webkit-playsinline x5-playsinline x5-video-player-type="h5-page" disablepictureinpicture disableremoteplayback></video><button type="button" class="intro-skip"></button>';
      const video = layer.firstElementChild, skip = layer.lastElementChild;
      const oldFocus = document.activeElement;
      skip.textContent = label;
      let closed = false, timer, lastTime = 0;
      const finish = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        video.ontimeupdate = video.onplaying = video.onended = video.onerror = null;
        video.pause();
        layer.classList.remove('show');
        setTimeout(() => {
          video.removeAttribute('src');
          video.load();
          layer.remove();
          playing = null;
          if (oldFocus?.isConnected) oldFocus.focus({preventScroll:true});
          resolve();
        }, 320);
      };

      const timeout = location.protocol === 'file:' ? 5000 : 10000;
      timer = setTimeout(finish, timeout);
      video.ontimeupdate = () => {
        if (video.currentTime <= lastTime) return;
        lastTime = video.currentTime;
        clearTimeout(timer);
        timer = setTimeout(finish, timeout);
      };
      skip.onclick = finish; video.onended = video.onerror = finish;
      video.onplaying = () => video.classList.add('ready');
      document.body.append(layer); layer.getBoundingClientRect(); layer.classList.add('show'); skip.focus();
      video.muted = true;
      video.src = src;

      try { video.play()?.catch(finish); } catch { finish(); }
    });
    return playing;
  }
  function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        const ok = document.execCommand('copy');
        ok ? resolve() : reject(new Error('execCommand copy 被拒绝'));
      } catch (e) {
        reject(e);
      } finally {
        document.body.removeChild(ta);
      }
    });
  }


  const escapeHTML = s => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return {storage:safeStorage('localStorage'), session:safeStorage('sessionStorage'), copyToClipboard, escapeHTML, playIntro};
})();
