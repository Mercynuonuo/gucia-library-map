// Exercise only the offscreen preview. Synthetic DOM events don't have OS pointer capture.
window.miniTest = (() => {
  const q = s => document.querySelector(s);
  const surface = q('#surface');
  const send = (el,name,x,y) => el.dispatchEvent(new PointerEvent(name,
    {bubbles:true,pointerId:5,clientX:x,clientY:y,button:0}));
  surface.setPointerCapture = () => {};
  function drag(el,dx,dy) {
    const r = el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
    send(el,'pointerdown',x,y);
    send(el,'pointermove',x+dx,y+dy);
    send(el,'pointerup',x+dx,y+dy);
  }
  drag(surface,-innerWidth,-innerHeight);
  if (!q('#save').disabled) return 'capture area was not protected';
  q('#reset').click();
  if (q('#save').disabled) return 'default placement invalid';
  drag(surface,-innerWidth*.28,-innerHeight*.28);
  const w = surface.clientWidth;
  drag(q('#grip'),42,24);
  if (surface.clientWidth<=w) return 'resize grip failed';
  const resized = surface.clientWidth;
  surface.dispatchEvent(new WheelEvent('wheel',{deltaY:-120}));
  if (surface.clientWidth<=resized) return 'wheel zoom failed';
  q('#opacity').value = '72';
  q('#opacity').dispatchEvent(new Event('input'));
  q('#zoom').value = 'wide';
  q('#zoom').dispatchEvent(new Event('change'));
  return !q('#save').disabled && surface.style.opacity==='0.72';
})();
