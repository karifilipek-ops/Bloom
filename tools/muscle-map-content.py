# Builds assets/js/muscle-map/content.js from the supplied 3D asset map, so the game's 50 targets, lessons
# and location labels always match the model files exactly. Run: python3 tools/muscle-map-content.py
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
m = json.load(open(os.path.join(ROOT, "learn/muscle-map/assets/3d/Muscle_Map_Asset_Map.json")))
LESSONS = [("chest_core", "Chest & core"), ("shoulders_arms", "Shoulders & arms"), ("back", "Back"),
           ("thighs", "Thighs"), ("hips_glutes", "Hips & glutes"), ("lower_legs", "Lower legs")]
order = {k: i for i, (k, _) in enumerate(LESSONS)}
targets = sorted(m["targets"].values(), key=lambda t: (order[t["lesson"]], list(m["targets"]).index(t["id"])))
out = [{k: t[k] for k in ("id", "label", "kind", "parentMuscle", "lesson", "layer", "view", "locationLabel", "fact", "sourceUrl")} for t in targets]
assert len(out) == 50 and len({t["id"] for t in out}) == 50
js = ("// Muscle Map content: the 50 identification targets (muscles, named heads, portions and one group), generated\n"
      "// by tools/muscle-map-content.py from learn/muscle-map/assets/3d/Muscle_Map_Asset_Map.json. Do not edit by hand.\n"
      "// Anatomy is not expert-reviewed (see the asset map's anatomicalReview notes).\n(function (root) {\n"
      "  var LESSONS = " + json.dumps([{"id": k, "label": l} for k, l in LESSONS]) + ";\n"
      "  var MUSCLES = " + json.dumps(out, indent=1, ensure_ascii=False).replace("\n", "\n  ") + ";\n"
      "  if (typeof module === 'object' && module.exports) module.exports = { MUSCLES: MUSCLES, LESSONS: LESSONS };\n"
      "  else { root.MM_MUSCLES = MUSCLES; root.MM_LESSONS = LESSONS; }\n})(typeof globalThis !== 'undefined' ? globalThis : this);\n")
open(os.path.join(ROOT, "assets/js/muscle-map/content.js"), "w").write(js)
print("wrote", len(out), "targets")
