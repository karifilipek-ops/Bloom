"""Writes tests/fixtures/rank-golden.json: the package's own Python engine, run on every group the site ships.
tests/rank-engine.test.js checks assets/js/rank-engine.js against it.

Run (needs numpy and scipy, versions in the package's requirements.txt):
  python3 tools/rank/make-golden.py <package dir>
"""
import csv, importlib.util, json, math, sys
sys.dont_write_bytecode = True      # leave the package folder as it is
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PERCENTILES = [0.01, 0.1, 1, 5, 10, 25, 50, 66, 75, 90, 95, 99, 99.9, 99.99]
COLUMNS = ["score", "worse", "tied", "better", "percentile", "region", "method", "status", "confidence", "estimated",
           "top_low", "top_high", "display"]

if len(sys.argv) != 2: sys.exit(__doc__)
pkg = Path(sys.argv[1]).resolve()
spec = importlib.util.spec_from_file_location("bmrank_engine", pkg / "scripts/bmrank/engine.py")
engine = importlib.util.module_from_spec(spec); spec.loader.exec_module(engine)

shipped = {p.stem: json.loads(p.read_text("utf8")) for p in sorted((ROOT / "where-do-you-rank/data").glob("*.json"))}
refs = engine.load_references(str(pkg / "data"))          # the package's own files, not the site's copies


def num(v):
    v = float(v)
    if not math.isfinite(v): sys.exit("a value that is not finite can't go in JSON")
    return int(v) if v == int(v) and abs(v) < 2**53 else v


def row(ref, score):
    """One line of COLUMNS, or [score, error text] when the engine refuses the entry."""
    try: r = ref.score_to_rank(score)
    except ValueError as e: return [num(score), str(e)]
    return [num(r["score"]), *(num(r[k]) for k in ("worse_share", "tied_share", "better_share", "percentile")), r["region"], r["method"],
            r["status"], r["confidence"], r["estimated"], *map(num, r["top_share_range"]), r["display"]]


groups = {}
for doc in shipped.values():
    for d in doc["references"]:
        ref = refs[d["ref_id"]]
        at = [ref.rank_to_score(p) for p in PERCENTILES]
        extra = list(ref.d["valid_range"]) + ([0, 1, 2] if ref.kind == "count" else [])
        rows = [row(ref, s) for s in dict.fromkeys(map(float, at + extra))]
        groups[d["ref_id"]] = {"at": [num(s) for s in at], "rows": rows}

with open(pkg / "worked_examples.csv", encoding="utf8", newline="") as f:
    examples = [r for r in csv.DictReader(f) if r["metric"] in shipped]

zs = [-37, -30.5, -30, -20, -12.25, -8, -5.7, -5, -3.5, -2, -1.2, -1, -0.5, -0.25, -1e-3, 0, 1e-3, 0.3, 0.9, 1.5, 2.5, 4, 6, 8, 9]
logs = [-5000, -455, -100, -20, -5, -1, -0.7, -0.69, -0.5, -0.1, -1e-3, -1e-8, -1e-20, -1e-200]
models = [{"family": "nbinom", "r": 0.896150097, "p": 0.154022639}, {"family": "nbinom", "r": 7.5, "p": 0.2},
          {"family": "zinb", "r": 2.25, "p": 0.3, "pi0": 0.4},
          {"family": "disc_bcn", "mu": 1.5, "sigma": 1.25, "lam": 0, "shift": 1.0, "p0": 0.35}]
counts = []
for m in models:
    d = engine._count_dist(m)
    counts.append({"model": m, "rows": [[k, num(d.pmf(k)), num(d.cdf(k)), num(d.sf(k))] for k in (0, 1, 2, 5, 12, 40, 100, 300)]})

golden = {
    "engine": "bmrank " + next(iter(shipped.values()))["version"], "percentiles": PERCENTILES, "columns": COLUMNS, "groups": groups,
    "examples": examples,
    "ndtr": [[z, num(engine.ndtr(z)), num(engine.log_ndtr(z))] for z in zs], "ndtri_exp": [[y, num(engine.ndtri_exp(y))] for y in logs], "counts": counts,
    "format": [[x, u, engine.format_score(x, u)] for x, u in [(59.994, "s"), (59.996, "s"), (60, "s"), (60.5, "s"), (61.5, "s"), (3599.5, "s"), (3661, "s"),
               (10800, "s"), (0.125, "s"), (0.375, "s"), (2.25, "kg"), (2.35, "kg"), (2.75, "kg"), (142.88, "kg"), (12, "reps"), (0.05, "cm"), (0.25, "cm")]],
    "eligible": [[q, [r.d["ref_id"] for r in engine.eligible_groups(refs, *q)]] for q in [
        ["bench_press", "male", 30, 83], ["bench_press", "male", 30, None], ["bench_press", "female", 17, 60], ["squat", "female", 45.9, 84.01], ["deadlift", "male", None, 120],
        ["height", "female", 30, None], ["height", None, 30, None], ["one_mile", "male", 25.9, None], ["one_mile", "male", 26, None], ["vo2_max", "female", 32, None],
        ["pull_ups", "female", 40, None], ["marathon", "male", 41, 70]]],
    "bodyweight_class": [[s, kg, engine.bodyweight_class(s, kg)] for s, kg in [("male", 59), ("male", 59.01), ("male", 83), ("male", 120), ("male", 120.01), ("female", 46), ("female", 84), ("female", 84.5)]],
}
out = ROOT / "tests/fixtures/rank-golden.json"
out.write_text(json.dumps(golden, ensure_ascii=False, separators=(",", ":")), "utf8")
print(f"{len(groups)} groups, {sum(len(g['rows']) for g in groups.values())} rows, {len(examples)} worked examples, {out.stat().st_size} bytes")
