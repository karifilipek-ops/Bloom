/* Use Bodymath's shared handoff.js for native transitions.
   For other browsers, remember only the selected filter, scroll offset and visible icon position. */
(() => {
  const detail = document.querySelector('main[data-preview-tool]');
  const tiles = [...document.querySelectorAll('a[data-preview-tile]')];
  if (!detail && !tiles.length) return;
  const key = 'bm.trackerPreview.v1';
  const root = document.documentElement;
  const shared = root.classList.contains('bm-a');
  const read = () => {try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }};
  const write = v => {try { sessionStorage.setItem(key,JSON.stringify(v)); } catch {}};
  const clear = () => {try { sessionStorage.removeItem(key); } catch {}};
  function box(el) {
    const b=el?.getBoundingClientRect();
    return b && b.width && b.top < innerHeight && b.bottom > 0
      ? [b.x+b.width/2,b.y+b.height/2,b.width] : null;
  }
  function carry(el,from) {
    const b=box(el);
    if (!b || !el.animate || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const start=from ? 'translate3d('+(from[0]-b[0])+'px,'+(from[1]-b[1])+'px,0) scale('+(from[2]/b[2])+')' : 'translateY(-9px)';
    el.animate([{transform:start,opacity:.35},{transform:'none',opacity:1}],
      {duration:from?510:335,easing:'cubic-bezier(.37,0,.23,1)'});
  }
  function regular(e) {
    return !e.defaultPrevented && e.button===0 && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
  }
  if (detail) {
    const s=read(), id=detail.dataset.previewTool;
    const art=detail.querySelector('#construction');
    const nav=performance.getEntriesByType('navigation')[0]?.type;
    const fresh=s && s.id===id && s.stage==='in' && Date.now()-s.time<15000;
    if (fresh) {
      write({...s,stage:'view'});
      try {sessionStorage.removeItem('bmNav');} catch {}
      if (!shared) {
        root.classList.add('nav-in');
        carry(art,s.icon);
        carry(detail.querySelector('.wordmark'),s.logo);
      }
    } else if (nav!=='reload' && nav!=='back_forward') clear();
    detail.addEventListener('click',e=>{
      if(!regular(e) || !e.target.closest('a.wordmark,a.alltools')) return;
      const prev=read();
      if(prev?.id===id) write({...prev,stage:'back',time:Date.now(),icon:box(art),logo:box(detail.querySelector('.wordmark'))});
    });
    return;
  }
  for (const tile of tiles) tile.addEventListener('click',e=>{
    if (!regular(e) || tile.origin!==location.origin || tile.target==='_blank') return;
    write({id:tile.dataset.previewTile,stage:'in',time:Date.now(),y:scrollY,
           filter:document.querySelector('.tab[aria-selected="true"],.tab[aria-pressed="true"]')?.dataset.f || 'all',
           icon:box(tile.querySelector('.bt-icon')),logo:box(document.querySelector('main.home .brand h1'))});
  });
  window.addEventListener('pagehide',()=>root.classList.remove('sri-return'));
  window.addEventListener('pageshow',e=>{
    const s=read();
    if(!s) return;
    const historyReturn=e.persisted || performance.getEntriesByType('navigation')[0]?.type==='back_forward';
    if(s.stage!=='back' && !(s.stage==='view' && historyReturn)) {clear();return;}
    clear();
    const tile=tiles.find(t=>t.dataset.previewTile===s.id);
    if(!tile || Date.now()-s.time > (s.stage==='back'?15000:21600000))return;
    const handled=root.classList.contains('bm-a')||(!e.persisted && shared);
    if(!handled){
      const tab=[...document.querySelectorAll('.tab[data-f]')].find(t=>t.dataset.f===s.filter);
      if(tab && !tab.matches('[aria-selected="true"],[aria-pressed="true"]'))tab.click();
      if(Number.isFinite(s.y))window.scrollTo(0,s.y);
      if(s.stage==='back'){
        root.classList.add('sri-return');
        carry(tile.querySelector('.bt-icon'),s.icon);
        carry(document.querySelector('main.home .brand h1'),s.logo);
      }
    }
    if(tile.getClientRects().length)tile.focus({preventScroll:true});
  });
})();
