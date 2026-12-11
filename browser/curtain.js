// The target and character share one coordinate system inside the page.
function playCurtain(message, actor) {
  const host = document.createElement('div');
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;overflow:hidden!important;';
  const shadow = host.attachShadow({mode:'closed'});
  shadow.innerHTML = `<style>
    .stage{position:absolute;inset:0;color:#fffaf0;background:rgba(16,38,32,.86);font:600 20px/1.4 system-ui;text-align:center}
    .switch,.walker{position:absolute;top:45%;width:64px;height:64px;margin-top:-32px}
    .switch{left:55%;width:42px;height:42px;margin:-21px;background:#ffbf75;color:#182d27;border-radius:15px;display:grid;place-items:center;font:32px/1 system-ui}
    .walker{left:calc(55% + 14px);width:80px;height:80px;margin-top:-40px}
    .walker svg{display:block;width:100%;height:100%}
    p{position:absolute;top:calc(45% + 42px);inset-inline:12px;margin:0}
    small{display:block;font-size:14px;font-weight:400;color:#d5e1d4;margin-top:4px}
  </style><div class="stage"><span class="switch" aria-hidden="true">×</span><div class="walker">
    ${ACTORS[actor]}</div>
    <p role="status"><span></span><small>${actor} · Closing this tab.</small></p></div>`;
  shadow.querySelector('p span').textContent = message;
  (document.fullscreenElement || document.documentElement).append(host);
  const stage = shadow.querySelector('.stage'), walker = shadow.querySelector('.walker');
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const walk = reduced ? 0 : 1650, hold = 2400, press = 480;
  const travel = stage.clientWidth - walker.offsetLeft + 4;
  if (walk) {
    walker.animate([{transform:'translateX('+travel+'px)'},{transform:'translateX(0)'}], {duration:walk,easing:'linear'});
    shadow.querySelectorAll('.leg').forEach((leg,i) => {
      leg.animate([{transform:'translateX(-4px)'},{transform:'translateX(4px)'}],
        {duration:walk/12,iterations:12,direction:i?'alternate-reverse':'alternate'});
    });
    walker.querySelector('svg').animate([{transform:'translateY(0)'},{transform:'translateY(-3px)'}],
      {duration:walk/12,iterations:12,direction:'alternate'});
  }
  shadow.querySelector('p').animate([{opacity:0},{opacity:1}], {duration:reduced?1:160,delay:walk,fill:'backwards'});
  shadow.querySelector('.arm').animate([{transform:'translateX(0)'},{transform:'translateX(-12px)'}],
    {duration:press/2,delay:walk+hold,fill:'forwards'});
  const push = shadow.querySelector('.switch').animate([{transform:'scale(1)'},{transform:'scale(.82)',background:'#d78d42'}],
    {duration:press/2,delay:walk+hold+press/2,fill:'forwards'});
  return {finished:push.finished,remove:()=>host.remove()};
}
