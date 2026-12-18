# Rebuilds .impeccable/design.json (the DESIGN.md sidecar) from DESIGN.md.
# Run after any DESIGN.md change:  python3 tools/design/build-design-json.py .
# Narrative, rules, dos/donts are copied verbatim from DESIGN.md; colour metadata, tonal ramps (OKLCH),
# tiers, motion/shadow/breakpoint extensions and the component snippets live in this file.
# If you add a token, rule or component to DESIGN.md, update the matching table here too.
import re, json, math, datetime, sys
root = sys.argv[1]
src = open(root + '/DESIGN.md').read()
fm, body = src.split('---\n', 2)[1], src.split('---\n', 2)[2]

# --- colors from frontmatter (simple parse, flat "key: "#hex"" lines under colors:) ---
colors = {}
sec = None
for line in fm.splitlines():
    if re.match(r'^\S', line): sec = line.rstrip(':')
    m = re.match(r'^  ([a-z0-9-]+): "(#[0-9a-f]{6})"$', line)
    if sec == 'colors' and m: colors[m.group(1)] = m.group(2)
typo = [m.group(1) for m in re.finditer(r'^  ([a-z-]+):$', fm.split('typography:')[1].split('rounded:')[0], re.M)]

# --- OKLCH helpers ---
def srgb_to_lin(c): return c/12.92 if c <= 0.04045 else ((c+0.055)/1.055)**2.4
def lin_to_srgb(c): return 12.92*c if c <= 0.0031308 else 1.055*c**(1/2.4)-0.055
def hex_to_oklch(h):
    r,g,b = [srgb_to_lin(int(h[i:i+2],16)/255) for i in (1,3,5)]
    l=0.4122214708*r+0.5363325363*g+0.0514459929*b; m=0.2119034982*r+0.6806995451*g+0.1073969566*b; s=0.0883024619*r+0.2817188376*g+0.6299787005*b
    l,m,s=[x**(1/3) for x in (l,m,s)]
    L=0.2104542553*l+0.7936177850*m-0.0040720468*s; a=1.9779984951*l-2.4285922050*m+0.4505937099*s; bb=0.0259040371*l+0.7827717662*m-0.8086757660*s
    return L, math.hypot(a,bb), math.degrees(math.atan2(bb,a))%360
def oklch_to_hex(L,C,H):
    for _ in range(40):
        a=C*math.cos(math.radians(H)); b=C*math.sin(math.radians(H))
        l=(L+0.3963377774*a+0.2158037573*b)**3; m=(L-0.1055613458*a-0.0638541728*b)**3; s=(L-0.0894841775*a-1.2914855480*b)**3
        rgb=[4.0767416621*l-3.3077115913*m+0.2309699292*s,-1.2684380046*l+2.6097574011*m-0.3413193965*s,-0.0041960863*l-0.7034186147*m+1.7076147010*s]
        if all(-1e-4<=x<=1.0001 for x in rgb): break
        C*=0.92
    return '#'+''.join('%02x'%round(max(0,min(1,lin_to_srgb(max(0,min(1,x)))))*255) for x in rgb)
def ramp(h):
    L,C,H = hex_to_oklch(h)
    out=[]
    for i,t in enumerate([0.15,0.26,0.37,0.48,0.60,0.72,0.84,0.95]):
        k = 1 - abs(t-0.55)/0.55*0.7   # reduce chroma toward the ends
        out.append(oklch_to_hex(t, C*max(0.25,k), H))
    return out

names = {
 'daylight-sky':('neutral','Daylight Sky','Page background and the starfield base.'),
 'midnight-ink':('neutral','Midnight Ink','All text, accent text included; info popover fill.'),
 'dusk-ink':('neutral','Dusk Ink','Secondary copy: descriptions, answer paragraphs, FAQ bodies.'),
 'haze':('neutral','Haze','Units, hints, end labels; passes AA on Paper and Island only.'),
 'far-star':('neutral','Far Star','[Legacy] Home footnote only (2.60:1 on sky); decorative, non-essential marks.'),
 'outline-ink':('neutral','Outline Ink','Pixel icons and outlines on meters, bars and pins.'),
 'island':('neutral','Island','Calculator sections and the home panel.'),
 'paper':('neutral','Paper','Tiles, inputs, toggles and cards inside an island.'),
 'orbit-track':('neutral','Orbit Track','Tab tracks, slider tracks, bar backgrounds.'),
 'hairline':('neutral','Hairline','Table and divider lines on the daylight theme.'),
 'starlight-lavender':('primary','Starlight Lavender','The accent: selection, main action, the answer.'),
 'starlight-edge':('primary','Starlight Edge','1px border on lavender things; selected border; answer card border.'),
 'starlight-lip':('primary','Starlight Lip','Solid lip under lavender pressables; dropdown caret.'),
 'nebula-wash':('primary','Nebula Wash','Pale lavender fill behind the answer and selected choices.'),
 'dusk-lavender':('secondary','Dusk Lavender','Data color: BMR bar, loader monogram.'),
 'comet-violet':('secondary','Comet Violet','[Legacy] Only light-purple text: @trainbloom handle (3.79:1 on sky, fails AA) and VO2 test toggle.'),
}
TIER = {'comet-violet':'legacy','far-star':'legacy','island-edge':'legacy','island-lip':'legacy','tile-edge':'legacy','tile-lip':'legacy','tile-hover':'legacy','tab-lip':'default',
        'quiet-edge':'calculator','quiet-lip':'calculator','quiet-hover':'calculator','quiet-line':'calculator','field-edge':'calculator','faq-divider':'calculator','answer-underline':'calculator',
        'daylight-sky':'principle','midnight-ink':'principle','starlight-lavender':'principle','starlight-edge':'principle','starlight-lip':'principle','nebula-wash':'principle'}
colorMeta = {}
for k,h in colors.items():
    role, disp, purpose = names.get(k, ('status' if k.startswith('status') else ('signal' if k.startswith('flare') else 'neutral'),
                                        ' '.join(w.capitalize() for w in k.split('-')), None))
    e = {'role': role, 'displayName': disp, 'canonical': h, 'tonalRamp': ramp(h)}
    if purpose: e['purpose'] = purpose
    e['tier'] = TIER.get(k, 'default')
    colorMeta[k] = e

typePurpose = {
 'brand-title':'The "✦ bodymath.io" wordmark; fixed in place across pages.',
 'page-title':"A calculator's H1, centred under its pixel icon.",
 'section-title':'"Your body", "Your activity", "Your results" at the top of each island (32px on phones).',
 'title':'Results sub-heads, "Next up" headings, learn headings.',
 'answer':'The one main number; clamp(56px, 15vw, 72px).',
 'stat-value':'Supporting numbers in stat cards.',
 'body':'Descriptions, FAQ answers, method bodies.',
 'label':'Field labels, sentence case, centred (18px on phones).',
 'label-caps':'Result keys in uppercase.',
 'button':'Primary button text, uppercase (0.06em tracking on phones; 28px on phones).',
 'button-small':'Small buttons (Next up, Learn), uppercase.',
 'control':'Tabs, toggles, nav tab, uppercase.',
 'question':'FAQ questions and method rows, uppercase.',
 'input':'Typed numbers (24px on phones).',
 'reading-sans':'[Legacy] Poppins on Supplement Check, privacy and Google sign-in only. Never in new work; replacing it needs approval.',
}
typographyMeta = {k: {'displayName': ' '.join(w.capitalize() for w in k.split('-')), 'purpose': typePurpose[k]} for k in typo}

# --- narrative, verbatim ---
ov = body.split('## Overview')[1].split('## Colors')[0]
north = re.search(r'\*\*Creative North Star: "([^"]+)"\*\*', ov).group(1)
ov_text = ov.split('### How to read this document')[0]
ov_paras = [p.strip() for p in ov_text.strip().split('\n\n')[1:] if p.strip()]
key = [l[2:].strip() for l in ov.split('**Key Characteristics:**')[1].strip().splitlines() if l.startswith('- ')]
rules = []
for secname, tag in [('## Colors','colors'),('## Typography','typography'),('## Elevation & Depth','elevation')]:
    part = body.split(secname)[1].split('\n## ')[0]
    for m in re.finditer(r'\*\*(The [^*]+? Rule)\.\*\* ([^\n]+)', part):
        rules.append({'name': m.group(1), 'body': m.group(2), 'section': tag})
dd = body.split("## Do's and Don'ts")[1]
dos = [l[2:].strip() for l in dd.split('### Do:')[1].split("### Don't:")[0].strip().splitlines() if l.startswith('- ')]
donts = [l[2:].strip() for l in dd.split("### Don't:")[1].split('\n## ')[0].strip().splitlines() if l.startswith('- ')]

CHECK = '<svg viewBox="0 0 12 12" width="10" height="10" shape-rendering="crispEdges" aria-hidden="true"><path fill="#1d1b2e" d="M9 2h2v2H9zM8 4h2v2H8zM7 5h2v2H7zM6 6h2v2H6zM5 7h2v2H5zM4 8h2v2H4zM3 7h2v2H3zM2 6h2v2H2zM1 5h2v2H1z"/></svg>'
ARROW = '<svg class="ds-tile-ar" width="10" height="10" viewBox="0 0 5 5" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M2 0h3v1h-3zM3 1h2v1h-2zM2 2h1v1h-1zM4 2h1v1h-1zM1 3h1v1h-1zM0 4h1v1h-1z"/></svg>'
VT = '"VT323", "Courier New", monospace'; J10 = '"Jersey 10", "VT323", "Courier New", monospace'
components = [
 {'name':'Primary Button','kind':'button','refersTo':'button-primary','description':'The lavender key cap: Calculate and Save. The only loud pressable on a page.',
  'html':'<button class="ds-btn">Calculate</button>',
  'css':f'.ds-btn {{ font-family: {VT}; font-size: 26px; line-height: 1; letter-spacing: .14em; text-transform: uppercase; color: #1d1b2e; background: #bcb2f6; border: 1px solid #aa9ff0; border-radius: 12px; padding: 11px 30px 10px; box-shadow: 0 4px 0 #8c80dc; cursor: pointer; }} .ds-btn:hover {{ filter: brightness(1.03); }} .ds-btn:active {{ transform: translateY(3px); box-shadow: 0 1px 0 #8c80dc; }} .ds-btn:focus-visible {{ outline: 2px solid #8c80dc; outline-offset: 2px; }}'},
 {'name':'Small Button','kind':'button','refersTo':'button-small','description':'Same key cap at 20px for "Next up" and learn links.',
  'html':'<a class="ds-btn-sm" href="#">Get my protein target ▸</a>',
  'css':f'.ds-btn-sm {{ display: inline-block; font-family: {VT}; font-size: 20px; line-height: 1; letter-spacing: .14em; text-transform: uppercase; text-decoration: none; color: #1d1b2e; background: #bcb2f6; border: 1px solid #aa9ff0; border-radius: 12px; padding: 8px 18px 7px; box-shadow: 0 4px 0 #8c80dc; }} .ds-btn-sm:hover {{ filter: brightness(1.03); }} .ds-btn-sm:active {{ transform: translateY(3px); box-shadow: 0 1px 0 #8c80dc; }} .ds-btn-sm:focus-visible {{ outline: 2px solid #8c80dc; outline-offset: 2px; }}'},
 {'name':'Choice Toggle','kind':'chip','refersTo':'choice-toggle','description':'Segmented options: flat white tiles; selected gets wash, ring and a pixel check.',
  'html':f'<div class="ds-seg"><button class="ds-opt" aria-pressed="true"><span class="ds-chk">{CHECK}</span>Imperial (lbs)</button><button class="ds-opt" aria-pressed="false">Metric (kg)</button></div>',
  'css':f'.ds-seg {{ display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }} .ds-opt {{ display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; font-family: {VT}; font-size: 20px; line-height: 1; letter-spacing: .14em; text-transform: uppercase; color: #1d1b2e; background: #fff; border: 1px solid #c9cad2; border-radius: 12px; cursor: pointer; }} .ds-opt:hover {{ border-color: #b8b9c3; }} .ds-opt:focus-visible {{ outline: 2px solid #bcb2f6; outline-offset: 2px; }} .ds-opt:active {{ background: #eeedfc; }} .ds-opt[aria-pressed="true"] {{ background: #eeedfc; border-color: #aa9ff0; box-shadow: 0 0 0 3px #bcb2f6; }} .ds-chk {{ display: grid; place-items: center; width: 16px; height: 16px; border-radius: 4px; background: #bcb2f6; }} .ds-opt[aria-pressed="false"] .ds-chk {{ display: none; }}'},
 {'name':'Number Input','kind':'input','refersTo':'input-field','description':'White field with the unit pinned inside; lavender focus, red error.',
  'html':'<label class="ds-field"><span class="ds-label">Weight</span><span class="ds-unit-wrap"><input class="ds-input" type="number" placeholder="e.g. 175"><span class="ds-u">lb</span></span></label>',
  'css':f'.ds-field {{ display: block; }} .ds-label {{ display: block; text-align: center; font-family: {J10}; font-size: 19px; line-height: 24px; letter-spacing: .03em; color: #1d1b2e; margin: 0 0 10px; }} .ds-unit-wrap {{ position: relative; display: block; }} .ds-input {{ box-sizing: border-box; width: 100%; min-height: 48px; font-family: {VT}; font-size: 22px; line-height: 1.1; color: #1d1b2e; background: #fff; border: 1px solid #c9cad2; border-radius: 10px; padding: 11px 46px 11px 14px; -moz-appearance: textfield; }} .ds-input::placeholder {{ color: #8d91ab; }} .ds-input:hover {{ border-color: #b8b9c3; }} .ds-input:focus, .ds-input:focus-visible {{ outline: 2px solid #aa9ff0; outline-offset: 0; border-color: #aa9ff0; }} .ds-input:active {{ border-color: #aa9ff0; }} .ds-u {{ position: absolute; right: 14px; top: 50%; transform: translateY(-50%); font-family: {VT}; font-size: 19px; color: #6c7090; pointer-events: none; }}'},
 {'name':'Answer Card','kind':'card','refersTo':'answer-card','description':'The one main result: wash fill, 2px lavender edge, Jersey 10 number.',
  'html':'<div class="ds-answer"><div class="ds-k">Estimated TDEE</div><div class="ds-v">2,126 <small>cal</small></div><p class="ds-s">Your estimated maintenance calories per day</p></div>',
  'css':f'.ds-answer {{ text-align: center; background: #eeedfc; border: 2px solid #aa9ff0; border-radius: 14px; padding: 20px 16px; color: #1d1b2e; }} .ds-k {{ font-family: {J10}; font-size: 17px; letter-spacing: .1em; text-transform: uppercase; }} .ds-v {{ font-family: {J10}; font-size: clamp(56px, 15vw, 72px); line-height: 1.05; letter-spacing: .06em; }} .ds-v small {{ font-size: .42em; letter-spacing: .15em; text-transform: uppercase; color: #6c7090; }} .ds-s {{ margin: 6px 0 0; font-family: {VT}; font-size: 21px; line-height: 1.2; color: #4d5170; }}'},
 {'name':'Stat Card','kind':'card','refersTo':'stat-card','description':'Supporting numbers: flat white, thin border, two to a row.',
  'html':'<div class="ds-stats"><div class="ds-stat"><div class="ds-sk">LBM</div><div class="ds-sv">144 lbs</div><div class="ds-ss">Lean body mass</div></div><div class="ds-stat"><div class="ds-sk">BMR</div><div class="ds-sv">1,784 cal</div><div class="ds-ss">Calories burned at complete rest</div></div></div>',
  'css':f'.ds-stats {{ display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }} .ds-stat {{ background: #fff; border: 1px solid #dcdde3; border-radius: 14px; padding: 12px; color: #1d1b2e; }} .ds-sk {{ font-family: {J10}; font-size: 17px; letter-spacing: .1em; text-transform: uppercase; }} .ds-sv {{ font-family: {J10}; font-size: 26px; line-height: 1.2; letter-spacing: .05em; text-transform: uppercase; }} .ds-ss {{ font-family: {VT}; font-size: 17px; line-height: 1.2; color: #4d5170; }}'},
 {'name':'Expandable Row','kind':'custom','refersTo':'','description':'"See what each part means": white outlined row with a lavender +/- badge.',
  'html':'<details class="ds-more"><summary>See what each part means</summary><p>BMR is what your body burns at complete rest.</p></details>',
  'css':f'.ds-more > summary {{ list-style: none; cursor: pointer; display: flex; align-items: center; gap: 12px; min-height: 48px; box-sizing: border-box; padding: 12px 14px; font-family: {VT}; font-size: 21px; line-height: 1.2; color: #1d1b2e; background: #fff; border: 1px solid #c9cad2; border-radius: 12px; }} .ds-more > summary::-webkit-details-marker {{ display: none; }} .ds-more > summary::before {{ content: "+"; flex: none; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; font-family: {J10}; font-size: 20px; line-height: 1; color: #1d1b2e; background: #bcb2f6; border: 1px solid #aa9ff0; }} .ds-more[open] > summary::before {{ content: "\\2212"; }} .ds-more > summary:hover {{ border-color: #aeb3dc; }} .ds-more > summary:focus-visible {{ outline: 2px solid #bcb2f6; outline-offset: 2px; }} .ds-more > summary:active {{ background: #eeedfc; }} .ds-more > p {{ font-family: {VT}; font-size: 21px; line-height: 1.3; color: #4d5170; margin: 16px 4px 0; }}'},
{'name':'Back to All Tools','kind':'nav','refersTo':'back-to-tools','description':'The white button under the wordmark on tool pages that returns to the home page (replaced the calculators menu tab).',
  'html':'<a class="ds-back" href="#"><span aria-hidden="true"><svg width="17" height="17" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="currentColor" d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z"/></svg></span>Back to all tools</a>',
  'css':f'.ds-back {{ display: inline-flex; align-items: center; justify-content: center; gap: 11px; padding: 11px 23px 10px; min-height: 49px; box-sizing: border-box; border-radius: 12px; border: 1px solid #c1c5e3; background: #fff; color: #393654; box-shadow: 0 4px 0 #bdc2e1; font-family: {VT}; font-size: 21px; line-height: 1.1; letter-spacing: .01em; text-decoration: none; }} .ds-back > span {{ color: #6c5ab5; display: block; }} .ds-back svg {{ display: block; }} .ds-back:hover {{ border-color: #a499d9; background: #f7f6ff; }} .ds-back:focus-visible {{ outline: 3px solid #7866d9; outline-offset: 3px; }} .ds-back:active {{ transform: translateY(2px); box-shadow: 0 1px 0 #b5b9d7; }}'},
 {'name':'Home Calculator Tile','kind':'card','refersTo':'home-tile','description':'Level-select tile: pixel arrow, icon slot, name at the bottom; turns lavender when tapped.',
  'html':f'<div class="ds-tiles"><a class="ds-tile ds-hot" href="#">{ARROW}TDEE / Calorie<br>Calculator</a><a class="ds-tile" href="#">{ARROW}Protein<br>Calculator</a></div>',
  'css':f'.ds-tiles {{ display: grid; grid-template-columns: 1fr 1fr; gap: 10px; max-width: 360px; }} .ds-tile {{ position: relative; display: flex; flex-direction: column; justify-content: flex-end; min-height: 104px; box-sizing: border-box; padding: 48px 11px 12px; border-radius: 12px; background: #fff; border: 1px solid #d5d8ee; box-shadow: 0 4px 0 #c8cce8; color: #1d1b2e; text-decoration: none; font-family: {VT}; font-size: 20px; line-height: 1.02; transition: transform .08s ease, box-shadow .08s ease, border-color .15s; }} .ds-tile-ar {{ position: absolute; top: 12px; left: 12px; color: #9a9eba; }} .ds-tile:hover {{ border-color: #aeb3dc; }} .ds-tile:focus-visible {{ outline: 2px solid #bcb2f6; outline-offset: 2px; }} .ds-tile:active {{ transform: translateY(3px); box-shadow: 0 1px 0 #c8cce8; }} .ds-tile.ds-hot {{ background: #bcb2f6; border-color: #aa9ff0; box-shadow: 0 4px 0 #8c80dc; }} .ds-tile.ds-hot .ds-tile-ar {{ color: #1d1b2e; }}'},
 {'name':'Form Error','kind':'custom','refersTo':'form-error','description':'Shown under Calculate when a field needs fixing; impossible to miss.',
  'html':'<p class="ds-err" role="alert">Enter your weight to calculate.</p>',
  'css':f'.ds-err {{ position: relative; margin: 16px 0 0; padding: 10px 12px 10px 40px; border-radius: 10px; font-family: {VT}; font-size: 20px; line-height: 1.15; color: #c42b3c; background: #fdecee; border: 2px solid #c42b3c; }} .ds-err::before {{ content: "!"; position: absolute; left: 10px; top: 50%; transform: translateY(-50%); width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-family: {J10}; font-size: 17px; line-height: 1; color: #fff; background: #c42b3c; }}'},
]

out = {
 'schemaVersion': 2,
 'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
 'title': 'Design System: Bodymath.io',
 'extensions': {
  'colorMeta': colorMeta,
  'typographyMeta': typographyMeta,
  'starfield': {'source': 'assets/js/sky.js', 'artPixel': '2px', 'bg': '#e7ebf8',
                'bright': ['#706ad6','#928ae8','#7896de','#847ece'], 'dim': ['#b2b6e4','#beb8ea','#aabce6','#c4c8e8'],
                'spark': ['#ffffff','#9690e6'], 'heroFigureStroke': '#3d3974', 'heroDot': '#8a85e0', 'heroDotGlow': '#b9b4f2'},
  'shadows': [
   {'name':'button-lip','value':'0 4px 0 #8c80dc','purpose':'Primary and small lavender buttons; pressed: translateY(3px) + 0 1px 0.'},
   {'name':'tile-lip','value':'0 4px 0 #c8cce8','purpose':'Home tiles; workout picture tiles use 0 3px 0 #cfd0d8 on calculator pages.'},
   {'name':'tab-lip','value':'0 3px 0 #c6cae6','purpose':'Nav tab, selected home tab, sign-in tab.'},
   {'name':'island-lip','value':'0 5px 0 #bfc4e4','purpose':'Home panel only; calculator islands are flat.'},
   {'name':'selected-ring','value':'0 0 0 3px #bcb2f6','purpose':'Selected choice or picture tile (a ring, not elevation).'},
   {'name':'menu-float','value':'0 5px 0 #bfc4e4, 0 16px 32px rgba(40, 36, 90, .14)','purpose':'Open nav dropdown: the only blurred shadow.'},
  ],
  'motion': [
   {'name':'ease-glide','value':'cubic-bezier(.22, 1, .36, 1)','purpose':'Wordmark and nav tab gliding between pages; content stepping in.'},
   {'name':'ease-exit','value':'cubic-bezier(.4, 0, 1, 1)','purpose':'Old page content dropping out (14px, .4s).'},
   {'name':'step-in','value':'.7s, from opacity 0 + translate 0 16px, staggered .34s–.9s','purpose':'Icon, title, lede and panel rising in after a page change.'},
   {'name':'press','value':'transform .08s ease, box-shadow .08s ease','purpose':'Tiles and buttons dropping onto their lip.'},
   {'name':'open','value':'.28s ease-out, from opacity 0 + translateY(-4px)','purpose':'FAQ and method answers opening.'},
   {'name':'twinkle','value':'stepped brightness levels, no smooth glow','purpose':'Sky stars and + sparkles.'},
   {'name':'typing','value':'55–85ms per letter, 95ms per space; block cursor blinks steps(1) 1.05s','purpose':'Home tagline and calculator subtitles.'},
   {'name':'reduced-motion','value':'prefers-reduced-motion: reduce removes all of the above','purpose':'Required for every new animation.'},
  ],
  'tiers': {'principle':'Brand-wide, permanent; changes need Tony\'s approval.','default':'Established default; better patterns welcome with a stated reason.','calculator':'Calculator-page pattern; not universal.','legacy':'Current exception; never copy; do not change existing pages without approval.'},
  'references': [{'name':'Krillion.io','url':'https://krillion.io/','inspected':'2026-12-11',
     'typography':'Single family VT323 (self-hosted via next/font), 11-34px, tracking ~0.06em body, 0.14em caps buttons, up to 0.3em titles; caps for UI labels.',
     'learn':'One pixel family, deliberate tracking, quiet muted chrome, the illustrated pixel world carries the personality.',
     'avoid':'Dark ocean palette, CRT scanlines, chromatic-aberration logo, sharp-cornered outlined boxes, 11-15px body sizes.'}],
  'verification': {'date':'2026-12-11',
     'fonts':'CDP getPlatformFontsForNode on TDEE, Protein, home, Supplement Check: all calculator text renders in VT323 or Jersey 10 webfonts, zero system fallback; Poppins 400 preloaded on calculators but no visible calculator text uses it.',
     'accessibility':'axe-core 4 (WCAG 2.2 AA tags) at 390px on 5 pages: only color-contrast violations. Keyboard order logical; slider focus ring visible in Chromium; reduced motion stops all animation. Known gaps listed in DESIGN.md Accessibility.'},
  'breakpoints': [
   {'name':'small-phone','value':'380px'},
   {'name':'phone','value':'560px'},
   {'name':'legacy-tablet','value':'640px'},
  ],
 },
 'components': components,
 'narrative': {'northStar': north, 'overview': '\n\n'.join(ov_paras), 'keyCharacteristics': key, 'rules': rules, 'dos': dos, 'donts': donts},
}
import os; os.makedirs(root + '/.impeccable', exist_ok=True)
json.dump(out, open(root + '/.impeccable/design.json','w'), indent=2, ensure_ascii=False)
print(len(colorMeta), 'colors;', len(typographyMeta), 'type roles;', len(components), 'components;', len(rules), 'rules;', len(dos), 'dos;', len(donts), 'donts')
print('north:', north); print('overview paras:', len(ov_paras)); print([r['name'] for r in rules])
print('ramp lavender:', colorMeta['starlight-lavender']['tonalRamp'])
