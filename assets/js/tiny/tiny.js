/* Tiny animation runtime. Plain JavaScript, no network, no framework. */
(function(global){
 'use strict';
 const TAU=Math.PI*2, rad=d=>d*Math.PI/180, clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
 const mix=(a,b,t)=>a+(b-a)*t, smooth=t=>{t=clamp(t);return t*t*(3-2*t)};
 const DIRECTIONS=['front','front-right','right','back-right','back','back-left','left','front-left'];
 const EXPRESSIONS=['neutral','blink','effort','happy','surprised','tired'];
 const ACTIONS={
  idle:{label:'Idle',duration:3,loop:true,description:'Breathe and blink'},
  walk:{label:'Walk',duration:5/3,loop:true,description:'Steady steps'},
  run:{label:'Run',duration:1,loop:true,description:'A quicker stride'},
  turn:{label:'Turn',duration:1.2,loop:false,description:'Eight directions'},
  wave:{label:'Wave',duration:2,loop:false,description:'Say hello'},
  reach:{label:'Reach',duration:2,loop:false,description:'Reach and return'},
  crouch:{label:'Crouch',duration:2,loop:false,description:'Lower and stand'},
  jump:{label:'Jump',duration:1.4,loop:false,description:'Anticipate, jump, land'},
  celebrate:{label:'Celebrate',duration:2.2,loop:false,description:'Two happy hops'},
  drink:{label:'Drink',duration:3.2,loop:false,description:'Raise, sip, lower'}
 };
 const CUSTOM={};
 function registerClips(clips){
  const allowed=new Set(['rootY','headY','headAngle','bodyAngle','arms','elbows','legs','lifts','spread','expression','prop','propAngle']);
  for(const [name,clip]of Object.entries(clips)){
   if(!/^[a-z][a-z0-9-]{0,39}$/.test(name)||ACTIONS[name])throw new Error(`Custom movement name is invalid or already exists: ${name}`);
   if(!Number.isFinite(clip.duration)||clip.duration<.1||clip.duration>20)throw new Error(`${name}: duration must be 0.1–20 seconds.`);
   if(!['front','right','left'].includes(clip.facing||'front'))throw new Error(`${name}: invalid facing.`);
   if(!Array.isArray(clip.keys)||clip.keys.length<2||clip.keys[0].at!==0||clip.keys.at(-1).at!==1)throw new Error(`${name}: keys must begin at 0 and end at 1.`);
   let prev=-1;
   for(const key of clip.keys){
    if(!Number.isFinite(key.at)||key.at<=prev||key.at>1)throw new Error(`${name}: key times must increase from 0 to 1.`);prev=key.at;
    for(const [field,value]of Object.entries(key)){
     if(field==='at')continue;if(!allowed.has(field))throw new Error(`${name}: unsupported pose field ${field}.`);
     if(['arms','elbows','legs','lifts'].includes(field)){if(!Array.isArray(value)||value.length!==2||value.some(n=>!Number.isFinite(n)))throw new Error(`${name}: ${field} needs two numbers.`);}
     else if(field==='expression'){if(!EXPRESSIONS.includes(value))throw new Error(`${name}: invalid expression.`);}
     else if(field==='prop'){if(value!==null&&value!=='shaker')throw new Error(`${name}: only the shaker prop is available.`);}
     else if(!Number.isFinite(value))throw new Error(`${name}: ${field} must be a number.`);
    }
   }
   CUSTOM[name]=JSON.parse(JSON.stringify(clip));ACTIONS[name]={label:clip.label||name,duration:clip.duration,loop:!!clip.loop,description:clip.description||'Custom movement'};
  }
 }
 const pulse=(u,a,b,c,d)=>smooth((u-a)/(b-a))*(1-smooth((u-c)/(d-c)));
 const rotate=(point,pivot,angle)=>{const c=Math.cos(rad(angle)),s=Math.sin(rad(angle)),x=point[0]-pivot[0],y=point[1]-pivot[1];return [pivot[0]+x*c-y*s,pivot[1]+x*s+y*c]};
 function ik(shoulder,target,l1=4,l2=3,bend=1){
  const dx=target[0]-shoulder[0],dy=target[1]-shoulder[1],dist=clamp(Math.hypot(dx,dy),Math.abs(l1-l2)+.01,l1+l2-.01);
  const elbow=Math.acos(clamp((dist*dist-l1*l1-l2*l2)/(2*l1*l2),-1,1))*bend;
  const angle=Math.atan2(dy,dx)-Math.atan2(l2*Math.sin(elbow),l1+l2*Math.cos(elbow));
  return [(angle-Math.PI/2)*180/Math.PI,elbow*180/Math.PI];
 }
 function gait(action,distance,direction=1){
  // During stance, dx / dDistance = -direction. Adding root travel therefore
  // leaves the contact point fixed in world space. Only the lifted foot returns.
  const running=action==='run',reach=running?4.5:3,contact=running?.4:.6;
  const strideLength=2*reach/contact,phaseOffset=running?1/12:0;
  const sign=direction<0?-1:1,cycles=distance/strideLength+phaseOffset;
  const feet=[0,.5].map(offset=>{
   const cycle=Math.floor(cycles+offset),phase=Math.round((cycles+offset-cycle)*1e12)/1e12;
   const planted=phase<contact;
   const recovery=clamp((phase-contact)/(1-contact));
   const x=sign*(planted?reach-strideLength*phase:mix(-reach,reach,smooth(recovery)));
   return {x,lift:planted?0:Math.sin(Math.PI*recovery)*(running?4:2),planted,cycle,phase};
  });
  const halfPhase=((cycles%.5)+.5)%.5;
  const flight=running&&feet.every(f=>!f.planted)?Math.sin(Math.PI*clamp((halfPhase-contact)/(.5-contact)))*3:0;
  const support=feet.filter(f=>f.planted),extension=support.length?Math.max(...support.map(f=>Math.abs(f.x))):reach;
  const rootY=6-Math.sqrt(36-extension*extension)-flight;
  feet.forEach(f=>{f.lift+=flight});
  return {feet,rootY,strideLength};
 }
 function pose(action,t,options={}){
  if(!ACTIONS[action])throw new Error(`Unknown movement: ${action}`);
  const duration=options.duration||ACTIONS[action].duration,u=clamp(t/duration),facing=options.facing||CUSTOM[action]?.facing||((action==='walk'||action==='run')?'right':'front');
  const p={facing,rootY:0,headY:0,headAngle:0,bodyAngle:0,arms:[0,0],elbows:[0,0],legs:[0,0],lifts:[0,0],feet:null,spread:0,expression:options.expression||'neutral',prop:null,propAngle:0,staticView:null};
  const signed=facing==='left'?-1:1;
  if(CUSTOM[action]){
   const keys=CUSTOM[action].keys;
   const values=Object.fromEntries(Object.keys(p).map(k=>[k,p[k]]));
   let a={...values},b=a;
   for(let i=0;i<keys.length;i++){
    const next={...a,...keys[i]};
    if(keys[i].at>=u&&i>0){b=next;const f=smooth((u-a.at)/(b.at-a.at));for(const key of Object.keys(p)){if(typeof a[key]==='number')p[key]=mix(a[key],b[key],f);else if(Array.isArray(a[key]))p[key]=a[key].map((v,j)=>mix(v,b[key][j],f));else p[key]=f===1?b[key]:a[key];}break;}
    a=next;b=next;
   }
   if(u===0)Object.assign(p,keys[0]);if(options.expression)p.expression=options.expression;return p;
  }
  if(action==='turn'){
    const a=DIRECTIONS.indexOf(options.fromFacing||'front'),b=DIRECTIONS.indexOf(options.toFacing||'front');
    const full=options.fullTurn??!(options.fromFacing||options.toFacing);
    let distance=full?8:((b-a+12)%8)-4;
    const index=(a+Math.round(smooth(u)*distance)+16)%8;p.staticView=DIRECTIONS[index];return p;
  }
  if(!['front','left','right'].includes(facing))throw new Error('Moving poses support front, left, and right. Use turn for the other views.');
  if(action==='idle'){
    p.headY=Math.sin(t*TAU/3)>0.65?-1:0;
    if(!options.expression&&t%3>2.55&&t%3<2.7)p.expression='blink';
  }
  if(action==='walk'||action==='run'){
    const running=action==='run',strideLength=running?22.5:10,period=running?.5:5/6;
    const distance=options.distance??t/period*strideLength;
    const motion=gait(action,distance,options.travelDirection??signed);
    p.feet=motion.feet;p.rootY=motion.rootY;p.lifts=p.feet.map(f=>f.lift);
    p.legs=p.feet.map(f=>Math.atan2(-f.x,6-p.rootY-f.lift)*180/Math.PI);
    p.arms=p.legs.map(a=>-a*(running?.85:.8));
    p.elbows=running?[-45*signed,-45*signed]:[0,0];
    if(options.settle){const a=smooth(t/.16)*smooth((duration-t)/.16);p.arms=p.arms.map(x=>x*a);}
    if(running)p.bodyAngle=4*signed;
  }
  const envelope=pulse(u,0,.2,.78,1);
  if(action==='wave'){
    p.arms[1]=-130*envelope;p.elbows[1]=(25+Math.sin(t*TAU*2.8)*23)*envelope;
    p.expression=options.expression||'happy';
  }
  if(action==='reach'){p.arms[1]=-75*envelope;p.elbows[1]=-10*envelope;p.headAngle=-4*envelope;}
  if(action==='crouch'){p.rootY=6*(1-Math.cos(rad(58*envelope)));p.legs=[58*envelope,-58*envelope];p.spread=1*envelope;p.arms=[-20*envelope,20*envelope];p.expression=options.expression||'effort';}
  if(action==='jump'){
    if(u<.22){const a=Math.sin(u/.22*Math.PI/2);p.rootY=6*(1-Math.cos(rad(50*a)));p.legs=[50*a,-50*a];p.arms=[-20*a,20*a];}
    else if(u<.8){const a=Math.sin((u-.22)/.58*Math.PI);p.rootY=-14*a;p.arms=[115*a,-115*a];p.legs=[12*a,-12*a];p.expression=options.expression||'happy';}
    else{const a=Math.sin((u-.8)/.2*Math.PI);p.rootY=6*(1-Math.cos(rad(50*a)));p.legs=[50*a,-50*a];}
  }
  if(action==='celebrate'){
    const a=pulse(u,0,.12,.8,1);p.arms=[145*a,-145*a];p.elbows=[-12*a,12*a];p.rootY=-Math.abs(Math.sin(u*TAU*2))*5*a;p.expression=options.expression||'happy';
  }
  if(action==='drink'){
    const a=pulse(u,.1,.35,.65,.9),v=facing==='front'?[25,29]:facing==='right'?[15,29]:[17,29];
    const target=facing==='front'?[mix(27,23,a),mix(34,26,a)]:[v[0]+signed*mix(5,6,a),mix(34,26,a)];
    [p.arms[1],p.elbows[1]]=ik(v,target,4,3,facing==='left'?-1:1);
    p.prop='shaker';p.propAngle=-65*a*signed;p.headAngle=2*a*signed;
    if(a>.85)p.expression=options.expression||'blink';
  }
  if(options.expression)p.expression=options.expression;
  return p;
 }
 function validateScene(scene){
  if(!scene||typeof scene!=='object'||Array.isArray(scene))throw new Error('Scene must be a JSON object.');
  if(scene.version!==1)throw new Error('Scene version must be 1.');
  for(const k of Object.keys(scene))if(!['version','title','fps','initialX','steps'].includes(k))throw new Error(`Unsupported scene field: ${k}`);
  if(scene.title!==undefined&&(typeof scene.title!=='string'||scene.title.length>120))throw new Error('title must be a string of up to 120 characters.');
  if(!Array.isArray(scene.steps)||!scene.steps.length||scene.steps.length>60)throw new Error('Use 1–60 scene steps.');
  if(scene.initialX!==undefined&&(!Number.isFinite(scene.initialX)||scene.initialX<24||scene.initialX>296))throw new Error('initialX must be between 24 and 296.');
  if(scene.fps!==undefined&&(!Number.isInteger(scene.fps)||scene.fps<6||scene.fps>24))throw new Error('fps must be an integer from 6 to 24.');
  let duration=0;
  scene.steps.forEach((s,i)=>{
    const fail=m=>{throw new Error(`Step ${i+1}: ${m}`)};
    if(!s||!ACTIONS[s.action])fail('unknown movement.');
    for(const k of Object.keys(s))if(!['action','duration','facing','expression','toX','fromFacing','toFacing','fullTurn'].includes(k))fail(`unsupported field ${k}.`);
    if(s.fullTurn!==undefined&&typeof s.fullTurn!=='boolean')fail('fullTurn must be true or false.');
    if(s.action!=='turn'&&['fullTurn','fromFacing','toFacing'].some(k=>s[k]!==undefined))fail('turn options only apply to turn movements.');
    if(typeof s.duration!=='number'||!Number.isFinite(s.duration)||s.duration<.1||s.duration>20)fail('duration must be 0.1–20 seconds.');
    if(s.facing&&!['front','left','right'].includes(s.facing))fail('facing must be front, left or right.');
    for(const k of ['fromFacing','toFacing'])if(s[k]&&!DIRECTIONS.includes(s[k]))fail(`invalid ${k}.`);
    if(s.expression&&!EXPRESSIONS.includes(s.expression))fail('unknown expression.');
    if(s.toX!==undefined&&(!Number.isFinite(s.toX)||s.toX<24||s.toX>296))fail('toX must be 24–296.');
    if(s.toX!==undefined&&!['walk','run'].includes(s.action))fail('only walk and run may change toX.');
    duration+=s.duration;
  });
  if(duration>40)throw new Error('Keep each scene to 40 seconds or less.');
  return duration;
 }
 function sampleScene(scene,time,{loop=true}={}){
  const duration=validateScene(scene),t=loop?((time%duration)+duration)%duration:clamp(time,0,duration-1e-8);
  let start=0,x=scene.initialX??60;
  for(let i=0;i<scene.steps.length;i++){
    const s=scene.steps[i],end=start+s.duration;
    if(t<end||i===scene.steps.length-1){
      const local=clamp(t-start,0,s.duration),target=s.toX??x,progress=smooth(local/s.duration);
      const facing=s.facing||(target<x?'left':s.action==='walk'||s.action==='run'?'right':'front');
      return {x:mix(x,target,progress),groundY:92,index:i,action:s.action,local,duration:s.duration,total:duration,pose:pose(s.action,local,{...s,facing,settle:true,distance:s.toX!==undefined?Math.abs(target-x)*progress:undefined,travelDirection:s.toX!==undefined?Math.sign(target-x):undefined})};
    }
    x=s.toX??x;start=end;
  }
 }
 class Renderer{
  constructor({rig,images,createCanvas}){
    this.rig=rig;this.images=images;this.makeCanvas=createCanvas;
    this.tile=createCanvas(96,96);this.ctx=this.tile.getContext('2d');this.ctx.imageSmoothingEnabled=false;
    this.heads={};
    for(const v of ['front','left','right'])for(const e of EXPRESSIONS)this.heads[v+'/'+e]=this.makeHead(v,e);
  }
  makeHead(view,expression){
    const c=this.makeCanvas(32,48),g=c.getContext('2d');g.imageSmoothingEnabled=false;
    g.drawImage(this.images[`parts/${view}/head`],0,0);
    if(expression==='neutral')return c;
    const eyes=this.rig.views[view].eyes;
    for(const [x,y,w,h]of eyes){
      const sample=view==='front'?[16,21]:view==='right'?[21,21]:[11,21];
      const rgba=g.getImageData(sample[0],sample[1],1,1).data;
      g.fillStyle=`rgb(${rgba[0]},${rgba[1]},${rgba[2]})`;g.fillRect(x,y,w,h);
      g.fillStyle='#100c09';
      if(expression==='blink')g.fillRect(x-1,y+2,w+1,1);
      if(expression==='tired')g.fillRect(x,y+2,w,2);
      if(expression==='surprised')g.fillRect(x,y-1,w,h+1);
      if(expression==='happy'){g.fillRect(x-1,y+2,1,1);g.fillRect(x,y+1,w,1);g.fillRect(x+w,y+2,1,1);}
      if(expression==='effort'){const sign=x<16?1:-1;g.fillRect(x,y+1,1,1);g.fillRect(x+sign,y+2,1,1);g.fillRect(x,y+3,1,1);}
    }
    return c;
  }
  drawPart(view,name){this.ctx.drawImage(this.images[`parts/${view}/${name}`],0,0);}
  atPivot(pivot,angle,fn){const g=this.ctx;g.save();g.translate(...pivot);g.rotate(rad(angle));g.translate(-pivot[0],-pivot[1]);fn();g.restore();}
  drawArm(view,index,p,far=false){
    const d=this.rig.views[view],g=this.ctx,shoulder=d.shoulders[index],elbow=d.elbows[index];
    g.save();if(d.side&&far)g.translate(view==='right'?-2:2,0);
    this.atPivot(shoulder,p.arms[index],()=>{
      this.drawPart(view,`arm-${index}-upper`);
      this.atPivot(elbow,p.elbows[index],()=>this.drawPart(view,`arm-${index}-lower`));
    });g.restore();
  }
  handPosition(p,index=1){
    const d=this.rig.views[p.facing],h=rotate(d.hands[index],d.elbows[index],p.elbows[index]);
    return rotate(h,d.shoulders[index],p.arms[index]);
  }
  footPosition(p,index=0){
    const d=this.rig.views[p.facing],pivot=d.hips[index],offset=d.side?(index?1:-1):(index?p.spread:-p.spread);
    if(p.feet)return [pivot[0]+offset+p.feet[index].x,48-p.feet[index].lift];
    const foot=rotate([pivot[0],46],pivot,p.legs[index]);
    return [foot[0]+offset,foot[1]+2+p.rootY-p.lifts[index]];
  }
  drawLeg(view,index,p){
    const d=this.rig.views[view],g=this.ctx,pivot=d.hips[index],angle=p.legs[index];
    g.save();
    if(d.side)g.translate(index?1:-1,0);
    else g.translate(index?p.spread:-p.spread,0);
    if(p.feet){
      // The shoe cancels the body's bob while planted. The leg rotates toward
      // this target; neither its texture nor the character's proportions change.
      const foot=p.feet[index],target=[pivot[0]+foot.x,46-p.rootY-foot.lift];
      const knee=[pivot[0],43],bend=d.side?(view==='right'?1:-1):(index?1:-1);
      const [hipAngle,kneeAngle]=ik(pivot,target,3,3,bend),part=this.images[`parts/${view}/leg-${index}`];
      g.save();g.beginPath();g.rect(-64,-64,128,112-p.rootY-foot.lift);g.clip();
      this.atPivot(pivot,hipAngle,()=>{
        g.drawImage(part,0,0,32,43,0,0,32,43);
        this.atPivot(knee,kneeAngle,()=>g.drawImage(part,0,42,32,6,0,42,32,6));
      });g.restore();
      g.translate(Math.round(p.feet[index].x),Math.round(-p.rootY-p.feet[index].lift));
      this.drawPart(view,`shoe-${index}`);g.restore();return;
    }
    g.translate(0,-p.lifts[index]);
    this.atPivot(pivot,angle,()=>this.drawPart(view,`leg-${index}`));
    const foot=rotate([pivot[0],46],pivot,angle),dy=foot[1]-46;
    g.translate(Math.round(foot[0]-pivot[0]),Math.round(dy));this.drawPart(view,`shoe-${index}`);g.restore();
  }
  drawProp(p){
    if(!p.prop)return;
    const g=this.ctx,hand=this.handPosition(p);g.save();g.translate(Math.round(hand[0]),Math.round(hand[1]));g.rotate(rad(p.propAngle));
    g.fillStyle='#100e11';g.fillRect(-3,-6,6,10);g.fillRect(-4,-6,8,3);g.fillRect(-2,-8,4,2);
    g.fillStyle='#e6e3ef';g.fillRect(-2,-3,4,6);g.fillStyle='#b8b3cc';g.fillRect(1,-3,1,6);
    g.fillStyle='#60606c';g.fillRect(-3,-5,6,1);g.restore();
  }
  renderPose(p){
    const g=this.ctx;g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,96,96);g.imageSmoothingEnabled=false;
    g.translate(32,26);
    if(p.staticView){g.drawImage(this.images[`views/${p.staticView}`],0,0);return this.tile;}
    const view=p.facing,d=this.rig.views[view];g.translate(0,Math.round(p.rootY));
    this.drawLeg(view,0,p);this.drawLeg(view,1,p);this.drawPart(view,'hips');
    this.atPivot([16,38],p.bodyAngle,()=>{
      if(d.side)this.drawArm(view,0,p,true);
      this.drawPart(view,'torso');
      if(!d.side)this.drawArm(view,0,p);
      this.drawArm(view,1,p);
      this.atPivot([16,25],p.headAngle,()=>g.drawImage(this.heads[`${view}/${p.expression}`],0,p.headY));
      this.drawProp(p);
    });return this.tile;
  }
  draw(ctx,p,x,groundY,scale=1){const t=this.renderPose(p);ctx.imageSmoothingEnabled=false;ctx.drawImage(t,Math.round(x-48*scale),Math.round(groundY-74*scale),96*scale,96*scale);}
 }
 const api={ACTIONS,EXPRESSIONS,DIRECTIONS,pose,validateScene,sampleScene,Renderer,rotate,ik,registerClips,gait};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else global.Tiny=api;
})(typeof globalThis!=='undefined'?globalThis:this);

