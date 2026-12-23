#!/usr/bin/env python3
"""Builds the private review page's data: index.json plus s/<slug>.json for every supplement whose status is "reviewed"."""
import json, pathlib
H = pathlib.Path(__file__).parent; T = H.parent; D = T / "data"
EX = json.loads((T / "examine-notes.json").read_text())
ORDER = json.loads((T / "order.json").read_text())
def src(l):
    return [{"n": f"{s['first_author']} {s['year']}", "t": s["title"], "y": s["type"], "r": s["read"], "q": s.get("finding_quote"), "c": s.get("funding_or_coi"),
             "u": f"https://doi.org/{s['doi']}" if s.get("doi") else f"https://pubmed.ncbi.nlm.nih.gov/{s['pmid']}/"} for s in l or []]
def examine(n):
    f = T / "reviews" / f"{n}.json"
    if n in EX or not f.exists(): return EX.get(n, [])
    e = json.loads(f.read_text())["examine"]; seen = [x for x in e if "not visible" not in (x["their_grade"] or "not visible").lower()]
    return [f"We could see Examine's grade for {len(seen)} of our {len(e)} claims."] + [f"{x['claim']}: they give {x['their_grade']}, we give {x['our_grade']}." for x in seen if x["their_grade"] != x["our_grade"]]
(H / "s").mkdir(exist_ok=True); idx = []
for n in ORDER:
    f = D / f"{n}.json"; d = json.loads(f.read_text()) if f.exists() else None
    if not d or d["status"] != "reviewed": continue
    idx.append({"id": n, "name": d["name"]})
    (H / "s" / f"{n}.json").write_text(json.dumps({"id": n, "name": d["name"], "line": d["one_liner"],
      "rows": [{**{k: r[k] for k in ("id", "claim", "type", "applies_to", "effect", "direction", "studies", "studies_basis", "participants", "grade", "grade_override", "grade_reason",
        "safety_label", "effect_number", "real_life", "groups", "dose", "duration", "plain_english", "counter_evidence")}, "s": src(r["sources"]), "cs": src(r["counter_sources"])}
        for r in sorted(d["rows"], key=lambda r: (r["type"] == "safety", r["effect"] == "too_little_research", "FABCD".find(r["grade"]), -r["studies"]))],
      "dosing": {k: v for k, v in d["dosing"].items() if k != "sources"}, "safety": {k: v for k, v in d["safety"].items() if k != "sources"},
      "forms": [{"f": x["form"], "w": x["what_we_know"], "s": src(x["sources"])} for x in d["forms"]],
      "myths": [{"c": x["claim"], "r": x["reality"], "s": src(x["sources"])} for x in d["myths"]], "examine": examine(n)}, ensure_ascii=False))
(H / "index.json").write_text(json.dumps({"total": len(ORDER), "done": idx}, ensure_ascii=False))
print(len(idx), "of", len(ORDER), [x["id"] for x in idx])
