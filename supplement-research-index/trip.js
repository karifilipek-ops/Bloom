/* Works on two ordinary pages. Navigation also works when JS or storage is unavailable. */
(() => {
 const tile=document.querySelector('a.sri-tile');
 const detail=document.querySelector('main[data-sri-page]');
 if(!tile&&!detail)return;
 const home=!!tile,key='bm.sri.trip.v1';
 const art=home?tile.querySelector('.sri-icon'):detail.querySelector('#construction');
 const logo=document.querySelector(home?'main.home .brand h1':'.wordmark');
 const box=el=>{
   if(!el)return null;
   const b=el.getBoundingClientRect();
   return b.width>0&&b.bottom>0&&b.top<innerHeight?[b.x+b.width/2,b.y+b.height/2,b.width]:null;
 };
 const motion=()=>!matchMedia('(prefers-reduced-motion:reduce)').matches;
 // When the site's own home <-> tool trip runs (handoff.js, html.bm-a), it moves everything: this script only keeps
 // its bookkeeping and focus then. Checked when this script first runs, while that trip is surely still set.
 let shared=document.documentElement.classList.contains('bm-a');
 const tripRunning=()=>{const r=shared||document.documentElement.classList.contains('bm-a');shared=false;return r};
 const read=k=>{try{return JSON.parse(sessionStorage.getItem(k))}catch{return null}};
 const write=(k,v)=>{try{sessionStorage.setItem(k,JSON.stringify(v))}catch{}};
 const forget=k=>{try{sessionStorage.removeItem(k)}catch{}};
 function leaving(e){
   if(e.defaultPrevented||e.button!==0||e.metaKey||e.shiftKey||e.altKey||e.ctrlKey)return;
   const a=e.target.closest('a[href]');
   if(!a||a.origin!==location.origin||a.target==='_blank')return;
   if(home?a!==tile:!a.matches('.wordmark,.alltools'))return;
   const returnState=home?{
     y:scrollY,category:document.querySelector('.tab[aria-selected="true"],.tab[aria-pressed="true"]')?.dataset.f||'all'
   }:read(key+'.origin');
   write(key,{time:Date.now(),to:home?'page':'home',art:box(art),logo:box(logo),returnState});
 }
 document.addEventListener('click',leaving);
 function carry(el,from,isArt){
   const now=box(el);
   if(!now||!el.animate)return;
   const start=from?'translate3d('+(from[0]-now[0])+'px,'+(from[1]-now[1])+'px,0) scale('+(from[2]/now[2])+')':'translateY(-9px)';
   el.animate([{transform:start,opacity:(isArt || !from) ? 0.35 : 1},{transform:'none',opacity:1}],
     {duration:from?510:335,easing:'cubic-bezier(.37,0,.23,1)'});
 }
 function arrive(){
   const t=read(key),handled=tripRunning();
   forget(key);
   if(!t||t.to!==(home?'home':'page')||Math.abs(Date.now()-t.time)>12000){
     if(!home && performance.getEntriesByType('navigation')[0]?.type!=='reload')forget(key+'.origin');
     return;
   }
   if(home){
     if(!handled)document.documentElement.classList.add('sri-return');
     forget(key+'.origin');
     if(handled){tile.focus({preventScroll:true});return}   // handoff.js has already set the filter and scroll
     if(t.returnState){
       const category=t.returnState.category;
       if(category==='nutrition'||category==='all'){
         const tab=document.querySelector('.tab[data-f="'+category+'"]');
         if(tab&&!tab.matches('[aria-selected="true"],[aria-pressed="true"]'))tab.click();
       }
       if(Number.isFinite(t.returnState.y))window.scrollTo(0,t.returnState.y);
       tile.focus({preventScroll:true});
     }
   }else{
     write(key+'.origin',t.returnState);
     forget('bmNav');
     if(handled)return;
     document.documentElement.classList.add('nav-in');
   }
   if(!motion())return;
   carry(art,t.art,true);
   carry(logo,t.logo,false);
   const items=home?['main.home .brand p','main.home .hero-box','main.home .panel']:['#name','.pitch','.all'];
   items.forEach((s,i)=>{
     document.querySelector(s)?.animate?.([{opacity:.22},{opacity:1}],{duration:280+i*50,easing:'ease-in-out'});
   });
 }
 if(home){
   window.addEventListener('pagehide',()=>document.documentElement.classList.remove('sri-return'));
   window.addEventListener('pageshow',arrive);
 }else{
   arrive();
   window.addEventListener('pageshow',e=>{if(e.persisted&&read(key)?.to==='page')arrive()});
 }
})();
