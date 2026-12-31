#!/usr/bin/env python3
"""Opens every PubMed number on the pages at Europe PMC and compares title, first author and year with what we wrote,
and looks for each quoted finding in the abstract. A quote from a paper read in full text may stand outside the abstract: it is listed as "not in abstract", not as wrong.
Usage: python3 citations.py [slug ...]     no slug: every file in data/     (keeps what it fetched in $CITATIONS_CACHE)"""
import json, os, pathlib, re, sys, time, unicodedata, urllib.parse, urllib.request, difflib, html
H = pathlib.Path(__file__).resolve().parent; CACHE = pathlib.Path(os.environ.get("CITATIONS_CACHE", "/tmp/citations-cache.json"))
got = json.loads(CACHE.read_text()) if CACHE.exists() else {}
def flat(t):
    t = re.sub(r"</?(?:[ibpu]|h\d|su[bp]|em|strong|span|br|italic|bold)\b[^<>]*>", "", html.unescape(html.unescape(t or "")))
    t = unicodedata.normalize("NFKD", t.replace("ß", "ss").replace("ø", "o").replace("Ø", "O").replace("ł", "l").replace("Ł", "L").replace("ı", "i").replace("æ", "ae"))
    return re.sub(r"[^a-z0-9]+", "", "".join(c for c in t if not unicodedata.combining(c)).lower())
def walk(o, p):
    if isinstance(o, dict):
        if o.get("pmid") and ("title" in o or "finding_quote" in o): yield p, o
        for k, v in o.items(): yield from walk(v, p + "/" + k)
    elif isinstance(o, list):
        for i, v in enumerate(o): yield from walk(v, p + "/" + str((v.get("id") or v.get("claim") or i) if isinstance(v, dict) else i))
slugs = sys.argv[1:] or sorted(f.stem for f in (H / "data").glob("*.json"))
S = [(s, p, o) for s in slugs for p, o in walk(json.loads((H / "data" / (s + ".json")).read_text()), "")]
need = sorted({str(o["pmid"]) for _, _, o in S} - set(got))
for i in range(0, len(need), 40):
    q = "(" + " OR ".join("EXT_ID:" + n for n in need[i:i + 40]) + ") AND SRC:MED"
    u = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" + urllib.parse.urlencode({"query": q, "format": "json", "resultType": "core", "pageSize": 100})
    for t in range(4):
        try: r = json.load(urllib.request.urlopen(u, timeout=60)); break
        except Exception as e:
            if t == 3: raise
            time.sleep(3 * 2 ** t)
    for x in r["resultList"]["result"]:
        got[x["pmid"]] = {"title": x.get("title"), "author": x.get("authorString", ""), "year": x.get("pubYear"), "first": (x.get("firstPublicationDate") or "")[:4], "doi": x.get("doi"), "abstract": x.get("abstractText", ""), "types": x.get("pubTypeList", {}).get("pubType", [])}
    CACHE.write_text(json.dumps(got)); time.sleep(.4)
seen, tally = set(), {"sources": 0, "not found": 0, "title": 0, "author": 0, "year": 0, "doi": 0, "quote not in abstract": 0}
def say(kind, s, p, o, was, is_):
    tally[kind] += 1; print(f"{kind.upper()} | {s}{p} | PMID {o['pmid']} | ours: {str(was)[:150]} | theirs: {str(is_)[:150]}")
for s, p, o in S:
    key = (s, str(o["pmid"]), o.get("title"), o.get("finding_quote"));
    if key in seen: continue
    seen.add(key); tally["sources"] += 1; g = got.get(str(o["pmid"]))
    if not g: say("not found", s, p, o, o.get("title"), "nothing at Europe PMC"); continue
    a, b = flat(o.get("title")), flat(g["title"])
    if a and b and a != b and not a.startswith(b[:60]) and not b.startswith(a[:60]) and difflib.SequenceMatcher(None, a, b).ratio() < .85: say("title", s, p, o, o["title"], g["title"])
    if o.get("first_author") and g["author"]:
        w = flat(re.sub(r"\s+[A-Z.\-]{1,5}$", "", o["first_author"]));
        if w and w not in flat(g["author"].split(",")[0]) and flat(re.sub(r"\s+[A-Z.\-]{1,5}$", "", g["author"].split(",")[0])) not in w: say("author", s, p, o, o["first_author"], g["author"][:60])
    if o.get("year") and str(o["year"]) not in (g["year"], g["first"]): say("year", s, p, o, o["year"], g["year"])
    if o.get("doi") and g["doi"] and o["doi"].lower().strip() != g["doi"].lower().strip(): say("doi", s, p, o, o["doi"], g["doi"])
    if o.get("finding_quote") and g["abstract"] and o.get("read") != "full_text":
        ab = flat(g["abstract"]); parts = [flat(x) for x in re.split(r"\.\.\.|…|\[[^\]]*\]", o["finding_quote"])]
        if not all(x in ab or x in b for x in parts if len(x) > 12): say("quote not in abstract", s, p, o, o["finding_quote"], "read: " + str(o.get("read")))
print("; ".join(f"{v} {k}" for k, v in tally.items()))
