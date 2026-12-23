#!/usr/bin/env python3
"""Writes supplements.json (what the private review page shows) from ../data and ../counts.json. Needs v1.2 data files."""
import json, pathlib
H = pathlib.Path(__file__).parent; D = H.parent / "data"
C = json.loads((H.parent / "counts.json").read_text())["counts"]
EX = json.loads((H.parent / "examine-notes.json").read_text()) if (H.parent / "examine-notes.json").exists() else {}
ORDER = ["creatine", "magnesium", "vitamin-d", "bcaas", "fish-oil"]
def src(l):
    return [{"n": f"{s['first_author']} {s['year']}", "t": s["title"], "y": s["type"], "r": s["read"], "q": s.get("finding_quote"), "c": s.get("funding_or_coi"),
             "u": f"https://doi.org/{s['doi']}" if s.get("doi") else f"https://pubmed.ncbi.nlm.nih.gov/{s['pmid']}/"} for s in l or []]
rows = []
for n in ORDER:
    d = json.loads((D / f"{n}.json").read_text())
    rows.append({"id": n, "name": d["name"].split(" (")[0], "trials": C[n]["human_rcts"], "line": d["one_liner"],
      "rows": [{**{k: r[k] for k in ("id", "claim", "type", "applies_to", "effect", "direction", "studies", "studies_basis", "participants", "grade", "grade_override", "grade_reason",
        "safety_label", "effect_number", "real_life", "groups", "dose", "duration", "plain_english", "counter_evidence")}, "s": src(r["sources"]), "cs": src(r["counter_sources"])} for r in sorted(d["rows"], key=lambda r: (r["type"] == "safety", r["effect"] == "too_little_research", "FABCD".find(r["grade"]), -r["studies"]))],
      "medical": [{"t": x["note"], "s": src(x["sources"])} for x in d["medical_notes"]],
      "dosing": {k: v for k, v in d["dosing"].items() if k != "sources"}, "safety": {k: v for k, v in d["safety"].items() if k != "sources"},
      "forms": [{"f": x["form"], "w": x["what_we_know"], "s": src(x["sources"])} for x in d["forms"]],
      "myths": [{"c": x["claim"], "r": x["reality"], "s": src(x["sources"])} for x in d["myths"]],
      "surprises": [{"f": x["finding"], "h": x["hook_angle"], "s": src(x["sources"])} for x in d["surprises"]], "unsure": d["unsure"], "examine": EX.get(n, [])})
(H / "supplements.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n]\n")
print({r["id"]: len(r["rows"]) for r in rows}, (H / "supplements.json").stat().st_size)
