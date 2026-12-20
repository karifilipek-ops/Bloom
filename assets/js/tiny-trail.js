// Tiny's Trail: the activity picker on the Fiber Calculator (/fiber-calculator/).
// Ported unchanged from Tony's approved "Tiny's Trail" handoff (component/tiny-trail.mjs, Fiber Calculator v2):
// the pixel art, scene, 74 ms run cadence, 280/370/460 ms trips, easing, drag, keyboard and sky are as supplied.
// Changes for this site, all marked "Bodymath:": a classic script (no modules or build step here), an unset
// start (null) so activity is still chosen on purpose, and the title is the form field's label.
//
// Mount inside an empty element. Indices 0–3 follow the visible order.
// onChange is for user input. setIndex updates from app state without echo.
// Call destroy() on unmount. The host owns form values and calculation logic.
(function(){
"use strict";
function mountTinyTrail(host,{index=1,onChange=()=>{},labelId='',groupId=''}={}){
function validate(n){
 if(n===null)return   // Bodymath: null = nothing picked yet
 if(!Number.isInteger(n)||n<0||n>3)throw new RangeError('Expected an activity index from 0 through 3')
}
validate(index)
if(!host||host.childElementCount)throw new Error('Tiny needs an empty host element')
let disposed=false
const root=document.createElement('div')
root.className='bm-trail'
root.innerHTML=`
<span class="label bm-title">Activity level</span>
<div class="bm-world" aria-hidden="true">
 <canvas class="bm-scene"></canvas>
 <div class="bm-track"><div class="bm-on"></div></div>
 <canvas class="bm-runner" width="27" height="31"></canvas>
</div>
<div class="bm-labels" role="radiogroup" aria-label="Activity level"></div>
<p class="bm-description" aria-live="polite" aria-atomic="true"></p>
`
host.append(root)
const $=selector=>root.querySelector(selector)
// Bodymath: the title labels the radio group, and the group carries the form's field id (validation marks it)
if(labelId){$('.bm-title').id=labelId;$('.bm-labels').removeAttribute('aria-label');$('.bm-labels').setAttribute('aria-labelledby',labelId)}
if(groupId)$('.bm-labels').id=groupId
const choices=['Sedentary','Light','Moderate','High'],names=['Sedentary','Lightly active','Moderately active','Very active'];
const copy=['Mostly sitting, little walking and no workouts.','Some walking or easy exercise 1–3 days a week.','On your feet a lot or exercise 3–5 days a week.','Hard exercise 6–7 days a week or a physical job.'];
const motion=matchMedia('(prefers-reduced-motion: reduce)');
function box(ctx,x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(x,y,w,h)}
function sprite(ctx,rows,pal,x=0,y=0,flip=false){
 rows.forEach((row,j)=>[...row].forEach((z,i)=>{if(pal[z])box(ctx,x+(flip?row.length-1-i:i),y+j,1,1,pal[z])}))
}
const world=$('.bm-world'),runner=$('.bm-runner'),group=$('.bm-labels')
function scene(seconds){
 if(!world.clientWidth||!world.clientHeight)return
 const cvs=$('.bm-scene'),w=Math.round(world.clientWidth/2),h=Math.round(world.clientHeight/2),c=cvs.getContext('2d')
 if(cvs.width!==w)cvs.width=w
 if(cvs.height!==h)cvs.height=h
 const r=(x,y,dx,dy,col)=>box(c,x,y,dx,dy,col)
 const sky=c.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#d6dcff');sky.addColorStop(.85,'#fff5fa');r(0,0,w,h,sky);
 function cloud(x,y){
 const cols=['#e3e5ff','#fafbff','#ffffff']
 for(let j=0;j<3;j++){
 const f=cols[j];r(x+1,y+4-j,23,2,f);r(x+4,y+2-j,16,3,f);r(x+9,y-j,8,3,f);r(x+11,y-1-j,4,2,f);r(x+21,y+3-j,4,2,f);
 }}
 // A new cloud enters only when the previous one has completely cleared the view.
 const drift=(fraction,speed)=>Math.floor((w*fraction+27+seconds*speed/2)%(w+27))-27
 for(const [a,b] of [[.04,8],[.32,15],[.55,10],[.66,18],[.95,13],[.79,5]]){
   c.globalAlpha=.73+.25*Math.cos(seconds*(.92+a*.47)+b*2.7)
   let x=Math.floor(a*w);r(x-1,b,3,1,'#fff');r(x,b-1,1,3,'#fff')
 }
 c.globalAlpha=1
 cloud(drift(.17,1.25),7);cloud(drift(.69,1.25),12);if(w>225)cloud(drift(.49,1.25),4)
 for(let i=0;i<2;i++)for(let x=0;x<w;x+=2){
 const y=Math.floor(h-16+Math.sin(5*x/w*Math.PI+i*3)*4+Math.cos(15*x/w*Math.PI-.4)*1.7+i*6);
 r(x,y,2,h-y,i?'#a4a9dd':'#c2c5ed');r(x,y,2,1,i?'#b4bbe9':'#d8dafa')
 }
 function pine(x,y,k){
 r(x-1,y-4,2,4,'#6c639f')
 for(let i=0;i<k;i++){let d=Math.floor(i*.46)-(i===4||i===8?1:0);r(x-d,y-k-2+i,d*2+1,1,'#7779b7');r(x-d,y-k-2+i,d+1,1,'#8c91ca');if(i%4===1)r(x-d,y-k-2+i,d+1,1,'#b1b5ef')}
 }
 for(let [a,z] of [[.006,13],[.042,8],[.265,6],[.524,8],[.552,5],[.953,9],[.982,15]])pine(Math.round(w*a),h-9,z)
 for(let x=0;x<w;x+=2){r(x,h-9+Math.round(Math.sin(x/8)),2,10,'#939acb');if(x%10===0)r(x,h-10,1,2,'#7b80b8')}
 r(0,h-10,w,3,'#c3d6cc');r(0,h-10,w,1,'#dff5cf')
}

// Tiny V01. Both orientations use the same 15-column grid and palette.
const palette={k:'#0c0909',h:'#511b04',l:'#421307',s:'#f9b575',m:'#e99d60',t:'#232222',p:'#c8b773',P:'#988646',w:'#fff'}
const front=[
 '....kk...kk....',
 '....hh...hh....',
 '.kkkhhkkkhhkkk.',
 '..khhhhhhhhhk..',
 '.khhhhhhhhhhhk.',
 'khhhhkkkkkhhhhk',
 'khhhkssssskhhhk',
 'khhkssssssskhhk',
 'khkssksssksskhk',
 'kllsskssskssllk',
 'kmsssssssssssmk',
 '.kmsssssssssmk.',
 '..kkssssssskk..',
 '...kkkkkkkkk...']
const right=[
 '.....kk...kk...',
 '.....hh...hh...',
 '..kkkhhkkkhhkkk',
 '..khhhhhhhhhhk.',
 '.khhhhhhhhhhhhk',
 'khhhhhkkkkkkkkk',
 'khhhhkssssssssk',
 'khhhksssssssssk',
 'khlkssssksssksk',
 'klksssssksssksk',
 'kmssssssssssssk',
 '.kkmsssssssssmk',
 '...kkssssssskk.',
 '....kkkkkkkk...']
const shirt=[
 '...ktttttttk...',
 '..ktttttttttk..',
 '.ktttttttttttk.',
 '.kkkktttttkkkk.',
 '.kssktttttkssk.',
 '.kssktttttkssk.',
 '.kkkkkkkkkkkkk.']
const runningShirt=[
 '....ktttttttk..',
 '...kttttttttk..',
 '..kttttttttttk.',
 '.kkkkkttttttkk.',
 '.kssskttttttksk',
 '.kssskttttttksk',
 '.kkkkkkkkkkkkk.']
const legs=[
 ['...kPpppppPk...','...kpppPpppk...','...kppkkkppk...','..kkkkkkkkkkk..','..kwwwwkwwwwk..','..kkkkkkkkkkk..'],
 ['...kPpppppPk...','..kppppPppppk..','.kpppkkkpppppk.','.kkkkk..kkkkkk.','kwwwk...kwwwwk.','kkkkk...kkkkkk.'],
 ['....kPppppPk...','....kppPpppk...','....kppppppk...','....kkkkkkk....','....kwwwwwk....','....kkkkkkk....']]
let pose=''
function tiny(frame=0,flip=false,blink=false){
 const key=[frame,flip,blink].join()
 if(pose===key)return
 pose=key
 const head=frame?right:front.slice()
 if(blink){head[8]='khkssssssssskhk';head[9]='kllskkssskksllk'}
 const c=runner.getContext('2d')
 c.clearRect(0,0,27,31)
 sprite(c,[...head,...(frame?runningShirt:shirt),...legs[frame]],palette,6,frame===2?0:1,flip)
}
// Retain the original 280 ms easing curve and 74 ms footfall cadence.
function ease(progress){
 const cubic=(t,a,b)=>3*t*(1-t)*((1-t)*a+t*b)+t*t*t
 let lo=0,hi=1
 for(let j=0;j<15;j++){
  const t=(lo+hi)/2
  if(cubic(t,.32,.3)<progress)lo=t
  else hi=t
 }
 return cubic((lo+hi)/2,.06,1)
}
let selected=index,position=index===null?1.5:index,origin=0,gap=0,raf=0,blinkTimer,drag=null,journey=null   // Bodymath: unset waits at 1.5
const dots=[],buttons=[]
function place(x){
 position=x
 world.style.setProperty('--at',Math.round(origin+gap*x)+'px')
}
function measure(){
 const rect=world.getBoundingClientRect()
 const center=i=>{const b=buttons[i].getBoundingClientRect();return b.left+b.width/2-rect.left-world.clientLeft}
 origin=center(0)
 gap=center(1)-origin
 dots.forEach((dot,i)=>dot.style.left=Math.round(center(i))+'px')
 place(position)
 paintSky()
}
function settle(){
 cancelAnimationFrame(raf)
 clearTimeout(blinkTimer)
 journey=null
 place(selected===null?position:selected)   // Bodymath: unset stays where it is
 tiny()
}
function step(now){
 const {from,start,duration}=journey
 const elapsed=Math.max(0,now-start)
 if(elapsed>=duration){settle();return}
 place(from+(selected-from)*ease(elapsed/duration))
 tiny(1+Math.floor(elapsed/74)%2,selected<from)
 raf=requestAnimationFrame(step)
}
function travel(){
 cancelAnimationFrame(raf)
 clearTimeout(blinkTimer)
 if(selected===null){settle();return}   // Bodymath
 const distance=Math.abs(selected-position)
 if(disposed||!inView||document.hidden||motion.matches||distance<.02){settle();return}
 const duration=distance<1?Math.max(95,280*distance):280+90*(distance-1)
 const start=performance.now()
 journey={from:position,start,duration}
 step(start)
}
function select(i,notify=true){
 const changed=selected!==i
 selected=i
 root.classList.toggle('bm-unset',i===null)   // Bodymath: no fill until a level is picked
 buttons.forEach((button,j)=>{
  button.tabIndex=j===(i===null?0:i)?0:-1
  button.setAttribute('aria-checked',String(j===i))
  dots[j].className='bm-stop'+(j===i?' bm-sel':i!==null&&j<i?' bm-past':'')
 })
 if(i===null)$('.bm-description').textContent=''
 else if(changed||!$('.bm-description').textContent)$('.bm-description').textContent=copy[i]
 if(changed&&notify)onChange(i)
}
function choose(i,focus=false,notify=true){
 if(i!==selected||drag||(!journey&&position!==i)){
  drag=null
  select(i,notify)
  travel()
 }
 if(focus)buttons[i].focus({preventScroll:true})
}
choices.forEach((name,i)=>{
 const dot=document.createElement('span')
 dot.className='bm-stop';world.append(dot);dots.push(dot)
 const b=document.createElement('button')
 b.type='button';b.textContent=name;b.setAttribute('role','radio')
 b.setAttribute('aria-label',names[i])
 b.onclick=()=>choose(i)
 b.onkeydown=e=>{
  const n={ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,ArrowDown:(i+1)%4,ArrowUp:(i+3)%4,Home:0,End:3}[e.key]
  if(n===undefined)return
  e.preventDefault();choose(n,true)
 }
 group.append(b);buttons.push(b)
})
function pointerValue(e){
 return Math.min(3,Math.max(0,(e.clientX-world.getBoundingClientRect().left-world.clientLeft-origin)/gap))
}
world.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary)return
 drag={id:e.pointerId,start:e.clientX,moved:false,initial:selected}
 world.setPointerCapture(e.pointerId)
}
world.onpointermove=e=>{
 if(drag?.id!==e.pointerId)return
 if(!drag.moved&&Math.abs(e.clientX-drag.start)<4)return
 drag.moved=true
 cancelAnimationFrame(raf);clearTimeout(blinkTimer);journey=null
 const x=pointerValue(e),previous=position
 if(Math.round(x)!==selected)select(Math.round(x))
 place(motion.matches?selected:x)
 if(motion.matches)tiny()
 else if(previous!==x)tiny(1+Math.floor(performance.now()/74)%2,x<previous)
}
world.onpointerup=e=>{
 if(drag?.id!==e.pointerId)return
 const moved=drag.moved
 drag=null
 const i=Math.round(pointerValue(e))
 if(moved){select(i);travel();buttons[i].focus({preventScroll:true})}
 else choose(i,true)
}
world.onlostpointercapture=world.onpointercancel=e=>{
 if(drag?.id!==e.pointerId)return
 const initial=drag.initial;drag=null
 select(initial);settle()
}
let inView=true,ambientTimer,skyTime=0,last=0,lastBlink=0
function paintSky(){scene(skyTime/1000)}
function ambient(){
 const now=performance.now()
 skyTime+=now-last;last=now
 paintSky()
 if(!journey&&!drag&&skyTime-lastBlink>=4800){
  lastBlink=skyTime;tiny(0,false,true)
  blinkTimer=setTimeout(()=>tiny(),115)
 }
}
function syncMotion(){
 clearInterval(ambientTimer)
 if(motion.matches||document.hidden||!inView){settle();return}
 last=performance.now()
 ambientTimer=setInterval(ambient,125)
}
select(index);measure();tiny();syncMotion()
const resize=new ResizeObserver(measure)
resize.observe(world)
const visibility=new IntersectionObserver(([entry])=>{
 if(disposed)return
 inView=entry.isIntersecting
 syncMotion()
})
visibility.observe(world)
motion.addEventListener('change',syncMotion)
document.addEventListener('visibilitychange',syncMotion)
return {
 get index(){return selected},
 setIndex(next,{animate=true}={}){
  if(disposed)return
  validate(next)
  if(animate&&next!==null)choose(next,false,false)
  else{drag=null;if(next===null)position=1.5;select(next,false);settle()}   // Bodymath: null resets to unset
 },
 destroy(){
  if(disposed)return
  disposed=true
  drag=null
  resize.disconnect()
  visibility.disconnect()
  clearInterval(ambientTimer)
  settle()
  motion.removeEventListener('change',syncMotion)
  document.removeEventListener('visibilitychange',syncMotion)
  root.remove()
 }
}
}
window.BloomTinyTrail={mount:mountTinyTrail}
})();
