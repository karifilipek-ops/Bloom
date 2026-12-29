/* Supplement Research Index: the drawings and the words, as plain functions that return HTML.
   sx.js runs them in the page. tools/supplement-index/build-site.js runs the same ones to write the first screen into
   index.html, so what stands there before the scripts have run is exactly what they draw. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make()
  else root.SXView = make()
})(this, function () {
const paths={
 search:'<circle cx="10" cy="10" r="6.8"/><path d="m15 15 5.7 5.7"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
 more:'<path d="m9 6 6 6-6 6"/>',
 back:'<path d="m15 6-6 6 6 6"/>',
 plus:'<path d="M5 12h14M12 5v14"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
}
function icon(id,w=20){return `<svg class="sx-ico" aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[id]}</svg>`}
const shape=(p,c='#302b4a')=>`<path fill="${c}" d="${p}"/>`
const square=(x,y,w,h,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`
const palette={
 'creatine':['#bcb2fa','#e5e0ff','#8e7be2','#6554bf'],
 'magnesium':['#78d7c6','#c2f8e8','#40b1ad','#297980'],
 'vitamin-d':['#ffcc61','#fff0a3','#f29937','#b66223'],
 'bcaas':['#fa93ac','#ffd1dc','#db6791','#b34471'],
 'fish-oil':['#86c6ff','#d7efff','#598dea','#365cab']
}
const ink='#2b2846'
function bottle(id){
 const options=Object.keys(palette)
 const theme=[...id].reduce((n,a)=>n+a.charCodeAt(0),0)%options.length
 const [c,hi,lo,deep]=palette[id]||palette[options[theme]], tub=id==='creatine'||id==='protein-powder', bag=id==='bcaas'||['collagen','beta-alanine','citrulline','electrolytes','greens-powder','prebiotic-fiber','glutamine','eaas'].includes(id), vitamin=id==='vitamin-d', oil=id==='fish-oil'
 const w=tub?32:bag?30:vitamin?20:oil?24:26, x=22-w/2, cap=tub?28:vitamin?14:bag?24:20,top=tub?10:bag?6:vitamin?1:4, lid=22-cap/2, y=top+10
 const emblems={
  caffeine:shape('M-6 -3h12v7H4v2h-8V4h-2zM6 -2h2v5H6zM-3 -7h2v3h-2zM1 -7h2v3H1z')+square(-4,-1,8,4,'#fff'),
  ashwagandha:shape('M-5 3v-5h2v-2h3v-1h3v-1h3v5H5v3H3v2H0v1h-4v2h-3V5h2z')+shape('M-4 3h2V1h2v-2h2v-2h2v2H2v2H0v2h-2v2h-2z','#fff'),
  creatine:shape("M-1 -7h2v2h2v2h2v2h2v2H5v2H3v2H1v2h-2V5h-2V3h-2V1h-2v-2h2v-2h2v-2h2z")+shape('M-1 -5h2v2h2v2h2v2H3v2H1v2h-2V3h-2V1h-2v-2h2v-2h2z','white')+shape('M-1 -3h2v6h-2zM-3 -1h6v2h-6z'),
  magnesium:shape('M-1 -6h3v2H0v5h2v1h4v2H4v1H2v1h-5V5h-2V3h-1v-6h2v-2h3z')+shape('M-2 -4h1v6h2v1h2v1h-6V3h-1v-5h1v-2zM4 -6h1v3h-1zM3 -5h3v1H3z','white'),
  'vitamin-d':shape('M-2 -3h4v1h1v4H2v1h-4V2h-1v-4h1zM-1 -6h2v2h-2zM-1 4h2v2h-2zM4 -1h2v2H4zM-6 -1h2v2h-2zM-5 -5h2v2h-2zM3 -5h2v2H3zM3 3h2v2H3zM-5 3h2v2h-2z')+square(-1,-1,2,2,'white'),
  bcaas:shape('M1 -7h5L1 -1h5L-3 8l2-7h-5z')+shape('M2 -5h1l-4 5h4l-4 4 1-4h-3z','white'),
  'fish-oil':shape("M-7 -1h1v-1h1v-1h2v-1h4v1h2v1h1v1h1v-2h2v6H5V1H4v1H3v1H1v1h-4V3h-2V2h-1V1h-1z")+square(-4,-1,2,2,'#fff')+square(-1,1,3,1,hi)
 }
 let art=shape(`M${x} 43h${w}v2h-3v1H${x+3}v-1h-3z`,'#8884b24d')
 if(bag){
 art+=shape('M8 6h28v3h-1v18h1v4h1v11H7V31h1v-4h1V9H8z')+shape('M10 8h24v2h-1v18h1v4h1v8H9v-8h1v-4h1V10h-1z',c)+shape('M10 8h24v2H10zM11 13h22v2H11zM11 16h3v11h-1v5h-2v4H9v-4h1v-4h1z',hi)+shape('M11 11h22v1H11zM30 15h3v13h1v4h1v8H9v-3h22v-5h-1z',lo)+shape('M10 38h24v2H10z',deep)
 }else{
 const shade=oil?'#e48b3e':'#d2d0e9', shell=oil?'#ffd387':'#fff'
 art+=square(lid,top,cap,7,ink)+square(lid+2,top+2,cap-4,3,'#615e7e')
 for(let k=lid+4;k<lid+cap-2;k+=4)art+=square(k,top+2,2,3,ink)
 art+=shape(`M${lid+1} ${top+6}h${cap-2}v2h2v2h${w/2-cap/2-1}v${40-y}h-2v2H${x+2}v-2h-2V${y}h${w/2-cap/2+1}v-2h2z`,ink)
 art+=square(x+2,y+1,w-4,39-y,shell)+square(lid+3,top+7,cap-6,4,shell)+square(lid+1,top+9,cap-2,2,shell)+square(x+2,38,w-4,2,shade)+square(x+w-5,y+1,3,39-y,shade)+square(x+w-6,top+9,2,3,shade)
 art+=square(x+2,Math.min(y+4,22),w-4,36-Math.min(y+4,22),c)+square(x+2,Math.min(y+4,22),3,36-Math.min(y+4,22),hi)+square(x+w-6,Math.min(y+4,22),4,36-Math.min(y+4,22),lo)+square(x+w-4,Math.min(y+4,22),2,36-Math.min(y+4,22),deep)
 if(!tub)art+=square(x+6,y+6,4,1,hi)
 }
 return `<svg class="sx-jar" viewBox="0 0 44 48" shape-rendering="crispEdges" aria-hidden="true">${art}<g transform="translate(22 ${tub?29:bag?26:vitamin?26:27})">${emblems[id]||emblems[options[theme]]}</g></svg>`
}
const symbol={
 'muscle-strength':'<path d="M7 12h10M3 10v4m18-4v4"/><rect x="4" y="6" width="3.8" height="12" rx="1.3"/><rect x="16.2" y="6" width="3.8" height="12" rx="1.3"/>',
 'muscle-mass':'<path d="M7 14c3 1 7 0 8-4l-1-4h-3l-1-3 5-1 3 2 3 13c-4 4-11 5-17 3l-1-5c0-4 5-6 8-3"/>',
 'sleep-quality':'<path d="M19 15a8 8 0 0 1-10-11 9 9 0 1 0 10 11Z"/><path d="M17 2v6m-3-3h6m0 4v3m-1.5-1.5h3"/>',
 'muscle-soreness':'<path d="M12 21a9 9 0 1 1 8-13M20 3v5h-5"/><path d="m13 7-4 6h5l-2 4m4 3 1.3-.8m2.5-3 .5-1"/>',
 'blood-pressure':'<path d="M3 10C2 3 9 2 12 7c3-5 10-4 9 3M4 15l8 6 8-6M2 13h6l2-3 3 6 2-4h7"/>',
 'body-fat':'<path d="M13 2c-1 5 7 9 6 14a7 7 0 1 1-14-4c1-2 2-3 2-4 0 2 1 3 2 3 3-3 3-6 4-9Z"/>',
 'memory':'<path d="M12 5C9 1 4 4 5 8c-4 2-3 8 0 9-1 4 5 6 7 2 2 4 8 2 7-2 3-1 4-7 0-9 1-4-4-7-7-3Z M12 5v14M5 8c2 0 3 1 3 3m11 6c-1-2-2-2-4-2"/>'
}
Object.assign(symbol,{
 'blood-glucose':'<path d="M12 2C10 6 5 10 5 14a7 7 0 0 0 14 0c0-4-5-8-7-12ZM8.5 15a4 4 0 0 0 3 3"/>',
 'ldl-cholesterol':'<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9" r="2"/><circle cx="15" cy="14" r="3"/><path d="M8 15h.01m7-8h.01"/>',
 'body-weight':'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 8q5-3 10 0l-2 5H9zm5 5 2-4"/>',
 'cognition':'<circle cx="12" cy="12" r="6"/><path d="M3 7V3h4m10 0h4v4M3 17v4h4m10 0h4v-4M12 11v2"/>',
 'anxiety':'<path d="M3 12h3l2-6 3 13 3-16 3 13 2-4h2"/>'
})
function glyph(k){return `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" fill="none">${symbol[k]||paths.grid}</svg>`}
function effectMark(r){
 const n={small:1,moderate:2,large:3}[r.effect]
 const bars=n?[0,1,2].map(i=>`<rect class="sx-${i<n?'lit':'off'}" x="${2+i*7}" y="${13-i*5}" width="5" height="${6+5*i}" rx="1"/>`).join(''):{
  trivial:'<rect x="3" y="15" width="5" height="4" class="sx-lit" rx="1"/><path d="M11 17h9"/>',
  mixed:'<path d="M3 6h4c5 0 5 10 10 10h4m-3-3 3 3-3 3M3 16h4c5 0 5-10 10-10h4m-3-3 3 3-3 3"/>',
  none:'<path d="M5 11h14"/>',
  too_little_research:'<path d="M7.6 7.5a4.4 4.4 0 1 1 6 4c-1.2.5-2 1.1-2 2.4m0 4.4v.1"/>'
 }[r.effect]
 return `<svg class="sx-effect-mark sx-e-${r.effect}${worse(r)?' sx-worse':''}" aria-hidden="true" viewBox="0 0 23 22" fill="none">${bars}</svg>`
}const halo = r => `<circle class="sx-halo" r="${+(r + 6).toFixed(2)}"/><circle class="sx-selected-dot" r="${+r.toFixed(2)}"/>`

const esc = v => String(v ?? '').replace(/[&<>"']/g, x => '&#' + x.charCodeAt(0) + ';')
const btn = (act, label, cls = '', attr = '') => `<button type="button" data-do="${act}"${cls ? ` class="${cls}"` : ''}${attr ? ' ' + attr : ''}>${label}</button>`
const tab = (act, n, on) => btn(act, n, '', `aria-pressed="${!!on}"`)
const icBtn = (act, ic, title, cls = '') => btn(act, icon(ic, 21), 'sx-iconbtn' + (cls ? ' ' + cls : ''), `aria-label="${title}"`)
const infoLink = (t = 'Grades') => btn('guide', icon('info', 17) + t, 'sx-guide')
const fmt = n => n.toLocaleString('en-US')
const least = (n, floor) => fmt(n) + (floor ? '+' : '')                      // "57+": a count we know is a floor
const nstud = r => r.studies ? least(r.studies, r.min) + (r.studies === 1 && !r.min ? ' study' : ' studies') : 'No trials counted'
const toSentence = s => s.replace(/[A-Z][a-z]+/g, w => w.toLowerCase()).replace(/^./, w => w.toUpperCase())
const label = r => toSentence(r.claim)
const worse = r => r.direction === 'worsens' && ['small', 'moderate', 'large'].includes(r.effect)
const effect = r => r.type === 'safety' ? r.safety_label : worse(r) ? 'Gets worse' : ({ small: 'Small', moderate: 'Moderate', large: 'Large', mixed: 'Mixed', trivial: r.direction === 'worsens' ? 'Tiny rise' : 'Negligible', none: 'No effect', too_little_research: 'Too few studies' })[r.effect]
const gradeClass = g => 'sx-g' + g.replace(/ /g, '')
const grade = r => r.effect === 'too_little_research' && r.grade === 'D' && r.type !== 'safety' ? '<span class="sx-badge sx-gD" aria-label="Grade D, too few studies">?</span>' : `<span class="sx-badge ${gradeClass(r.grade)}" aria-label="${r.type === 'safety' ? 'Safety' : 'Grade'} ${r.grade}">${r.grade}</span>`
const meter = r => !['large', 'moderate', 'small'].includes(r.effect) || r.type === 'safety' || worse(r) ? '' : `<span class="sx-meter" aria-hidden="true">${[1, 2, 3].map(n => `<i${n <= ({ small: 1, moderate: 2, large: 3 })[r.effect] ? ' class="sx-on"' : ''}></i>`).join('')}</span>`
// the abbreviation at the head of a supplement's row: one of five tints, and longer ones a little smaller
const tag = d => `<span class="sx-abbr sx-tone${d.c || 0}${(d.t || '').length > 5 ? ' sx-long' : (d.t || '').length > 3 ? ' sx-mid' : ''}" aria-hidden="true">${esc(d.t || '')}</span>`
const normalize = s => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const tokens = names => [...new Set(names.flatMap(n => { const w = n.split(/[^A-Za-z0-9]+/).map(normalize); return [normalize(n), ...w, ...w.slice(1).map((x, i) => w[i] + x)] }))].filter(Boolean)
const field = (t, x) => x ? `<div class="sx-field"><h3>${esc(t)}</h3><p>${esc(x)}</p></div>` : ''
const benefits = d => d.rows.filter(r => r.type === 'benefit')
const safety = d => d.rows.filter(r => r.type === 'safety')
const rowOf = (d, id) => d.rows.find(r => r.id === id)

const EFFECTS = ['none', 'trivial', 'small', 'moderate', 'large', 'mixed', 'too_little_research']
const PLOTTED = EFFECTS.slice(0, 5)
const plotted = r => PLOTTED.includes(r.effect) && !worse(r)                 // a result that gets worse has no place on a scale of help
const BATCH = 5
const goalAliases = {
 'blood-flow': 'pump circulation nitric oxide', 'muscle-mass': 'growth build muscle size lean mass hypertrophy muscle gain', 'muscle-strength': 'stronger strong weight lifting gym bench squat', 'body-fat': 'fat loss lose fat weight loss cutting burn burner burning belly', 'sleep-quality': 'insomnia better sleep sleeping aid', 'blood-glucose': 'blood sugar diabetes', 'muscle-soreness': 'recovery doms sore', 'cognition': 'focus brain health thinking fog concentration', 'blood-pressure': 'hypertension heart health', 'memory': 'brain', 'endurance': 'running cardio stamina', 'triglycerides': 'lipids blood fats', 'hair-growth': 'balding loss thinning',
 'body-weight': 'weight loss lose weight', 'falling-asleep': 'insomnia sleep', 'sleep-duration': 'insomnia', 'ldl-cholesterol': 'bad cholesterol heart health', 'heart-disease': 'heart health', 'testosterone': 'hormones booster boost', 'erectile-function': 'erections ed', 'libido': 'sex drive', 'stress': 'cortisol calm relief stressed', 'alertness': 'energy focus', 'fatigue': 'energy tired tiredness', 'ibs-symptoms': 'gut health stomach digestion digestive', 'bloating': 'gut health stomach gas bloated digestion digestive', 'constipation': 'gut health digestion digestive', 'diarrhea': 'gut health digestion digestive', 'depression': 'mood', 'cold-duration': 'flu immune immunity system', 'respiratory-infections': 'colds flu immune immunity system sick', 'joint-pain': 'knee joints sore arthritis', 'power-output': 'explosive jump', 'sprint-performance': 'speed', 'period-pain': 'cramps', 'skin-aging': 'wrinkles', 'bone-density': 'osteoporosis bones'
}
const FILLER = 'the for to of on in with my me is are does do what which that how can best good top help helps get getting more take taking supplement supplements safe women men'.split(' ')
const popular = ['muscle-strength', 'muscle-mass', 'sleep-quality', 'muscle-soreness', 'blood-pressure']
const topics = [
 ['Training', ['muscle-strength', 'muscle-mass', 'muscle-soreness', 'body-fat'], ['Strength', 'Mass', 'Soreness', 'Fat loss']],
 ['Health', ['blood-pressure', 'blood-glucose', 'ldl-cholesterol', 'body-weight'], ['BP', 'Glucose', 'LDL', 'Weight']],
 ['Mind', ['sleep-quality', 'memory', 'cognition', 'anxiety'], ['Sleep', 'Memory', 'Thinking', 'Anxiety']]
]
const PARTS = { effects: 'Effects', dose: 'Dose', safety: 'Safety', more: 'More' }

/* X is the index (data/index.js). One entry per supplement: r holds its benefit rows as
   [claim, grade, effect, studies, flags: 1 the count is a floor, 2 it gets worse, who it was found in if not people in general]. */
return function (X) {
 const dict = Object.fromEntries(X.list.map(d => [d.id, d]))
 X.list.forEach(d => {
  d.rows = (d.r || []).map(([id, g, e, studies, flags, who]) => ({ id, applies_to: who, type: 'benefit', claim: X.claims[id], grade: g, effect: EFFECTS[e], studies, min: !!(flags & 1), direction: flags & 2 ? 'worsens' : 'improves' }))
  d.names = tokens([d.name].concat(d.q || [])); d.all = d.names.concat(tokens(d.fq || [])); d.safe = tokens((d.sq || []).map(k => X.safety[k]))
 })
 const done = X.list.filter(d => d.r)
 const goals = Object.keys(X.claims).sort((a, b) => X.claims[a].localeCompare(X.claims[b]))
 const goalName = id => toSentence(X.claims[id])
 const goalFind = Object.fromEntries(goals.map(k => [k, tokens([X.claims[k], ...(goalAliases[k] || '').split(' ')])]))
 // One letter wrong, missing, extra or swapped (two in a long word): tried only when nothing else is found.
 const near = (a, b) => {
  const most = a.length > 7 ? 2 : 1; if (a.length < 5 || Math.abs(a.length - b.length) > most) return false
  const D = [...Array(a.length + 1)].map((_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) D[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] !== b[j - 1])); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) D[i][j] = Math.min(D[i][j], D[i - 2][j - 2] + 1) }
  return D[a.length][b.length] <= most
 }
 // "What helps with sleep" and "magnesium for sleep" are asked as "sleep" and "magnesium sleep". A word on its own always counts.
 const words = q => { const all = q.trim().split(/\s+/).map(normalize).filter(Boolean), w = all.filter(x => !FILLER.includes(x)); return w.length ? w : all }
 // "vitamins" finds what "vitamin" does
 const begins = (t, x) => t.startsWith(x) || (x.length > 4 && x.endsWith('s') && t.startsWith(x.slice(0, -1)))
 // Every word typed begins a word of the entry, or all of it together begins one of its names ("vitc", "omega3").
 const hit = (entry, q) => { const w = words(q); return w.length ? w.every(x => entry.some(t => begins(t, x))) || entry.some(t => t.startsWith(w.join(''))) : !q.trim() }
 const totals = d => ({ trials: d.n, floor: d.f, high: d.h, total: d.rows.length, backed: d.rows.filter(r => r.grade === 'A' || r.grade === 'B').length })
 const stats = id => (X.demo && X.demo[id]) || totals(dict[id])
 const pairsMemo = {}
 const pairs = id => pairsMemo[id] || (pairsMemo[id] = done.map(d => [d, d.rows.find(r => r.id === id)]).filter(p => p[1]).sort((a, b) => a[1].grade.localeCompare(b[1].grade) || b[1].studies - a[1].studies))

 // ---------- the home graph ----------
 const XS = X.xScale                                // a tenfold step in studies, in drawing units
 const scaleX = n => 46 + XS * Math.log10(n), scaleY = h => 174 - 156 * h      // h: from 0 to 1, how strong its best benefits are (build-site.js)
 const radius = t => 2.22 * Math.sqrt(t.total)
 const num = v => +v.toFixed(2)
 function homePoint(id) { const t = stats(id); return { x: scaleX(t.trials), y: scaleY(t.high), r: radius(t) } }
 function homeGraph(sel) {
  const point = key => {
   const on = sel === key, t = stats(key), name = dict[key].name, p = homePoint(key), w = name.length * 7.6 + 14
   const left = -w - p.r - 10, above = p.x + left < 50, tx = above ? (X.demo ? -w / 2 : 2 - w) : left, ty = above ? -p.r - 20 : ({ caffeine: X.demo ? -10 : 1, creatine: 0, ashwagandha: -2, bcaas: X.demo ? -10 : 0 })[key]
   const say = esc(`${name}${X.demo && X.demo[key] ? ', sample only' : ''}, ${least(t.trials, t.floor)} studies, ${t.backed} of ${t.total} supported outcomes`)
   return `<g class="sx-sample${on ? ' sx-chosen' : ''}" transform="translate(${num(p.x)},${num(p.y)})" tabindex="0" role="button" data-do="${on ? 'open' : 'pin'}:${key}" aria-label="${on ? 'Open' : 'Highlight'} ${say}">
<circle r="18" fill="transparent"/>${on ? halo(p.r) : `<circle class="sx-other-dot" r="${num(p.r)}"/>`}
<g class="sx-tag" transform="translate(${num(tx)} ${num(ty)})"><rect x="-2" y="-15" width="${num(w + 4)}" height="30" fill="transparent"/><rect class="sx-plot-name" y="-12" rx="5" width="${num(w)}" height="24"/><text class="sx-dot-label" y="5.6" x="${num(w / 2)}" text-anchor="middle">${esc(name)}</text></g></g>`
  }
  const backdrop = X.context
   ? X.context.map(([x, y, r, a]) => [scaleX(x), scaleY(y / 6), r, a])
   : X.around.map((id, i) => { const p = homePoint(id); return [p.x, p.y, p.r * .72, [.5, .62, .44, .56, .4, .66][i % 6]] })
  const c = homePoint(sel)
  return `<svg class="sx-scatter" viewBox="0 0 346 224" role="group" aria-label="${X.demo ? 'Sample plot' : 'Plot'} of human studies and strength of benefits">
<g class="sx-gridlines" aria-hidden="true">${[0, .2, .4, .6, .8, 1].map((h, i) => `<path d="M46 ${num(scaleY(h))}H322"${i % 2 ? ' class="sx-minor"' : ''}/>`).join('')}<text x="40" y="179" text-anchor="end">Low</text><text x="40" y="23" text-anchor="end">High</text>${[1, 10, 100, 1000].map(n => `<path d="M${num(scaleX(n))} 11V174" class="sx-minor"/><text x="${num(scaleX(n))}" y="196" text-anchor="middle">${fmt(n)}</text>`).join('')}<path class="sx-axis-line" d="M46 8V174H322"/></g>
<text class="sx-axis-title" aria-hidden="true" transform="translate(11,94) rotate(-90)" text-anchor="middle">Strength of benefits</text><text class="sx-axis-title" aria-hidden="true" x="184" y="219" text-anchor="middle">Human studies</text>
<g class="sx-context" fill="#98d7ec" aria-hidden="true" pointer-events="none">${backdrop.map(([x, y, r, a]) => `<circle cx="${num(x)}" cy="${num(y)}" r="${num(r)}" opacity="${a}"/>`).join('')}</g>
<path class="sx-guide-line" d="M46 ${num(c.y)}H${num(c.x)}V174"/>${X.plot.filter(k => k !== sel).map(point).join('')}${point(sel)}</svg>`
 }
 // before: as it stands in the page's HTML, waiting to be drawn in
 function homePlot(sel, before) {
  const t = stats(sel)
  return `<section class="sx-rank-card sx-overview-plot${before ? ' sx-before' : ''}" aria-label="Research and benefits">
<div class="sx-rank-title"><h2>Research vs. benefits</h2>${icBtn('indexinfo', 'info', 'How to read this chart')}</div>
<div class="sx-statistics"><div><strong id="sx-n-trials">${least(t.trials, t.floor)}</strong><span>Human studies</span></div><div><strong><b id="sx-n-backed">${t.backed}</b> <em>of</em> <b id="sx-n-total">${t.total}</b></strong><span>Supported outcomes</span></div></div>
${homeGraph(sel)}
<div class="sx-sample-note"><span><svg width="35" height="15" viewBox="0 0 35 15" aria-hidden="true" fill="#95bacf"><circle cx="3" cy="8" r="2.3"/><circle cx="12" cy="8" r="4"/><circle cx="27" cy="8" r="6.5"/></svg>Outcomes reviewed</span></div></section>`
 }

 // ---------- the directory ----------
 const entry = (d, worry) => d.r
  ? btn('open:' + d.id + (worry ? ':safety' : ''), `${tag(d)}<span class="sx-dirtext">${esc(d.name)}</span><span class="sx-dir-count">${worry ? 'Safety' : least(d.n, d.f) + (d.n === 1 && !d.f ? ' study' : ' studies')}</span>${icon('more', 18)}`, 'sx-diritem')
  : btn('pending:' + d.id, `${tag(d)}<span class="sx-dirtext">${esc(d.name)}</span><span class="sx-dir-count">Pending</span>${icon('more', 18)}`, 'sx-diritem sx-pending')
 const moreRows = (all, extra) => all <= 0 && !extra ? '' : `<div class="sx-more-rows">${all > extra ? btn('expand', icon('plus', 19) + 'More supplements', 'sx-softbtn sx-expand-list', 'aria-label="Show more supplements"') : ''}${extra ? btn('collapse', 'Show less', 'sx-shrink-list') : ''}</div>`
 const goalItem = k => { const n = pairs(k).length; return btn('goal:' + k, `<span>${esc(goalName(k))}</span><small>${n} ${n === 1 ? 'match' : 'matches'}</small>${icon('more', 18)}`, 'sx-goalitem') }
 const EMPTY = '<div class="sx-empty">No matches yet. Try “sleep” or “creatine”.</div>'
 // kind: supplements, goals, or (in a sheet) both and onlygoals
 function directory(q, kind, extra) {
  const asked = !!q.trim(), both = kind === 'both' || (asked && kind !== 'onlygoals')
  if (kind === 'goals' && !asked) return goalPanel
  let supp = '', gl = '', guess = [], worry = []
  if (both || kind === 'supplements') {
   let list = X.list
   if (asked) {
    const w = words(q).join(''), rank = d => { const n = normalize(d.name); return n.startsWith(w) ? 0 : n.includes(w) || d.names.some(t => t.startsWith(w)) ? 1 : 2 }
    // A goal's own words ("sleep") lead to the goal, not to whichever supplement has a product named after it.
    const goalToo = goals.some(k => hit(goalFind[k], q))
    list = X.list.filter(d => hit(goalToo ? d.names : d.all, q))
    // A worry ("hair loss", "kidneys") is a safety question: those supplements say so, and open on it.
    if (!X.demo) worry = X.list.filter(d => !list.includes(d) && hit(d.safe, q.trim().replace(/(\w{4})s$/, '$1')))
    if (!list.length && !worry.length && !goalToo) list = X.list.filter(d => hit(d.all.concat(...d.rows.map(r => goalFind[r.id])), q))      // "melatonin sleep"
    if (!X.demo && !list.length && !worry.length && !goalToo) {
     worry = X.list.filter(d => hit(d.all.concat(d.safe), q))      // "creatine hair"
     const a = words(q).join(''); if (!worry.length) list = X.list.filter(d => d.names.some(t => near(a, t))); if (!worry.length && !list.length) guess = goals.filter(k => tokens([X.claims[k]]).some(t => near(a, t)))
    }
    if (!X.demo) list = list.map((d, i) => [rank(d), i, d]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2])
   } else list = X.list.slice(0, kind === 'both' ? X.first : X.first + extra)
   supp = list.map(d => entry(d)).join('')
   if (supp && !asked && kind !== 'both') supp += moreRows(X.list.length - X.first, extra)
  }
  if (both || kind === 'onlygoals') gl = popular.concat(goals.filter(k => !popular.includes(k))).filter(k => X.claims[k] && (guess.length ? guess.includes(k) : hit(goalFind[k], q))).map(goalItem).join('')
  return (supp ? (both ? '<h3 class="sx-eyebrow">Supplements</h3>' : '') + '<div class="sx-dirlist">' + supp + '</div>' : '') + (gl ? (both ? '<h3 class="sx-eyebrow">Goals</h3>' : '') + '<div class="sx-goallist">' + gl + '</div>' : '') + (worry.length ? '<h3 class="sx-eyebrow">Safety</h3><div class="sx-dirlist">' + worry.map(d => entry(d, 1)).join('') + '</div>' : '') || EMPTY
 }
 function matrixRows(topic, extra) {
  const [, keys] = topics[topic], cell = (d, k) => d.rows.find(r => r.id === k)
  const count = (d, g) => keys.filter(k => { const r = cell(d, k); return r && g.includes(r.grade) }).length
  const all = done.filter(d => X.demo || keys.some(k => cell(d, k))).sort((a, b) => count(b, 'AB') - count(a, 'AB') || count(b, 'A') - count(a, 'A') || count(b, 'C') - count(a, 'C'))
  return { all: all.length, html: all.slice(0, X.first + extra).map(d => `<div class="sx-mxrow">${btn('open:' + d.id, bottle(d.id) + '<span>' + esc(d.name) + '</span>', 'sx-mxname')}${keys.map(k => { const r = cell(d, k); return r ? btn('open:' + d.id + ':' + k, grade(r), 'sx-tilebadge', `aria-label="${esc(d.name)}, ${esc(X.claims[k])}, grade ${r.grade}, ${effect(r)}${r.applies_to ? ', ' + esc(r.applies_to) : ''}"`) : '<span class="sx-unrated" role="img" aria-label="Not reviewed">–</span>' }).join('')}</div>`).join('') }
 }
 function matrix(topic, extra) {
  const [, keys, labels] = topics[topic]
  return `<div class="sx-mxrow sx-matrix-head"><span>Supplement</span>${keys.map((k, i) => btn('goal:' + k, `${glyph(k)}<span>${labels[i]}</span>`, 'sx-mhead', `aria-label="Compare ${esc(X.claims[k])}"`)).join('')}</div>${matrixRows(topic, extra).html}`
 }
 const goalPanel = (topic, extra) => `<div class="sx-dark-surface sx-compare-panel"><div class="sx-tabs" id="sx-topics" role="group" aria-label="Goal type">${topics.map(([t], i) => tab('topic:' + i, t, i === topic)).join('')}</div><div class="sx-matrix" id="sx-matrix">${matrix(topic, extra)}</div>
<div class="sx-matrix-guide">${infoLink('Grade key')}<span>? Too few studies</span><span>– Unreviewed</span></div></div><div id="sx-matrix-more">${X.demo ? '' : moreRows(matrixRows(topic, 0).all - X.first, extra)}</div>${btn('allgoals', icon('grid', 18) + 'All ' + goals.length + ' goals', 'sx-softbtn sx-all-link')}`
 const choices = S => { const h = directory(S.q, S.mode, S.more); return typeof h === 'function' ? h(S.topic, S.gmore) : h }
 const searchBox = (id, q, what = 'supplements or goals', hint = 'Supplement or goal') => `<label class="sx-find">${icon('search', 22)}<input aria-label="Search ${what}" type="search" id="${id}" value="${esc(q)}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="${hint}"></label>`
 const kinds = S => tab('mode:supplements', 'Supplements', S.mode === 'supplements') + tab('mode:goals', 'Goals', S.mode === 'goals')
 const footer = `${infoLink('How grades work')}<span>For education only</span>`
 const home = (S, before) => `<div class="sx-titleblock" data-step="1"><h1 id="sx-title" tabindex="-1">Supplement Research Index</h1></div>
<div class="sx-combined-layout"><div class="sx-overview" id="sx-overview" data-step="2">${homePlot(S.plot, before)}</div>
<div class="sx-island sx-main-island" id="sx-dir" data-step="3">${searchBox('sx-q', S.q)}<div class="sx-tabs sx-kinds" id="sx-kinds" role="group" aria-label="Browse by"${S.q.trim() ? ' hidden' : ''}>${kinds(S)}</div><div id="sx-choices">${choices(S)}</div></div></div><footer data-step="4">${footer}</footer>`

 // ---------- one supplement ----------
 const plotMax = d => { const p = benefits(d).filter(plotted); return p.length ? 20 * Math.ceil(Math.max(...p.map(r => r.studies)) / 20) || 20 : 20 }
 function dotPoint(d, r) { return plotted(r) ? { x: 82 + 245 * r.studies / plotMax(d), y: 154 - 34 * PLOTTED.indexOf(r.effect), r: 6.5 } : null }
 function detailGraph(d, r) {
  const pts = benefits(d).filter(plotted), max = plotMax(d), on = pts.includes(r), c = on && dotPoint(d, r)
  const dot = v => { const p = dotPoint(d, v); return `<g class="sx-sample${v === r ? ' sx-chosen' : ''}" data-do="dot:${v.id}" transform="translate(${num(p.x)},${num(p.y)})" role="button" tabindex="0" aria-label="${esc(label(v))}, ${effect(v)}, ${nstud(v)}"><circle r="14" fill="transparent"/>${v === r ? halo(6.5) : '<circle r="4.7" class="sx-other-dot"/>'}</g>` }
  let name = ''
  if (on) {
   const w = label(r).length * 7.2 + 15, tx = Math.max(80, Math.min(340 - w, c.x > 207 ? c.x - w - 8 : c.x + 9)), ty = c.y < 45 ? c.y + 17 : c.y - 17
   name = `<g class="sx-sample sx-chosen sx-focus-name sx-tag" data-do="read:${r.id}" transform="translate(${num(tx)},${num(ty)})" role="button" aria-label="Read about ${esc(label(r))}" tabindex="0"><rect class="sx-plot-name" y="-11.5" rx="5" width="${num(w)}" height="23"/><text class="sx-dot-label" x="${num(w / 2)}" y="5.5" text-anchor="middle">${esc(label(r))}</text></g>`
  }
  return `<svg class="sx-scatter" role="group" viewBox="0 0 346 201" aria-label="${esc(d.name)} outcomes by effect size and number of studies"><g class="sx-gridlines" aria-hidden="true">${['None', 'Tiny', 'Small', 'Moderate', 'Large'].map((n, i) => `<path d="M82 ${154 - i * 34}H327"/><text x="70" y="${159 - i * 34}" text-anchor="end">${n}</text>`).join('')}${[0, 1, 2, 3, 4].map(i => `<path class="sx-minor" d="M${82 + i * 245 / 4} 18V154"/><text x="${82 + i * 245 / 4}" y="175" text-anchor="middle">${max * i / 4}</text>`).join('')}<path d="M82 18V154H327" class="sx-axis-line"/></g>
<text class="sx-axis-title" aria-hidden="true" x="204" y="197" text-anchor="middle">Number of studies</text>${on ? `<path class="sx-guide-line" d="M82 ${num(c.y)}H${num(c.x)}V154"/>` : ''}${pts.length ? '' : '<text class="sx-axis-title" x="204" y="91" text-anchor="middle">Too few studies to plot</text>'}${pts.filter(v => v !== r).map(dot).join('')}${on ? dot(r) : ''}${name}</svg>${on ? '' : btn('read:' + r.id, `${esc(label(r))} · ${effect(r)} ${icon('more', 15)}`, 'sx-unplotted')}`
 }
 const detailPlot = (d, r) => `<section class="sx-rank-card sx-detail-plot" data-step="2" aria-label="Effect size and number of studies"><div class="sx-rank-title"><h2>Effect size vs. studies</h2>${icBtn('plotinfo', 'info', 'Reading the effect size chart')}</div><div id="sx-detail-graph">${detailGraph(d, r)}</div></section>`
 const nearby = (d, r) => { const max = plotMax(d); return benefits(d).filter(p => plotted(p) && p.effect === r.effect && Math.abs(r.studies - p.studies) <= max * .075) }
 // first: the outcome a grade was tapped for. It leads the table.
 const firstRow = (d, claim) => { const r = claim && rowOf(d, claim); return r && r.type === 'benefit' ? r : benefits(d).find(v => !worse(v)) || benefits(d)[0] }
 function table(d, r, claim) {
  const first = claim && rowOf(d, claim), list = benefits(d)
  if (first && first.type === 'benefit') list.sort((a, b) => (b === first) - (a === first))
  return `<div class="sx-rows"><div class="sx-table-head"><span>Outcome</span>${btn('effectskey', 'Effect size' + icon('info', 15), 'sx-guide sx-effect-key-button')}${infoLink('Grade')}<span></span></div>${list.map(x => btn('outcome:' + x.id, `<span class="sx-what">${esc(label(x))}<small>${nstud(x)}${x.applies_to ? ' · ' + esc(x.applies_to) : ''}</small></span><span class="sx-effect">${effectMark(x)}<span>${effect(x)}</span></span>${grade(x)}${icon('more', 15)}`, 'sx-data-row' + (x === r ? ' sx-active' : ''))).join('')}</div>`
 }
 const links = a => a.map(s => `<a class="sx-reference" href="${esc(s.u)}" rel="noopener noreferrer" target="_blank"><span>${esc(s.n)} · ${esc(s.y === 'other' ? 'study' : s.y).replaceAll('_', ' ')}</span>${esc(s.t)}</a>${s.c ? '<p class="sx-footnote">Funding or conflicts · ' + esc(s.c) + '</p>' : ''}${s.k ? '<p class="sx-footnote">' + esc(s.k) + '</p>' : ''}`).join('')
 const accordion = (t, b, src = []) => `<details><summary>${esc(t)}${icon('plus', 16)}</summary><div class="sx-fold">${esc(b)}${src.length ? '<details><summary>Sources (' + src.length + ')' + icon('plus', 16) + '</summary><div>' + links(src) + '</div></details>' : ''}</div></details>`
 function practical(d, part) {
  const s = d.safety, a = d.dosing
  if (part === 'dose') return `<div class="sx-copy"><p class="sx-fineprint">Study amounts are for context. Check with your clinician before choosing a dose.</p>${field('Safety first', d.note)}${field(d.id === 'vitamin-d' ? 'Intake and study doses' : 'Studied doses', a.typical)}${field('Timing', a.timing)}${field('With food', a.with_food)}${btn('part:safety', 'See safety &#38; interactions', 'sx-softbtn')}</div>`
  if (part === 'safety') return '<div class="sx-copy">' + safety(d).map(r => btn('read:' + r.id, `<span>${esc(label(r))}<small>${esc(r.safety_label)}${r.applies_to ? ' · ' + esc(r.applies_to) : ''}</small></span>${grade(r)}`, 'sx-safeRow')).join('') + field('Talk to a clinician first', s.talk_to_clinician_first) + field('Side effects', s.side_effects) + field('Interactions', s.interactions) + field('Upper limit', s.upper_limit) + '</div>'
  return `<div class="sx-extras">${d.forms.length ? '<h3 class="sx-eyebrow">Forms compared</h3>' + d.forms.map(f => accordion(f.f, f.w, f.s)).join('') : ''}${d.myths.length ? '<h3 class="sx-eyebrow">Common myths</h3>' + d.myths.map(m => accordion('“' + m.c.replace(/\.$/, '') + '”', m.r, m.s)).join('') : ''}</div>`
 }
 const panel = (d, S) => S.part === 'effects' ? table(d, rowOf(d, S.focus), S.claim) : practical(d, S.part)
 const profile = (d, S) => `<div class="sx-profile-layout"><div class="sx-summary"><div class="sx-profile-intro" data-step="1"><div class="sx-shelf sx-one" aria-hidden="true">${bottle(d.id)}</div><div><h1 id="sx-name" tabindex="-1">${esc(dict[d.id].name)}</h1><p>${esc(d.line)}</p></div></div>${detailPlot(d, rowOf(d, S.focus))}</div>
<div class="sx-island sx-data sx-dark-surface" id="sx-data" data-step="3"><div class="sx-tabs sx-section-tabs" id="sx-parts" role="group" aria-label="${esc(dict[d.id].name)}">${Object.entries(PARTS).map(([k, n]) => tab('part:' + k, n, S.part === k)).join('')}</div><div id="sx-panel">${panel(d, S)}</div></div></div><footer data-step="4">${footer}</footer>`

 // ---------- the sheets ----------
 const effectGuide = () => `<p>More filled bars mean a larger average change. The letter grade also takes the strength of the evidence into account.</p><div class="sx-key sx-effect-key">${[['large', 'Three bars. The average effect was large.'], ['moderate', 'Two bars. For example, improved strength with creatine.'], ['small', 'One bar. For example, the extra muscle gained with creatine.'], ['trivial', 'A change too small to matter in practice.'], ['none', 'Studies found no clear effect.'], ['mixed', 'The studies disagree.'], ['too_little_research', 'There isn’t enough evidence to estimate an effect.']].concat(X.demo ? [] : [['moderate', 'The outcome moved the wrong way. The bars show by how much.', 'worsens']]).map(([e, t, direction]) => `<div>${effectMark({ effect: e, direction })}<span>${effect({ effect: e, direction })}<small>${t}</small></span></div>`).join('')}</div>`
 const guide = () => `<p>Each grade applies to one outcome. It combines the amount of research, how well the findings agree, and the size of the effect.</p><div class="sx-key">${[['A', 'Many studies agree on at least a moderate benefit.'], ['B', 'Good support, with a smaller or less consistent benefit.'], ['C', 'Early, small or conflicting results.'], ['D', 'No meaningful benefit found, or too little research to judge. Check the effect label.'], ['F', 'Evidence suggests the outcome gets worse.']].map(([g, t]) => '<div>' + grade({ grade: g }) + t + '</div>').join('')}</div>${field('Effect size', `Small, moderate and large describe the average change. “Mixed” means studies disagree. “No effect” means no clear benefit was found. ${X.demo ? 'In Compare, a' : 'A'} question mark highlights a D grade caused by too few studies. A dash marks an unreviewed outcome.`)}${field('Study counts', 'Several outcomes can come from the same studies. Each row shows the count for that outcome only. Open the research for how it was counted.' + (X.demo ? '' : ' A plus sign means there are at least that many.'))}${field('Safety', 'Safety questions have their own labels and apply to the groups and doses studied.' + (X.demo ? '' : ' Caution covers anything from mild side effects to rare, deadly ones, so read the line under each question.'))}<p class="sx-fineprint">These ${X.demo ? 'draft grades are part of the Bodymath pilot. They' : 'grades'} are for education only.</p>`
 const indexInfo = () => `<p>This ${X.demo ? 'sample ' : ''}chart compares how much a supplement has been studied with how strong its benefits are. Select a labeled dot to see its counts, then select it again to open its entry.</p>${field('Human studies', 'Farther right means more studies. Each step on this scale is ten times the previous one. ' + (X.demo ? 'Pilot totals are reported trial counts and have not been independently checked for duplicate studies.' : `Totals come from one PubMed search per supplement for randomized human trials with its name in the title (${X.searched}). It misses some trials, and follow-up papers from one trial can count more than once. A plus sign means we found more trials for a single benefit than that search did, so we show the higher number.`))}${field('Strength of benefits', X.demo ? 'Higher dots have more outcomes graded A or B.' : 'Higher dots have stronger benefits. We take each supplement’s three best and weigh each one by its grade and the size of its effect, so one big, well-proven benefit counts for more than many small ones. Some only apply to certain people, and blood markers aren’t counted. High is a little above the best score here, not a perfect score.')}${field('Supported outcomes', 'The number at the top right counts every benefit graded A or B, however small. It includes lab measurements.')}${field('Dot size', 'Larger dots mean more outcomes reviewed. Safety questions are counted separately.')}${X.demo ? field('Sample data', 'Creatine and BCAAs use the pilot figures. Caffeine, ashwagandha and the faint background dots illustrate the layout only.') : field('Faint dots', `To keep the chart easy to read, it shows ${X.plot.length + X.around.length} well-known supplements. All ${done.length} are in the list.`)}<div class="sx-total-table"><div><span>${X.demo ? 'Pilot entry' : 'Supplement'}</span><span>Studies</span><span>A or B</span></div>${done.map(d => { const t = totals(d); return btn('open:' + d.id, `<span>${esc(d.name)}</span><span>${least(t.trials, t.floor)}</span><span>${t.backed} of ${t.total}</span>`) }).join('')}</div>`
 const compare = id => { const p = pairs(id); return `<div class="sx-compare-heading"><h2>${esc(goalName(id))}</h2>${infoLink()}</div><div class="sx-matchlist">${p.map(([d, r]) => btn('open:' + d.id + ':' + id, `${grade(r)}<span class="sx-bodyname">${esc(d.name)}<small>${nstud(r)}${r.applies_to ? ' · ' + esc(r.applies_to) : ''}</small></span><span class="sx-effect">${meter(r)}${effect(r)}</span>${icon('more', 18)}`, 'sx-matchrow')).join('')}</div>${p.length < done.length ? `<p class="sx-footnote">Showing ${p.length} of ${done.length} supplements. The others haven’t been reviewed for this outcome.</p>` : ''}` }
 const pending = d => `<div class="sx-planned-entry">${bottle(d.id)}<p>Review pending</p></div>${field('Research question', d.question)}${d.q && d.q.length ? field('Related searches', d.q.slice(0, 5).join(' · ')) : ''}<p class="sx-footnote">Study counts and grades will appear here once the review is complete.</p>`
 const readPart = (r, i) => i === 0
  ? `<p>${esc(r.plain_english)}</p>${field('In practice', r.real_life)}${field('Why this grade', r.grade_reason)}${field('Caveats', r.counter_evidence)}`
  : i === 1 ? field('Measured effect', r.effect_number) + field('How studies were counted', r.studies_basis) + field('Participants', r.participants && fmt(r.participants)) + field('Dose studied', r.dose) + field('Duration', r.duration) + r.groups.map(g => accordion(g.group, g.finding)).join('')
  : `<p class="sx-footnote">Reviews can include many individual studies.</p>${links(r.s)}${r.cs.length ? '<h3>Other findings</h3>' + links(r.cs) : ''}`
 const read = (r, i) => `<div class="sx-rsummary">${grade(r)}<span>${effect(r)}${r.type !== 'safety' && !worse(r) && ['small', 'moderate', 'large'].includes(r.effect) ? ' effect' : ''} · ${nstud(r)}</span></div>${r.applies_to ? '<p class="sx-subtle">' + esc(r.applies_to) + '</p>' : ''}<div class="sx-tabs" id="sx-subs" role="group" aria-label="Research details">${['Summary', 'Numbers', 'Sources'].map((n, k) => tab('sub:' + k, n, i === k)).join('')}</div><div class="sx-readcopy" id="sx-read">${readPart(r, i)}</div>`
 // what a sheet holds: { over, title, body, dark }
 function sheet(s, S, d) {
  const name = d && dict[d.id].name, site = 'Supplement Research Index'
  switch (s.kind) {
   case 'pending': return { over: site, title: dict[s.id].name, body: pending(dict[s.id]) }
   case 'dots': return { over: name, title: 'Select an outcome', dark: 1, body: '<div class="sx-dotlist">' + nearby(d, rowOf(d, s.id)).map(x => btn('pick:' + x.id, '<span>' + esc(label(x)) + '<small>' + effect(x) + ' · ' + nstud(x) + '</small></span>' + grade(x), 'sx-safeRow')).join('') + '</div>' }
   case 'indexinfo': return { over: site, title: 'Research vs. benefits', body: indexInfo() }
   case 'plotinfo': return { over: site, title: 'Reading the chart', dark: 1, body: `<p>Each dot represents one outcome. Higher dots show larger effects. Dots farther right have more studies.</p><p>Tap a dot to identify an outcome. Select the highlighted name to open its research. Nearby dots can share one picker.</p><p>${X.demo ? 'Mixed and under-researched results have' : 'Outcomes that are mixed, got worse or have too few studies have'} no single effect size to plot. You’ll find them in the table.</p>` }
   case 'effectskey': return { over: site, title: 'Effect size', dark: 1, body: effectGuide() }
   case 'guide': return { over: site, title: 'How grades work', dark: S.page === 'profile' || S.mode === 'goals', body: guide() }
   case 'search': return { over: site, title: 'Search the index', body: searchBox('sx-pq', s.q || '') + '<div id="sx-popup">' + directory(s.q || '', 'both') + '</div>' }
   case 'allgoals': return { over: site, title: 'Choose a goal', body: searchBox('sx-pq', s.q || '', 'goals', 'Search goals') + '<div id="sx-popup">' + directory(s.q || '', 'onlygoals') + '</div>' }
   case 'goal': return { over: 'Compare supplements', title: goalName(s.id), body: compare(s.id) }
   case 'read': { const r = rowOf(d, s.id); return { over: name, title: label(r), dark: 1, body: read(r, s.sub || 0) } }
   case 'error': return { over: site, title: 'Couldn’t open ' + dict[s.id].name, body: `<p>Check your connection, then try again.</p><p>${btn('open:' + s.id + (s.claim ? ':' + s.claim : ''), 'Try again', 'sx-softbtn')}</p>` }
  }
 }
 const sheetHTML = v => `<div class="sx-modal-head"><div><div class="sx-eyebrow">${esc(v.over)}</div><h2 id="sx-sheet-title" tabindex="-1">${esc(v.title)}</h2></div>${icBtn('close', 'close', 'Close', 'sx-raised')}</div><div class="sx-modal-body" tabindex="0">${v.body}</div>`

 return { X, dict, done, topics, BATCH, stats, least, home, homePlot, homeGraph, homePoint, homeOrigin: { x: 46, y: 174 }, detailOrigin: { x: 82, y: 154 }, choices, directory, matrix, matrixRows, moreRows, kinds, footer, profile, detailGraph, dotPoint, panel, table, firstRow, nearby, rowOf, readPart, sheet, sheetHTML, icon, label, effect, benefits, claims: X.claims }
}
})
