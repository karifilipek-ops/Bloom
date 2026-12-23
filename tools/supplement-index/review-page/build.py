#!/usr/bin/env python3
"""Writes supplements.json (what the private review page shows) from ../data and ../counts.json."""
import json, pathlib
H = pathlib.Path(__file__).parent; D = H.parent / "data"
C = json.loads((H.parent / "counts.json").read_text())["counts"]
ORDER = ["creatine", "magnesium", "vitamin-d", "bcaas", "fish-oil"]
def src(l):
    return [{"n": f"{s['first_author']} {s['year']}", "t": s["title"], "y": s["type"], "r": s["read"], "q": s.get("finding_quote"),
             "c": s.get("funding_or_coi"), "u": f"https://doi.org/{s['doi']}" if s.get("doi") else f"https://pubmed.ncbi.nlm.nih.gov/{s['pmid']}/"} for s in l or []]
rows = []
for n in ORDER:
    d = json.loads((D / f"{n}.json").read_text())
    rows.append({"id": n, "name": d["name"].split(" (")[0], "trials": C[n]["human_rcts"], "line": d["one_liner"],
      "worth": d["worth_it_for"], "skip": d["skip_it_if"],
      "outcomes": [{"id": o["id"], "o": o["outcome"], "k": o["kind"], "p": o["population"], "cmp": o["comparator"], "v": o["verdict"], "g": o["evidence_grade"],
        "why": o["grade_reason"], "size": o["effect_size"], "num": o["effect_number"], "abs": o["absolute_meaning"], "tr": o["trials"], "n": o["participants"],
        "dose": o["dose_studied"], "dur": o["duration_studied"], "plain": o["plain_english"], "con": o["counter_evidence"], "s": src(o["sources"]), "cs": src(o["counter_sources"])} for o in d["outcomes"]],
      "dosing": {k: v for k, v in d["dosing"].items() if k != "sources"}, "safety": {k: v for k, v in d["safety"].items() if k != "sources"},
      "forms": [{"f": x["form"], "g": x["evidence_grade"], "w": x["what_we_know"], "s": src(x["sources"])} for x in d["forms"]],
      "myths": [{"c": x["claim"], "r": x["reality"], "g": x["evidence_grade"], "s": src(x["sources"])} for x in d["myths"]],
      "surprises": [{"f": x["finding"], "h": x["hook_angle"], "s": src(x["sources"])} for x in d["surprises"]], "unsure": d["unsure"]})
(H / "supplements.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n]\n")
print({r["id"]: len(r["outcomes"]) for r in rows}, (H / "supplements.json").stat().st_size)
