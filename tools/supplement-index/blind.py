#!/usr/bin/env python3
"""Prints only the claims to grade and the sources used, without our grades, effects, numbers or reasons. Usage: python3 blind.py <slug>"""
import json, sys, pathlib
d = json.loads((pathlib.Path(__file__).parent / "data" / f"{sys.argv[1]}.json").read_text())
print(f"# {d['name']}: grade these blind")
for r in d["rows"]:
    print(f"\n## {r['claim']}{' (' + r['applies_to'] + ')' if r['applies_to'] else ''} [{r['type']}]")
    for s in r["sources"]: print(f"- PMID {s['pmid']} | {s['doi']} | {s['first_author']} {s['year']} | {s['type']} | {s['title']}")
