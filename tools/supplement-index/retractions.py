#!/usr/bin/env python3
"""Compares every source on the pages with the Retraction Watch database (free, from Crossref).
Get it first: curl -o rw.csv https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv
Usage: python3 -I retractions.py rw.csv        every source of ours that has a retraction, concern or correction
       python3 -I retractions.py rw.csv zinc   retracted or questioned papers about zinc, to look for inside the reviews we lean on"""
import csv, json, re, sys, pathlib, collections
H = pathlib.Path(__file__).resolve().parent; csv.field_size_limit(10**9)
WORDS = {"fish-oil": "omega-3|n-3 |fish oil|eicosapentaenoic|docosahexaenoic|polyunsaturated", "vitamin-d": "vitamin d|cholecalciferol|calcitriol|ergocalciferol",
 "bcaas": "branched-chain|branched chain|leucine|bcaa", "eaas": "essential amino|leucine", "whey-protein": "whey|protein suppl|milk protein", "casein-protein": "casein|milk protein|protein suppl", "plant-protein": "soy protein|pea protein|rice protein|hemp|plant protein|protein suppl", "hmb": "hydroxymethylbutyrate|hydroxy-beta-methyl|hmb",
 "sodium-bicarbonate": "bicarbonate", "nac": "acetylcysteine|acetyl-cysteine|acetyl cysteine", "psyllium-husk": "psyllium|ispaghula", "probiotics": "probiotic|lactobacill|bifidobact|synbiotic|boulardii",
 "prebiotic-fiber": "prebiotic|inulin|fructooligo|oligofructose|galactooligo", "coq10": "coenzyme q|ubiquin(ol|one)|coq10", "curcumin": "curcum|turmeric", "green-tea-extract": "green tea|catechin|egcg|epigallocatechin",
 "vitamin-b-complex": "folic acid|vitamin b6|pyridoxine|b vitamins|b-vitamin|folate|homocysteine", "vitamin-b12": "b12|cobalamin", "vitamin-k2": "vitamin k|menaquinone|menatetrenone", "multivitamin": "multivitamin|micronutrient|antioxidant (vitamin|suppl)",
 "vitamin-c": "vitamin c|ascorbic", "l-carnitine": "carnitine", "glucosamine": "glucosamine|chondroitin", "beetroot": "beet|dietary nitrate|nitrate suppl", "electrolytes": "electrolyte (drink|solution|suppl)|rehydration", "cla": "conjugated linoleic",
 "apple-cider-vinegar": "vinegar", "5-htp": "5-htp|hydroxytryptophan", "pre-workout": "pre-?workout", "lions-mane": "hericium|lion.s mane", "alpha-gpc": "alpha-gpc|glycerylphosphorylcholine|alfoscerate", "maca": "lepidium| maca ",
 "greens-powder": "spirulina|chlorella", "tongkat-ali": "eurycoma|tongkat", "turkesterone": "ecdyster|turkester", "iron": "iron suppl|ferrous|ferric|oral iron|iron defic", "calcium": "calcium (suppl|and vit|carbonate|citrate|intake)",
 "elderberry": "sambucus|elderberr", "yohimbine": "yohimb", "fenugreek": "fenugreek|trigonella", "ashwagandha": "ashwagandha|withania", "l-tyrosine": "tyrosine suppl|l-tyrosine", "l-theanine": "theanine", "boron": " boron|fructoborate", "caffeine": "caffein|coffee", "tart-cherry": "cherry",
 "l-leucine": "leucine", "l-arginine": "arginine", "glycerol": "glycerol (hyper|ingest|suppl|load)|hyperhydrat", "cordyceps": "cordyceps|bailing|jinshuibao", "citicoline": "citicoline|cdp-choline", "d-aspartic-acid": "aspartic|d-aspartate", "saffron": "saffron|crocus|crocin",
 "sea-moss": "sea moss|irish moss|chondrus|carrageenan|seaweed", "nmn": "nicotinamide mononucleotide|nmn", "nicotinamide-riboside": "nicotinamide riboside", "gaba": "aminobutyric acid (intake|suppl|ingest)|oral gaba", "lemon-balm": "melissa|lemon balm",
 "valerian-root": "valerian", "bacopa-monnieri": "bacopa", "panax-ginseng": "ginseng|ginsenoside", "carbohydrate-powder": "maltodextrin|carbohydrate (ingest|suppl|drink|mouth)", "exogenous-ketones": "ketone (ester|salt|suppl|monoester)|hydroxybutyrate", "mct-oil": "medium.chain trigly|mct",
 "alpha-lipoic-acid": "lipoic|thioctic", "ginger": "ginger|zingiber", "lactase": "lactase|galactosidase", "peppermint-oil": "peppermint|mentha", "msm": "methylsulfonylmethane|methylsulphonylmethane", "boswellia": "boswellia|frankincense", "hyaluronic-acid": "hyaluron",
 "saw-palmetto": "serenoa|saw palmetto", "folic-acid": "folic|folate", "iodine": "iodine|iodide|iodised|iodized", "selenium": "seleni"}
LAB = re.compile(r"\b(rats?|mice|mouse|murine|in vitro|cells?|nano\w*|zebrafish|broiler|pigs?|rabbits?|apoptosis|hydrogel\w*|scaffold\w*|alloys?|catal\w*|composites?|plants?|seedlings?|soil|wheat|photo\w*|adsorption|signal\w*|synthesis of|lncRNA|miR\S*|crystal\w*|batter\w+|membranes?|finger|oxide|ferrite|complexes|concrete|corrosion|dielectric\w*|ceramics?|glass|steel|polysulfides?|spinach|rice|maize|goats?|sheep|cows?|calves|fish(?! oil)|hens?|poultry|larvae|bacteri\w*|genom\w*|receptor\w*|kinase\w*)\b", re.I)
nd = lambda d: re.sub(r"^https?://(dx\.)?doi\.org/", "", (d or "").strip().lower()).rstrip("."); nt = lambda t: re.sub(r"[^a-z0-9]+", "", t.lower())
R = list(csv.DictReader(open(sys.argv[1], encoding="utf-8", errors="replace")))
if len(sys.argv) > 2:
    want = re.compile(WORDS.get(sys.argv[2], sys.argv[2].replace("-", "[- ]")), re.I)
    for r in R:
        if r["RetractionNature"] in ("Reinstatement", "Correction") or not want.search(f" {r['Title']} ") or LAB.search(r["Title"]): continue
        print(f"{r['RetractionNature'][:10]} {r['RetractionDate'].split()[0]} | {r['Author'].split(';')[0]} {r['OriginalPaperDate'].split()[0][-4:]} | {r['Title'][:130]} | PMID {r['OriginalPaperPubMedID']} | {r['Reason'][:90]}")
    sys.exit()
def walk(o, p):
    if isinstance(o, dict):
        if "title" in o and "pmid" in o: yield p, o
        for k, v in o.items(): yield from walk(v, f"{p}/{k}")
    elif isinstance(o, list):
        for i, v in enumerate(o): yield from walk(v, f"{p}/{v.get('id') or v.get('claim') or i}" if isinstance(v, dict) else p)
by = collections.defaultdict(list)
for r in R:
    for f in ("OriginalPaperDOI", "RetractionDOI"): by[nd(r[f])].append((f, r))
    for f in ("OriginalPaperPubMedID", "RetractionPubMedID"): by["p" + r[f].strip()].append((f, r))
    by["t" + nt(r["Title"])].append(("Title", r))
n, seen = 0, set()
for s in json.loads((H / "order.json").read_text()):
    for p, o in walk(json.loads((H / "data" / f"{s}.json").read_text()), s):
        n += 1; d, t = nd(o.get("doi")), nt(o["title"])
        for f, r in (by.get(d, []) if d.startswith("10.") else []) or (by.get(f"p{o['pmid']}", []) if o.get("pmid") else []) or (by.get("t" + t, []) if len(t) > 30 else []):
            k = (p, r["Record ID"]); 
            if k in seen: continue
            seen.add(k); print(f"{'NOTICE ITSELF' if f.startswith('Retraction') and nd(r['OriginalPaperDOI']) != d else 'CHECK'} | {r['RetractionNature']} {r['RetractionDate'].split()[0]} | {p} | {o['title'][:90]}")
print(f"{n} citations compared with {len(R)} notices")
