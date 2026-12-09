// Food data for the protein-per-calorie demo. One row per food; values are for the serving shown.
// Generic foods: USDA FoodData Central, SR Legacy (values supplied by Tony; NOT yet re-checked
// against FDC from this build — the FDC site/API was unreachable from the build sandbox).
// David foods: davidprotein.com, as listed Dec 2026.
//
// amount: how to say a quantity naturally. `per` units of `unit` = one serving.
//   e.g. chicken: 100 g per serving, so 52 g protein -> 52 / 31 * 100 = 168 g.
window.PPC_FOODS = (function () {
  // David pint is hidden until Tony confirms whether 260 cal / 30 g is per serving or per pint.
  var SHOW_PINT = false;

  var FOODS = [
    // --- David ---
    { id: "david-bar", name: "David protein bar", david: true, serving: "1 bar", cal: 150, protein: 28,
      amount: { per: 1, one: "bar", many: "bars", dp: 1 } },                 // source: davidprotein.com, Dec 2026
    { id: "david-shake", name: "David protein shake", david: true, serving: "1 shake (chocolate)", cal: 150, protein: 30,
      amount: { per: 1, one: "shake", many: "shakes", dp: 1 } },             // source: davidprotein.com, Dec 2026
    { id: "david-cod", name: "David canned cod", david: true, serving: "1 can", cal: 70, protein: 18,
      amount: { per: 1, one: "can", many: "cans", dp: 1 } },                 // source: davidprotein.com, Dec 2026
    { id: "david-pint", name: "David pint", david: true, hidden: !SHOW_PINT, serving: "UNCONFIRMED", cal: 260, protein: 30,
      amount: { per: 1, one: "pint", many: "pints", dp: 1 } },               // source: davidprotein.com, Dec 2026 — per serving or per pint? TODO confirm

    // --- Generic (unbranded) ---
    { id: "chicken", name: "Chicken breast", serving: "100 g, cooked, skinless", cal: 165, protein: 31,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, chicken breast, meat only, roasted
    { id: "tuna", name: "Light tuna", serving: "100 g, canned in water, drained", cal: 116, protein: 25.5,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, light tuna, canned in water, drained
    { id: "egg-white", name: "Egg whites", serving: "100 g", cal: 52, protein: 10.9,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, egg white, raw
    { id: "greek-yogurt", name: "Greek yogurt", serving: "100 g, plain nonfat", cal: 59, protein: 10.2,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, Greek yogurt, plain, nonfat
    { id: "cottage", name: "Cottage cheese, 2%", serving: "100 g", cal: 81, protein: 10.5,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, cottage cheese, lowfat, 2% milkfat
    { id: "salmon", name: "Salmon (farmed)", serving: "100 g, cooked", cal: 206, protein: 22.1,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, Atlantic salmon, farmed, cooked, dry heat
    { id: "egg", name: "Whole egg", serving: "1 large", cal: 72, protein: 6.3,
      amount: { per: 1, one: "egg", many: "eggs", dp: 1 } },                 // source: USDA FDC SR Legacy, egg, whole, raw, large
    { id: "beans", name: "Black beans", serving: "100 g, cooked", cal: 132, protein: 8.9,
      amount: { per: 100, one: "g", many: "g", dp: 0 } },                    // source: USDA FDC SR Legacy, black beans, mature seeds, cooked, boiled
    { id: "milk", name: "Whole milk", serving: "1 cup", cal: 149, protein: 7.7,
      amount: { per: 1, one: "cup", many: "cups", dp: 1 } },                 // source: USDA FDC SR Legacy, milk, whole, 3.25% milkfat, 1 cup
    { id: "pb", name: "Peanut butter", serving: "2 tbsp", cal: 190, protein: 7,
      amount: { per: 2, one: "tbsp", many: "tbsp", dp: 0 } },                // source: typical US label value (2 tbsp)
    { id: "almonds", name: "Almonds", serving: "1 oz", cal: 164, protein: 6,
      amount: { per: 1, one: "oz", many: "oz", dp: 1 } },                    // source: USDA FDC SR Legacy, almonds, 1 oz
    { id: "typical-bar", name: "Typical protein bar", serving: "1 bar (category average)", cal: 200, protein: 20,
      amount: { per: 1, one: "bar", many: "bars", dp: 1 } }                  // source: category average, unbranded
  ];

  return FOODS.filter(function (f) { return !f.hidden; });
})();

// David products used by "The David fix".
window.PPC_DAVID = {
  bar: { protein: 28, cal: 150 },
  shake: { protein: 30, cal: 150 },
  BARS_PER_CARTON: 12,
  SHAKES_PER_PACK: null   // TODO: shake pack size unknown — show shakes per week only until confirmed
};
