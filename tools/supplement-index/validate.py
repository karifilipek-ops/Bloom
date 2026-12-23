#!/usr/bin/env python3
"""Checks every data/*.json against SCHEMA.md. Usage: python3 validate.py [slug ...]"""
import json, re, sys, pathlib
D = pathlib.Path(__file__).parent / "data"
V = {"works","probably_helps","mixed","probably_no_effect","no_effect","possible_harm","unknown"}
SV = {"no_harm_seen","possible_harm","harm","unclear"}
K = {"felt","lab_marker","safety"}
E = {"none","small","moderate","large","unclear"}
TOP = ["slug","name","updated","status","one_liner","worth_it_for","skip_it_if","outcomes","dosing","forms","safety","myths","surprises","unsure","search_log"]
OUT = ["id","outcome","kind","population","comparator","verdict","evidence_grade","grade_reason","effect_size","effect_number","absolute_meaning","trials","participants","dose_studied","duration_studied","plain_english","sources","counter_evidence","counter_sources"]
bad = 0
def err(s, m):
    global bad; bad += 1; print(f"  FAIL {s}: {m}")
def walk(o, path=""):
    if isinstance(o, dict):
        if "doi" in o and "title" in o: yield path, o
        for k, v in o.items(): yield from walk(v, f"{path}.{k}")
    elif isinstance(o, list):
        for i, v in enumerate(o): yield from walk(v, f"{path}[{i}]")
for f in sorted(D.glob("*.json")):
    if sys.argv[1:] and f.stem not in sys.argv[1:]: continue
    print(f.stem); d = json.loads(f.read_text())
    for k in TOP:
        if k not in d: err(f.stem, f"missing {k}")
    if not 6 <= len(d["outcomes"]) <= 14: err(f.stem, f"{len(d['outcomes'])} outcomes")
    for o in d["outcomes"]:
        i = o.get("id", "?")
        for k in OUT:
            if k not in o: err(i, f"missing {k}")
        if o["kind"] not in K: err(i, "kind")
        if "PROVISIONAL" in o["grade_reason"]: err(i, "still provisional")
        if o["verdict"] not in (SV if o["kind"] == "safety" else V): err(i, f"verdict {o['verdict']}")
        if o["evidence_grade"] not in "ABCD": err(i, "grade")
        if o["effect_size"] not in E: err(i, f"effect_size {o['effect_size']}")
        if not o["sources"]: err(i, "no sources")
        if "—" in o["plain_english"]: err(i, "em dash in plain_english")
    for m in d["myths"]:
        if m.get("evidence_grade") not in ("A","B","C","D"): err("myth", f"no grade: {m['claim'][:50]}")
    seen = {}
    for p, s in walk(d):
        if not s.get("doi") and not s.get("pmid"): err(p, "source has neither DOI nor PMID")
        if s.get("read") not in ("abstract", "full_text"): err(p, f"read={s.get('read')}")
        if len((s.get("finding_quote") or "").split()) > 40: err(p, "quote over 40 words")
        if s.get("doi"):
            if not re.match(r"10\.\d{4,9}/\S+$", s["doi"]): err(p, f"bad DOI {s['doi']}")
            a = seen.setdefault(s["doi"].lower(), s)
            for k in ("pmid", "year", "title"):
                if str(a.get(k)) != str(s.get(k)): err(p, f"{s['doi']}: {k} differs between uses")
    print(f"  {len(d['outcomes'])} outcomes, {len(seen)} unique DOIs")
print("OK" if not bad else f"{bad} problems"); sys.exit(bool(bad))
