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
 
window.bindCollectionInput = function ({ resolve, activate, enabled, restartTimer }) {
  const marker = event => event.target.closest?.('.custom-marker[data-point]:not(.marker-exit-copy), .id-pin[data-point]');
  const touches = new Set();
  let press = null;
  let blockedUntil = 0;

  function cancelHold() {
    if (!press) return;
    clearTimeout(press.timer);
    press.node.classList.remove('field-holding');
    press = null;
  }

  window.addEventListener('pointerdown', event => {
    if (event.isPrimary || !touches.size) blockedUntil = 0;
    if (event.pointerType === 'touch') {
      touches.add(event.pointerId);
      if (touches.size > 1) {
        cancelHold();
        return;
      }
    }
    const node = marker(event);
    if (!node || !enabled()) return;
     
    restartTimer();
    if (event.pointerType !== 'touch') return;
    const { pointerId, clientX, clientY } = event;
    node.classList.add('field-holding');
    const timer = setTimeout(() => {
      cancelHold();
      if (!node.isConnected || !enabled()) return;
      const data = resolve(node);
      if (!data) return;
       
       
      blockedUntil = Infinity;
      activate(data);
    }, 500);
    press = { node, pointerId, clientX, clientY, timer };
  }, true);

  window.addEventListener('pointermove', event => {
    if (!press || press.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 4) cancelHold();
  }, true);

  function release(event) {
    if (event.pointerId === press?.pointerId) cancelHold();
    if (touches.delete(event.pointerId) && !touches.size && blockedUntil) {
      blockedUntil = performance.now() + 750;
    }
  }
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener('blur', () => {
    touches.clear();
    cancelHold();
    blockedUntil = 0;
  });
  window.addEventListener('click', event => {
    if (event.detail && performance.now() < blockedUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      blockedUntil = 0;
    }
  }, true);
  window.addEventListener('contextmenu', event => {
    if (press || performance.now() < blockedUntil) event.preventDefault();
  }, true);

   
  window.addEventListener('mousedown', event => {
    if (event.button === 1 && marker(event) && enabled()) event.preventDefault();
  }, true);
  window.addEventListener('auxclick', event => {
    if (event.button !== 1 || !enabled()) return;
    const node = marker(event);
    if (!node) return;
    event.preventDefault();
    const data = resolve(node);
    if (data) activate(data);
  }, true);
};
