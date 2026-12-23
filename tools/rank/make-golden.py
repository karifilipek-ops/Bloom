"""Writes tests/fixtures/rank-golden.json: a second, separate version of the world model (tools/rank/world-model.mjs),
written from its description and not from its code. tests/rank-engine.test.js checks the site's data files against it.

Needs nothing but Python 3. Run after a change to world-params.json, then rebuild the data:
  python3 tools/rank/make-golden.py && node tools/rank/build-data.mjs

Every group is counted person by year of age: the share of the world's adults of one sex, one age range (and one weight
class, for the lifts) who score below a number, and the share who tie with it.
"""
import json
import math
from pathlib import Path
from statistics import NormalDist

ROOT = Path(__file__).resolve().parents[2]
P = json.loads((ROOT / "tools/rank/world-params.json").read_text("utf8"))
OUT = ROOT / "tests/fixtures/rank-golden.json"
AGES = [(18, None), (18, 29), (30, 39), (40, 49), (50, 59), (60, 69), (70, None)]
CLASSES = {"male": [59, 66, 74, 83, 93, 105, 120], "female": [47, 52, 57, 63, 69, 76, 84]}
LIFT = [5, 20, 40, 60, 80, 100, 140, 180, 240, 320]
SCORES = {
    "bench_press": LIFT, "squat": LIFT, "deadlift": LIFT, "overhead_press": [5, 15, 25, 35, 45, 60, 80, 110],
    "push_ups": [0, 1, 2, 5, 10, 20, 35, 60, 90], "pull_ups": [0, 1, 2, 5, 10, 15, 25], "plank": [5, 15, 30, 60, 90, 150, 300, 600],
    "vo2_max": [15, 25, 32, 40, 48, 60, 75], "resting_heart_rate": [42, 55, 63, 72, 80, 95, 120],
    "one_mile": [250, 330, 420, 540, 720, 900, 1500], "run_5k": [900, 1200, 1500, 1800, 2400, 3390, 5400], "run_10k": [1900, 2700, 3600, 5400, 7800, 11000],
    "marathon": [8100, 12600, 16200, 21600, 28800, 43200], "height": [150, 160, 168, 175, 183, 195], "ffmi": [13, 15, 17, 19, 21, 25, 30],
    "arm_circumference": [22, 26, 29, 33, 38, 44], "waist_circumference": [60, 72, 80, 90, 105, 125], "grip_strength": [10, 20, 28, 36, 44, 52, 64],
}
phi = lambda z: math.erfc(-z / math.sqrt(2)) / 2
N = NormalDist()


def band(starts, age): return max(i for i, s in enumerate(starts) if s <= age)


def people(sex, starts, lo, hi):
    """Millions of people in each of the test's age bands who are lo to hi years old."""
    out = [0.0] * len(starts)
    for i, millions in enumerate(P["population"][sex]):
        if lo <= 18 + i <= (hi or 999): out[band(starts, 18 + i)] += millions
    return out


def lift(s, w, x, kg, lifters_only=False):
    size = (kg / s["bodyweight"]) ** 0.6 if kg else 1
    narrow = (lambda c: math.sqrt(c * c - 0.0144)) if kg else (lambda c: c)
    def sqrt_normal(who, i):
        median = who["median"] * who["age"][i] * size
        return phi((math.sqrt(x) - math.sqrt(median)) / (0.5 * narrow(who["spread"]) * math.sqrt(median)))
    total = people = 0
    for i, n in enumerate(w):
        t, a = s["trained"]["share"][i], s["advanced"]["share"][i]
        if lifters_only: n, t, a = n * (t + a), t / (t + a), a / (t + a)
        people += n
        base = s["untrained"]["median"] * s["untrained"]["age"][i] * size
        cannot = phi(math.log(x / (0.2 * base)) / 0.5)
        strong = phi(math.log(x / (s["advanced"]["median"] * s["trained"]["age"][i] * size)) / narrow(s["advanced"]["spread"]))
        total += n * ((1 - t - a) * (s["unable"][i] * cannot + (1 - s["unable"][i]) * sqrt_normal(s["untrained"], i)) + t * sqrt_normal(s["trained"], i) + a * strong)
    return total / people


def doers(s, w, x):
    """(share who can't do one, share who can and score under x)"""
    no = yes = 0
    for i, n in enumerate(w):
        t = s["trained"]["share"][i] if "trained" in s else 1
        for who, share in ((s.get("untrained"), 1 - t), (s.get("trained", s), t)):
            if not share: continue
            no += n * share * (1 - who["able"][i])
            yes += n * share * who["able"][i] * (phi(math.log(x / who["median"][i]) / who["sigma"]) if x > 0 else 0)
    return no / sum(w), yes / sum(w)


def pchip(X, Y, x):
    h = [b - a for a, b in zip(X, X[1:])]; d = [(b - a) / k for a, b, k in zip(Y, Y[1:], h)]
    m = [d[0]] + [0 if p * q <= 0 else 3 * (g + k) / ((2 * k + g) / p + (k + 2 * g) / q) for p, q, g, k in zip(d, d[1:], h, h[1:])] + [d[-1]]
    if x <= X[0]: return Y[0] + m[0] * (x - X[0])
    if x >= X[-1]: return Y[-1] + m[-1] * (x - X[-1])
    i = max(k for k in range(len(h)) if X[k] <= x); t = (x - X[i]) / h[i]
    # cubic Bezier through the same ends and slopes
    a, b, c, e = Y[i], Y[i] + h[i] * m[i] / 3, Y[i + 1] - h[i] * m[i + 1] / 3, Y[i + 1]
    return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e


def table(t, s, w, everyone, x):
    logs, faster = t["scale"] == "log", t.get("faster")
    pos = math.log if logs else float
    rows = sorted((pos(v), (-1 if faster else 1) * N.inv_cdf(p / 100)) for v, p in zip(s["score"], s["percent"]))
    z = pchip([r[0] for r in rows], [r[1] for r in rows], pos(x))
    if w == everyone: return phi(z)
    shape = s["shape"]
    def share(who, at):
        total = 0
        for i, n in enumerate(who):
            if not n: continue
            if "points" in shape:
                q = sorted((math.log(v), -k if faster else k) for k, v in shape["points"][i])
                j = min(max(sum(at > a for a, _ in q) - 1, 0), len(q) - 2)
                k = q[j][1] + (q[j + 1][1] - q[j][1]) * (at - q[j][0]) / (q[j + 1][0] - q[j][0])
            else:
                median, sd = shape["median"][i], shape["sd"][i]
                k = (at - math.log(median)) * median / sd if logs else (at - median) / sd
            total += n * phi(k)
        return total / sum(who)
    lo, hi = (-5, 30) if logs else (-2000, 4000)
    for _ in range(90):
        mid = (lo + hi) / 2
        if share(everyone, mid) < phi(z): lo = mid
        else: hi = mid
    return share(w, lo)


def shares(t, sex, w, everyone, x, kg, crowd):
    """(share with a smaller number than x, share with the same number)"""
    s = t[sex]
    if t["model"] == "lift": return lift(s, w, x, kg, bool(crowd)), 0
    if t["model"] == "hold":
        no, yes = doers(s, w, x)
        return no * phi(math.log(x / 4) / 0.7) + yes, 0
    if t["model"] == "reps":
        no, _ = doers(s, w, 0)
        upto = lambda k: 0 if k < 0 else no if k == 0 else no + doers(s, w, k + 0.5)[1]
        return upto(x - 1), upto(x) - upto(x - 1)
    step = t.get("step", 0) / 2
    low = table(t, s, w, everyone, x - step)
    return low, (table(t, s, w, everyone, x + step) - low if step else 0)


# The people who lift or run, ranked among themselves: only their own ages count, each by how many of them there are.
CROWDS = {**dict.fromkeys(["bench_press", "squat", "deadlift", "overhead_press", "push_ups", "pull_ups", "ffmi"], "lifters"), **dict.fromkeys(["one_mile", "run_5k", "run_10k"], "runners"), "marathon": "marathoners"}

groups = {}
for name, world in P["tests"].items():
    for crowd in ("", CROWDS[name]) if name in CROWDS else ("",):
      t = {**world, **world["crowd"]} if crowd and "crowd" in world else world
      for variant, factor in t.get("variants", {"": 1}).items():
        for sex in ("male", "female"):
            only = lambda w: [n * s for n, s in zip(w, t[sex]["share"])] if crowd and "share" in t[sex] else w
            everyone = only(people(sex, t["ages"], 18, None))
            limits = CLASSES[sex]
            asks = [(f"{lo}plus" if hi is None else f"{lo}-{hi}", lo, hi, None) for lo, hi in AGES]
            if t["model"] == "lift":
                mids = [limits[0] * 0.92] + [(a + b) / 2 for a, b in zip(limits, limits[1:])] + [limits[-1] * 1.12]
                asks += [(n, 18, None, kg) for n, kg in zip([f"to{c}" for c in limits] + [f"over{limits[-1]}"], mids)]
            for tag, lo, hi, kg in asks:
                w = only(people(sex, t["ages"], lo, hi))
                rows = [[x * factor, *shares(t, sex, w, everyone, x, kg, crowd)] for x in SCORES[name]]
                groups[".".join([name + ("_" + variant if variant else ""), *([crowd] if crowd else []), sex, tag])] = rows

old = json.loads(OUT.read_text("utf8"))      # checks of the normal distribution and of number formats, from SciPy and Python; nothing here changes them
OUT.write_text(json.dumps({"ndtr": old["ndtr"], "ndtri_exp": old["ndtri_exp"], "format": old["format"], "groups": groups}, separators=(",", ":")), "utf8")
print(len(groups), "groups,", sum(map(len, groups.values())), "scores,", OUT.stat().st_size, "bytes")
