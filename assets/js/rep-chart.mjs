// Bodymath 1RM result graph only. One-based rep counts. No dependencies.
// Tony's approved renderer (Dec 2026), as delivered. Two changes: with bare: true the night panel behind it is left to the page, so the sky can
// pass there (sky.js), and the font is "VT323 Native", the original VT323 (plain "VT323" on this site is a
// smaller copy, see fonts.css). Its look and its timing are approved: don't edit them here. orm-result.mjs puts it on the page.
// Input values come from the host's calculations in the current display unit.
export const durationMs = 1400;
export const width = 368, height = 281, scale = 3;
const ink='#201f37', lav='#bbb2f4', edge='#9286da', low='#c9c8e5', cyan='#80ebfa', snow='#fcfbff';
const glyphs={
'0':[14,17,17,17,17,17,17,17,14],
  '1':[4,12,20,4,4,4,4,4,31],
  '2':[14,17,1,1,2,4,8,16,31],
  '3':[30,1,1,2,6,1,1,17,14],
  '4':[2,6,10,18,18,31,2,2,2],
  '5':[31,16,16,30,1,1,1,17,14],
  '6':[6,8,16,16,30,17,17,17,14],
  '7':[31,1,1,2,4,4,8,8,8],
  '8':[14,17,17,17,14,17,17,17,14],
  '9':[14,17,17,17,15,1,1,2,12],
  '.':[0,0,0,0,0,0,0,0,1],
  ',':[0,0,0,0,0,0,0,0,1,2]};

export function repAt(clientX, clientY, rect, clampDrag = false) {
  const x = (clientX-rect.left)*width/rect.width + 16;
  const y = (clientY-rect.top)*height/rect.height + 74;
  if (!clampDrag && (x<77 || x>365 || y<196 || y>335)) return null;
  return Math.max(1, Math.min(12, Math.floor((x-77)/24)+1));
}

export function drawFrame(canvas, options, elapsedMs = durationMs) {
  const { values: arr, enteredReps: r, selectedReps = 1, unit = 'lb', shuffle = 0 } = options;
  if (!Array.isArray(arr) || arr.length !== 12 || !arr.every(Number.isFinite) || arr[0] <= 0)
    throw new TypeError('Supply 12 finite display weights and a positive 1RM');
  for (const rep of [selectedReps, r]) {
    if (!Number.isInteger(rep) || rep<1 || rep>12) throw new RangeError('Reps must be 1 through 12');
  }
  const sel=selectedReps-1, n=arr[sel], score=options.scoreText ?? String(n);
  if (!/^[0-9.,]+$/.test(score)) throw new TypeError('Use numeric score text without a unit');
  const t=Math.max(0, Math.min(durationMs,elapsedMs))/1000;
  const est='Estimated '+selectedReps+'-rep max';
  if (canvas.width!==width*scale) canvas.width=width*scale;
  if (canvas.height!==height*scale) canvas.height=height*scale;
  const c=canvas.getContext('2d');
  c.save();
  // Keep the approved sheet's coordinate system. The graph starts at (16,74).
  c.setTransform(scale,0,0,scale,-16*scale,-74*scale);
  c.clearRect(16,74,width,height);
  function box(x,y,w,h,rad,b,stroke,th=1){
    c.beginPath();
    c.roundRect(x,y,w,h,rad);
    if(b){
      c.fillStyle=b;
      c.fill()
    }if(stroke){
      c.strokeStyle=stroke;
      c.lineWidth=th;
      c.stroke()
    }
  }
  function text(t,x,y,s,color=ink,a='left',max=390){
    c.font=s+'px "VT323 Native",monospace';
    c.fillStyle=color;
    c.textBaseline='middle';
    c.textAlign=a;
    c.fillText(t,x,y,max);
    return c.measureText(t).width
  }
  function line(x,y,u,v,color,t=1){
    c.lineWidth=t;
    c.strokeStyle=color;
    c.lineCap='round';
    c.beginPath();
    c.moveTo(x,y);
    c.lineTo(u,v);
    c.stroke()
  }
  function star(x,y,size,b,tip){
    const m=size/7;
    let px=(i,j,a,h,clr)=>box(x+(i-3.5)*m,y+(j-3.5)*m,a*m,h*m,0,clr);
    px(3,0,1,7,b);
    px(0,3,7,1,b);
    px(2,2,3,3,b);
    if(tip){
      px(3,0,1,1,tip);
      px(3,6,1,1,tip);
      px(0,3,1,1,tip);
      px(6,3,1,1,tip)
    }
  }
  const clamp=x=>Math.max(0,Math.min(1,x));
  function smooth(x){
    x=clamp(x);
    return x*x*(3-2*x)
  }
  function ramp(start,duration){
    return smooth((t-start)/duration)
  }
  const rows=13,pitch=7,h=5,ww=12,baseY=292;
  const {lower,upper,step}=weightScale(arr);
  const levels=arr.map(value=>Math.max(1,Math.min(rows,Math.round(rows*(value-lower)/(upper-lower)))));
  const totalRows=levels[0];
  // Original Ease Out. Row zero is the bottom. Time is in seconds.
  function lightRow(row,used){
    if (!used) return [0,0];
    const start=.042+.033*row+.54*Math.pow(row/Math.max(1,totalRows-1),2.55);
    const age=t-start;
    if(age<0) return [0,0];
    const v=smooth(age/.026);
    return [v,.67*(1-smooth((age-.012)/.135))*v];
  }
  // Quick Scatter. Visit every cell to preserve the reference random sequence.
  function dots(num,x,y){
    const digits=String(num),z=Math.min(6.8,154/(digits.length*6-1)),unitX=x+digits.length*z*6+1;
    const cells=[], live=[];
    let seed=0x72400+n+shuffle*127;
    function random(){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296
    }
    for(let d=0;d<digits.length;d++){
      glyphs[digits[d]].forEach((mask,a)=>{
        for(let b=0;b<5;b++){
          const used=!!(mask&(1<<(4-b)));
          const p={x:x+(6*d+b+.5)*z,y:y+(a-4)*z,key:random()};
          if(used){
            live.push(p);
            cells.push(p)
          }
        }
      })
    }
    // Give each target bulb a unique slot. Off-grid lights never turn on.
    live.sort((a,b)=>a.key-b.key);
    const last=live.length-1;
    live.forEach((p,i)=>{
      let f=i/Math.max(1,last);
      p.at=.050+.415*f
    });
    const duration=.029,after=.065;
    for(let p of cells){
      const v=smooth((t-p.at)/duration);
      const q=v*(1-smooth((t-p.at-duration)/after))*.17;
      if(v<=0)continue;
      if(q>.003)halo(p.x,p.y,q,'number');
      c.beginPath();
      c.arc(p.x,p.y,z*.395,0,Math.PI*2);
      c.globalAlpha=v;
      c.fillStyle=lightColor(snow,v,q);
      c.fill();
      c.globalAlpha=1
    }
    c.save();
    c.globalAlpha=ramp(.32,.28);
    text(unit,unitX,y+18,33,low);
    c.restore()
  }
  function lightColor(b,level,heat){
    if(level===1&&!heat)return b;
    if(!level)return '#393850';
    const a=[57,56,80],p=parseInt(b.slice(1),16),v=[p>>16,(p>>8)&255,p&255];
    const out=v.map((m,j)=>Math.round(a[j]+(m-a[j])*level+(255-m)*heat*(b===cyan?.30:.62)));
    return 'rgb('+out.join(',')+')'
  }
  function halo(x,y,q,kind){
    if(q<=.003)return;
    const color=kind==='cyan'?'#80ebfa':kind==='number'?'#dfdbff':'#ae9aff';
    const radius=kind==='number'?12:16;
    const gradient=c.createRadialGradient(x,y,0,x,y,radius);
    gradient.addColorStop(0,color+'ad');
    gradient.addColorStop(.45,color+'46');
    gradient.addColorStop(1,color+'00');
    c.save();
    c.globalAlpha=q*.49;
    c.globalCompositeOperation='lighter';
    c.fillStyle=gradient;
    c.fillRect(x-radius,y-radius,2*radius,2*radius);
    c.restore()
  }
  function panel(y,h,col=ink,sh=edge){
    box(16,y+4,368,h,16,sh);
    box(16,y,368,h,16,col)
  }
  function weightScale(arr){
    const high=arr[0],lowVal=arr[11],span=high-lowVal;
    const target=Math.max(1,span*0.42);
    const order=10**Math.floor(Math.log10(target));
    let step=[1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].map(t=>order*t).find(t=>t>=target&&Number.isInteger(t));
    const upper=Math.ceil((high+step*.08)/step)*step;
    const lower=Math.floor((lowVal-step*.36)/step)*step;
    return {
      lower,upper,step
    }
  }
  function chart(bt){
    const start=77,dx=24,end=start+12*dx;
    const yFor=weight=>baseY-(weight-lower)*rows*pitch/(upper-lower);
    const x0=70,x1=367;
    for(let weight=lower;weight<=upper;weight+=step){
      const y=yFor(weight);
      text(weight+' '+unit,62,y,16,low,'right');
      line(x0,y,x1,y,'#48475f',.75)
    }
    for(let j=0;j<12;j++){
      const x=start+dx*(j+.5),active=j===sel,count=levels[j];
      for(let row=0;row<rows;row++){
        const y=baseY-(row+.5)*pitch;
        const used=row<count,cap=row===count-1,high=cap&&(active||j===r-1);
        const [v,q]=lightRow(row,used);
        const tone=high?cyan:cap?'#dcd6ff':'#a89ee9';
        halo(x,y,q,high?'cyan':'bar');
        if(high&&v){
          c.shadowBlur=(13+5*q)*v;
          c.shadowColor=cyan
        }
        box(x-ww/2,y-h/2,ww,h,1.25,lightColor(tone,v,q));
        c.shadowBlur=0;
      }
      if(active)box(x-11,bt+10,22,21,5,cyan);
      text(j+1,x,bt+20,18,active?ink:low,'center')
    }
    text('REPS',(start+end)/2,bt+44,16,low,'center');
  }
  if (!options.bare) panel(74,277,ink,edge);
  text(est,36,101,21,low);
  dots(score,36,156);
  c.save();
  c.globalAlpha=.16+.84*ramp(.10,.29);
  text(Math.round(n/arr[0]*100)+'%',362,145,35,snow,'right');
  text('of 1RM',362,171,19,low,'right');
  star(247,121,10,lav);
  star(273,168,6,cyan);
  star(284,99,5,lav);
  c.restore();
  chart(293);
  c.restore();
  return { levels, lower, upper, step, estimated1RM: arr[0], selectedWeight:n };
}

// Call once after VT323 is ready. Cancel on selection, new results or unmount.
export function play(canvas, options, { reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } = {}) {
  let id=0, start, stopped=false;
  function frame(now){
    if (stopped) return;
    start ??= now;
    const elapsed=now-start;
    drawFrame(canvas,options,elapsed);
    if (elapsed<durationMs) id=requestAnimationFrame(frame);
  }
  drawFrame(canvas,options,reducedMotion ? durationMs : 0);
  if (!reducedMotion) id=requestAnimationFrame(frame);
  return function cancel(){ stopped=true; if(id) cancelAnimationFrame(id); };
}
