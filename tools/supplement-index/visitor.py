#!/usr/bin/env python3
"""Prints one supplement the way a visitor reads it, without our reasoning. Usage: python3 visitor.py <slug>"""
import json, sys, pathlib
d = json.loads((pathlib.Path(__file__).parent / "data" / f"{sys.argv[1]}.json").read_text())
cap = {"large":"Large","moderate":"Moderate","small":"Small","trivial":"Too small to matter","mixed":"Mixed","none":"No effect","too_little_research":"Too little research"}
print(f"# {d['name']}\n{d['one_liner']}\n")
for r in d["rows"]:
    e = r["safety_label"] if r["type"] == "safety" else cap[r["effect"]] + (", wrong way" if r["direction"] == "worsens" else "")
    print(f"## {r['claim']}{' (' + r['applies_to'] + ')' if r['applies_to'] else ''} | {r['grade']} | {e} | {r['studies']}{'+' if r.get('studies_min') else ''} {'study' if r['studies'] == 1 else 'studies'}\n{r['plain_english']}")
    if r["real_life"]: print("In real life:", r["real_life"])
    print(f"Why {r['grade']}: {r['grade_reason']}\nDose: {r['dose']} | How long: {r['duration']}\n")
print("# Forms"); [print(f"- {x['form']}: {x['what_we_know']}") for x in d["forms"]]
print("# Myths"); [print(f"- {x['claim']} -> {x['reality']}") for x in d["myths"]]
print("# Dose and safety"); [print(f"- {k}: {v}") for s in ("dosing", "safety") for k, v in d[s].items() if k != "sources"]
