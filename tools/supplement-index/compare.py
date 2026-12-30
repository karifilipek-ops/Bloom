#!/usr/bin/env python3
"""Lines up each claim across supplements so the same result gets the same grade. Usage: python3 compare.py [claim ...]"""
import json, sys, pathlib, collections
R = collections.defaultdict(list)
for f in sorted((pathlib.Path(__file__).parent / "data").glob("*.json")):
    for r in json.loads(f.read_text())["rows"]: R[r["claim"]].append((r["grade"], f.stem, r))
for c in sorted(R):
    if (sys.argv[1:] and c not in sys.argv[1:]) or (not sys.argv[1:] and len(R[c]) < 2): continue
    print(f"\n## {c}")
    for g, s, r in sorted(R[c], key=lambda x: x[0]): print(f"  {g:11} {s:18} {r['effect']:19} n={r['studies']:<3} {r['consistency'][:4]}/{r['quality'][:4]} | {(r['effect_number'] or '')[:150]}")
