#!/usr/bin/env python3
"""Checks data/*.json against SCHEMA.md and RUBRIC.md v1.4. Usage: python3 validate.py [--dir DIR] [slug ...]"""
import argparse, json, re, sys, pathlib
H = pathlib.Path(__file__).parent
ap = argparse.ArgumentParser(); ap.add_argument("--dir", default=H / "data"); ap.add_argument("slugs", nargs="*"); A = ap.parse_args()
C = json.loads((H / "claims.json").read_text()); VOC = C["vocabulary"]
ORD = "ABCDF"
EN = {"effect": {"large","moderate","small","trivial","mixed","none","too_little_research"}, "direction": {"improves","worsens","neutral"},
      "consistency": {"high","moderate","low"}, "quality": {"good","some_concerns","serious_concerns"}, "type": {"benefit","safety"}}
TOP = ["slug","name","updated","rubric","status","one_liner","rows","dosing","forms","safety","myths","proposed_claims","unsure","search_log"]
ROW = ["id","claim","type","applies_to","effect","direction","studies","studies_basis","participants","consistency","quality","grade","grade_override","grade_reason","safety_label","effect_number","real_life","groups","dose","duration","plain_english","sources","counter_evidence","counter_sources"]
BANNED = re.compile(r"[()&/,+]|\b(and|or|in|with|for|lower|higher|better|less|fewer|more|preventing|improved|reduced|lab)\b", re.I)
def letter(r):
    if r["effect"] in ("none", "too_little_research"): return "D"
    if r["effect"] == "trivial": return "C" if r["direction"] == "improves" and r["studies"] >= 4 else "D"
    if r["direction"] == "worsens": return "F"
    if r["effect"] == "mixed" or r["consistency"] == "low" or r["quality"] == "serious_concerns" or r["studies"] < 4: return "C"
    if r["studies"] >= 10 and r["consistency"] == "high" and r["effect"] in ("moderate", "large"): return "A"
    return "B"
bad = 0
def err(s, m):
    global bad; bad += 1; print(f"  FAIL {s}: {m}")
def walk(o, p=""):
    if isinstance(o, dict):
        if "title" in o and "pmid" in o: yield p, o
        for k, v in o.items(): yield from walk(v, f"{p}.{k}")
    elif isinstance(o, list):
        for i, v in enumerate(o): yield from walk(v, f"{p}[{i}]")
if __name__ == "__main__":
    for n in VOC:
        if BANNED.search(n) or len(n.split()) > 4 or len(n) > 24: err("claims.json", f"bad name {n}")
    for f in sorted(pathlib.Path(A.dir).glob("*.json")):
        if A.slugs and f.stem not in A.slugs: continue
        print(f.stem); d = json.loads(f.read_text())
        for k in TOP:
            if k not in d: err(f.stem, f"missing {k}")
        names = [r.get("claim") for r in d["rows"]]
        for n in names:
            if n not in VOC: err(n, "claim name not in claims.json")
            if names.count(n) > 1: err(n, "claim appears more than once")
        for n in C["supplements"].get(f.stem, []):
            if n not in names: err(f.stem, f"missing claim {n}")
        for r in d["rows"]:
            i = r.get("claim", "?"); miss = [k for k in ROW if k not in r]
            if miss: err(i, f"missing {miss}"); continue
            for k, s in EN.items():
                if r[k] not in s: err(i, f"{k}={r[k]}")
            if type(r["studies"]) is not int: err(i, "studies must be a number"); continue
            if r["type"] == "safety":
                if r["grade"] not in ("Safe", "Likely Safe", "Unclear", "Caution", "Harm"): err(i, f"safety grade {r['grade']}")
                if not r["safety_label"] or len(r["safety_label"]) > 30: err(i, "safety_label missing or over 30 characters")
                if r["grade"] == "Likely Safe" and (r["studies"] < 1 or r["direction"] == "worsens"): err(i, "Likely Safe needs a direct trial and no harm")
                if r["grade"] == "Safe" and (r["studies"] < 4 or r["direction"] == "worsens"): err(i, "Safe needs 4+ studies and no harm")
            else:
                L = letter(r)
                if r["grade"] not in ORD: err(i, f"grade {r['grade']}")
                elif r["grade"] != L and not r["grade_override"]: err(i, f"grade {r['grade']}, rules give {L}")
                elif abs(ORD.index(r["grade"]) - ORD.index(L)) > 1 and "Tony's call" not in r["grade_override"]: err(i, f"override moves more than one letter (rules give {L})")
                if r["grade"] == L and r["grade_override"]: err(i, "grade_override set but not needed")
                if r["effect"] == "none" and r["direction"] != "neutral": err(i, "effect none needs direction neutral")
            ct = r.get("counted_trials")
            if ct is not None and len(ct) != r["studies"]: err(i, f"counted_trials lists {len(ct)}, studies says {r['studies']}")
            if r["studies"] and not r["sources"]: err(i, "no sources")
            for k in ("plain_english", "grade_reason", "real_life"):
                if "—" in (r[k] or ""): err(i, f"em dash in {k}")
            if re.search(r"\b(mostly|many trials|tested in|studied in)\b", r["applies_to"] or "", re.I): err(i, "applies_to must not describe who was studied")
            if len(r["applies_to"] or "") > 60: err(i, "applies_to over 60 characters")
        seen = {}
        for p, s in walk(d):
            if not s.get("doi") and not s.get("pmid"): err(p, "no DOI or PMID")
            if s.get("read") not in ("abstract", "full_text"): err(p, f"read={s.get('read')}")
            if len((s.get("finding_quote") or "").split()) > 40: err(p, "quote over 40 words")
            if s.get("doi"):
                if not re.match(r"10\.\d{4,9}/\S+$", s["doi"]): err(p, f"bad DOI {s['doi']}")
                a = seen.setdefault(s["doi"].lower(), s)
                for k in ("pmid", "year", "title"):
                    if str(a.get(k)) != str(s.get(k)): err(p, f"{s['doi']}: {k} differs between uses")
        print(f"  {len(d['rows'])} rows, {len(seen)} unique DOIs, grades " + " ".join(str(r.get("grade")) for r in d["rows"]))
    print("OK" if not bad else f"{bad} problems"); sys.exit(bool(bad))
