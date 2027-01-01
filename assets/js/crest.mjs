/**
 * Bodymath — Crest. Self-contained Canvas 2D animation. No dependencies.
 * <canvas id="crest" aria-hidden="true" style="display:block;width:100%;aspect-ratio:428/82"></canvas>
 * import {mountCrest} from './crest.mjs'
 * const control = mountCrest(document.getElementById('crest'))
 * control.replay() // optional, for an intentional replay
 * control.destroy() // when leaving the page
 */
const W=428, H=82;
export const duration = 1.9;
const LEFT = 36, END = 277.75, MID = 214, BASE = 57.5;
const START = 0.16, UP = 0.54, DOWN = 0.85;
const COAST = duration - START - UP - DOWN;
const clamp01 = x => Math.max(0, Math.min(1, x));
function flow(t, start, stop, ease = 1) {
  const q = clamp01((t-start)/(stop-start));
  const cubic = q*q*(3-2*q);
  const quintic = q*q*q*(10+q*(-15+q*6));
  return cubic + (quintic-cubic)*ease;
}
const bell = z => Math.exp(-0.5*z*z);
// Measure distance along the finished bell at quarter-pixel intervals.
// Using arc length limits the speed change on the slopes. The first few pixels
// of the left tail are almost flat while the curve rises.
const steps = (END - LEFT) * 4;
const arc = new Float64Array(steps+1);
function riseAt(x) { return 41.5 * bell((x-MID)/62); }
for (let i=1; i<=steps; i++) {
  const x = LEFT + i/4;
  arc[i] = arc[i-1] + Math.hypot(.25, riseAt(x) - riseAt(x-.25));
}
const speed = arc[steps] / (COAST + .5*(UP+DOWN));

// Integral of smoothstep, so velocity and acceleration both reach zero at rest.
function area(u) { return u*u*u * (1 - .5*u); }
function markerAt(t) {
  if (t <= START) return LEFT;
  if (t >= duration) return END;
  const offset=t-START;
  let distance;
  if(offset < UP) distance = speed * UP * area(offset/UP);
  else if(offset <= UP+COAST) distance = speed * (offset-.5*UP);
  else distance = arc[steps] - speed * DOWN * area((duration-t)/DOWN);

  let a=0, b=steps;
  while(b-a>1){
    const mid=(a+b)>>1;
    if(arc[mid]<distance) a=mid;
    else b=mid;
  }
  return LEFT + (a + (distance-arc[a])/(arc[b]-arc[a]))/4;
}

// YOU: a round point on the curve, its line down to the baseline and the word under it, as on "Where Do You Rank?" (Tony, 1 Jan 2027).
const YOU = '#644cb2', FONT = '16px "VT323 Native", "VT323", monospace';
function point(c,x,y) {
  c.beginPath();c.arc(x,y,4.8,0,2*Math.PI);
  c.strokeStyle='#e8eaf6';c.lineWidth=3;c.stroke();
  c.fillStyle=YOU;c.fill();
}

// Time in seconds. Use paintFrame(ctx, duration) to render the resting artwork.
export function paintFrame(c,t,w=c.canvas.width,h=c.canvas.height) {
  c.save();
  c.setTransform(w/W,0,0,h/H,0,0);
  c.clearRect(0,0,W,H);
  const left=LEFT, right=392, mid=MID, base=BASE;
  const enter=flow(t,0,.355);
  if(enter<=0){c.restore();return;}
  // Lift the entire curve while the first part of the sweep eases in.
  const height=41.5*flow(t,0,.78);
  const y=x=>base-height*bell((x-mid)/62);
  const accent='#836bce', quiet='#b8aceb';
  const x1=markerAt(t);
  const dotOpacity=flow(t,.105,.555);
  c.lineJoin='round';c.lineCap='round';
  function line(a,b,u,v,stroke,w) {
    c.beginPath();c.moveTo(a,b);c.lineTo(u,v);
    c.lineWidth=w;c.strokeStyle=stroke;c.stroke();
  }
  function profile(a,b) {
    c.beginPath();c.moveTo(a,y(a));
    for(let x=Math.floor(a)+1;x<b;x++) c.lineTo(x,y(x));
    c.lineTo(b,y(b));
  }
  function wash(a,b,top,bottom) {
    if(b<=a) return;
    const colour=c.createLinearGradient(0,14,0,base);
    colour.addColorStop(0,top);colour.addColorStop(1,bottom);
    profile(a,b);c.lineTo(b,base);c.lineTo(a,base);c.closePath();
    c.fillStyle=colour;c.fill();
  }
  function curve(a,b,stroke,w) {
    if(b<=a) return;
    profile(a,b);c.strokeStyle=stroke;c.lineWidth=w;c.stroke();
  }
  // The dot lattice stays fixed while the contour reveals it, so no rows stack.
  function dots(spacing,size,colour,low,high) {
    c.fillStyle=colour;
    for(let dx=0; dx<174; dx+=spacing) {
      for(let side=dx?-1:1;side<=1;side+=2) {
        const x=mid+side*dx;
        const top=y(x);
        const inside=flow(x1-x,-3,3,0);
        const opacity=enter*(low+(high-low)*inside);
        for(let row=base-spacing*.62;row>top+1;row-=spacing) {
          c.globalAlpha=opacity*flow(row-top,1,3.7,0);
          c.fillRect(x-size/2,row-size/2,size,size);
        }
      }
    }
  }
  c.globalAlpha=enter;
  wash(left,right,'rgba(171,148,243,.09)','rgba(171,148,243,.01)');
  wash(left,x1,'rgba(160,131,241,.185)','rgba(160,131,241,.012)');
  dots(5.1,2.05,'#8c73df',.195,.48);
  c.globalAlpha=enter;
  curve(left,right,quiet,1.5);
  curve(left,x1,accent,1.86);
  c.globalAlpha=flow(t,.76,1.78);
  c.lineCap='butt';
  line(x1,base+.75,x1,y(x1),YOU,1.5);
  c.font=FONT;c.textAlign='center';c.fillStyle=YOU;
  c.fillText('YOU',x1,base+16);
  c.globalAlpha=dotOpacity;
  point(c,x1,y(x1));
  c.restore();
}

/**
 * Attach to a dedicated transparent canvas with CSS aspect-ratio 428 / 82.
 * Plays once and stays still. Call destroy() when removing the canvas.
 */
export function mountCrest(canvas, { autoplay = true, onFrame = null } = {}) {
  const ctx = canvas.getContext('2d');
  const priorOpacity = canvas.style.opacity;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let clock = 0, fade = 1, rate = 1, frameId = 0, last = null;
  let state = 'paused', dead = false;

  function render() {
    paintFrame(ctx, clock);
    canvas.style.opacity = fade === 1 ? priorOpacity : String(fade);
    if (onFrame) onFrame(clock, state);
  }
  function stop() {
    cancelAnimationFrame(frameId);
    frameId = 0;
    last = null;
  }
  function request() {
    if (!dead && !frameId && !document.hidden && state !== 'paused')
      frameId = requestAnimationFrame(tick);
  }
  function tick(now) {
    frameId = 0;
    // Use the display clock. If a browser stalls, continue without skipping ahead.
    const dt = last == null ? 0 : Math.min(1 / 24, Math.max(0, (now - last) / 1000));
    last = now;
    if (state === 'reset') {
      resetTime += dt;
      fade = 1 - flow(resetTime, 0, 0.235, 0);
      if (resetTime >= 0.235) {
        clock = 0;
        state = 'playing';
        fade = 1;
      }
    } else if (state === 'playing') {
      clock = Math.min(duration, clock + dt * rate);
      if (clock >= duration) state = 'paused';
    }
    render();
    request();
  }
  let resetTime = 0;
  function replay() {
    if (dead || state === 'reset') return;
    stop();
    resetTime = 0;
    state = clock > 0.05 ? 'reset' : 'playing';
    if (state === 'playing') clock = 0;
    request();
  }
  function play() {
    if (dead || state !== 'paused') return;
    if (clock >= duration) return replay();
    last = null;
    state = 'playing';
    request();
  }
  function seek(seconds) {
    if (dead) return;
    stop();
    state = 'paused';
    clock = clamp01(seconds / duration) * duration;
    fade = 1;
    render();
  }
  function pause() { seek(clock); }
  function setRate(value) {
    if (Number.isFinite(value) && value > 0) rate = value;
  }
  function visibility() {
    if (document.hidden) stop();
    else request();
  }
  function preference() {
    if (media.matches) seek(duration);
  }
  function resize() {
    const width = canvas.getBoundingClientRect().width;
    if (width <= 0) return;
    const scale = Math.min(4, Math.max(3, width / W * (window.devicePixelRatio || 1)));
    const w = Math.round(W * scale), h = Math.round(H * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      render();
    }
  }
  function destroy() {
    dead = true;
    stop();
    observer.disconnect();
    canvas.style.opacity = priorOpacity;
    document.removeEventListener('visibilitychange', visibility);
    media.removeEventListener('change', preference);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  media.addEventListener('change', preference);
  document.addEventListener('visibilitychange', visibility);
  resize();
  render();
  // Drawn before its font is here (straight from another page), the word is drawn again once it is.
  if (document.fonts && !document.fonts.check(FONT)) document.fonts.load(FONT).then(() => { if (!dead) render(); }, () => {});
  if (media.matches) seek(duration);
  else if (autoplay) play();
  return { play, pause, seek, replay, setRate, destroy };
}
