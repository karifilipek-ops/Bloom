#!/usr/bin/env python3
"""Which of the 38 has finished which step (see PROGRESS.md)."""
import json, pathlib
H = pathlib.Path(__file__).parent; J = lambda p: json.loads(p.read_text()) if p.exists() else {}
n = [0] * 4
for s in J(H / "expansion-order.json"):
    d, v, c = J(H / f"data/{s}.json"), J(H / f"reviews/{s}.json"), J(H / f"checks/{s}.json")
    step = [bool(d) and (H / f"copy/{s}.json").exists(), bool(v and c), bool(v.get("resolutions")) and d.get("status") == "reviewed", bool(c.get("decisions"))]
    n = [a + b for a, b in zip(n, step)]
    print(f"{s:24}", " ".join(k if x else "." for k, x in zip("RVFS", step)), len(d.get("rows", [])) or "")
print("done:", dict(zip(("researched", "reviewed", "fixed", "second read"), n)), "of 38")
