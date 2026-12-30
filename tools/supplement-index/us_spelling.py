"""Turn British spellings into American in the text visitors read. Quotes, titles and names of papers are left alone.
Usage: python3 us_spelling.py <slug> [...]"""
import json, re, sys
MAP = {"oestrogen":"estrogen","centre":"center","traveller":"traveler","travelling":"traveling","travelled":"traveled","labour":"labor",
 "apnoea":"apnea","litre":"liter","tumour":"tumor","fibre":"fiber","anaemi":"anemi","diarrhoea":"diarrhea","colour":"color","behaviour":"behavior",
 "haemoglobin":"hemoglobin","haemorrhag":"hemorrhag","oesophag":"esophag","photosensitiser":"photosensitizer","favour":"favor","paediatric":"pediatric","ageing":"aging",
 "summaris":"summariz","recognis":"recogniz","randomis":"randomiz","hospitalis":"hospitaliz","standardis":"standardiz","stabilis":"stabiliz","minimis":"minimiz"}
SKIP = {"finding_quote","title","journal","first_author","doi","url","query","queries","slug","id","quote"}
rx = re.compile("|".join(sorted(MAP, key=len, reverse=True)), re.I)
def fix(s):
    def r(m):
        v = MAP[m.group(0).lower()]
        return v[0].upper()+v[1:] if m.group(0)[0].isupper() else v
    return rx.sub(r, s)
def walk(x, n):
    if isinstance(x, dict): return {k: (v if k in SKIP else walk(v, n)) for k, v in x.items()}
    if isinstance(x, list): return [walk(v, n) for v in x]
    if isinstance(x, str) and "http" not in x:
        y = fix(x)
        if y != x: n.append((x, y))
        return y
    return x
for slug in sys.argv[1:]:
    p = f"data/{slug}.json"; d = json.load(open(p)); n = []
    d = walk(d, n); json.dump(d, open(p, "w"), indent=1, ensure_ascii=False)
    print(slug, len(n), "changed", [rx.search(a).group(0) for a, _ in n])
