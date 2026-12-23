// Prints every line of words a result can show, on all 18 tests, side by side, to be read before a launch: node tools/rank/words.js
// Look for one thing said two ways, a unit written two ways, or a word used nowhere else on the page.
const fs=require('fs'),R=require('path').join(__dirname,'../../')+'/',E=global.BodymathRank=require(R+'assets/js/rank-engine.js'),T=require(R+'assets/js/rank-tests.js');
for(const t of T.TESTS){const refs=E.load(JSON.parse(fs.readFileSync(R+'where-do-you-rank/data/'+t.id+'.json')));
 for(const sex of ['m','f'])for(const among of [...new Set([t.crowd||'',''])]){let r;try{r=T.pickGroup(t,refs,{sex,among,variant:t.variant?'one':undefined})}catch(e){console.log(t.id,sex,among,'ERR',e.message);continue}
  const u=T.unitOf(t,'imperial'),st=T.stepOf(t,u),q=p=>Math.round(E.convert(r.rankToScore(p),r.unit,u)/st)*st;const you=q(60);
  console.log('\n'+[t.name,sex,among||'everyone'].join(' · ')+' | '+t.ask+' '+T.show(t,you,u)+T.suffix(t,u,you)+'? | label: '+T.unitLabel(t,u,false,t.variant?'one':undefined)+' '+T.besideScore(t,u)+'\n  YOU  '+T.caption(t,T.rank(r,you,u))+' | corner: '+T.best(t,T.rank(r,you,u)).word+' '+T.best(t,T.rank(r,you,u)).share);
  for(const p of [0.2,30,93,99.95]){const w=q(p);console.log('  if '+T.full(t,w,u).padEnd(10)+T.thenLine(t,r,you,w,u).padEnd(48)+T.best(t,T.rank(r,w,u)).word+' '+T.best(t,T.rank(r,w,u)).share)}}}
