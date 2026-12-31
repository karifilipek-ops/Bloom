// Five calculators start with answers already chosen (Male, 0-1 hr, Under 35, Lose fat). Skipping one quietly changes the number.
// Uses what 1-Rep Max already has: data-unset groups and the message under the button.
const P = "protein-calculator-1/index.html", T = "calorie-calculator-tdee/index.html";
const V = "vo2-max-calculator/index.html", D = "how-long-should-i-diet-calculator/index.html", M = "muscle-gain-potential-calculator/index.html";
const PICK = "Please pick male or female.";
const sexAsk = (f) => ({ file: f, find: `<div class="seg" data-name="sex">\n            <button data-value="m" aria-pressed="true">`, put: `<div class="seg" id="sex" data-name="sex" data-unset>\n            <button data-value="m">` });
const hours = (f) => [
  { file: f, find: `<div class="seg hr-tiles" data-name="hours" role="group"`, put: `<div class="seg hr-tiles" id="hours" data-name="hours" data-unset role="group"` },
  { file: f, find: `<button data-value="0.5" aria-pressed="true">`, put: `<button data-value="0.5">` },
];
export default {
  id: "03", title: "Nothing answered for you",
  variants: { only: [
    ...hours(P), ...hours(T),
    { file: P, find: `B.seg("sex", bodyFat.render)`, put: `B.seg("sex", function (v) { bodyFat.render(v || "m"); })` },
    { file: P, find: `<div class="seg" data-name="sex">\n            <button data-value="m" aria-pressed="true">`, put: `<div class="seg" id="sex" data-name="sex" data-unset>\n            <button data-value="m">` },
    { file: P, find: `<div class="seg" data-name="age">\n            <button data-value="1" aria-pressed="true">`, put: `<div class="seg" id="age" data-name="age" data-unset>\n            <button data-value="1">` },
    { file: P, find: `<div class="seg seg-stack3" data-name="goal">\n            <button data-value="cut" aria-pressed="true">`, put: `<div class="seg seg-stack3" id="goal" data-name="goal" data-unset>\n            <button data-value="cut">` },
    { file: P, find: `        if (!B.error(form, !(w > 0) ? "Please enter your weight." : "", "weight")) return;`, put: `        // the first question they haven't answered, top to bottom
        var ask = !sex() ? ["Please pick male or female.", "sex"] : !(w > 0) ? ["Please enter your weight.", "weight"] : !hoursSeg() ? ["Please pick your weekly workout hours.", "hours"] :
          !age() ? ["Please pick your age range.", "age"] : !goal() ? ["Please pick your goal.", "goal"] : ["", "weight"];
        if (!B.error(form, ask[0], ask[1])) return;` },
    { file: T, find: `        if (!B.error(form, !(w > 0) ? "Please enter your weight." : "", "weight")) return;`, put: `        var noHours = w > 0 && !hoursSeg();
        if (!B.error(form, !(w > 0) ? "Please enter your weight." : noHours ? "Please pick your weekly workout hours." : "", noHours ? "hours" : "weight")) return;` },
    sexAsk(V), sexAsk(D), sexAsk(M),
    { file: V, find: `        if (!(age > 0)) err = "Please enter your age.";`, put: `        if (!s) err = "${PICK}"; else if (!(age > 0)) err = "Please enter your age.";` },
    { file: V, find: `if (!B.error(form, err, firstEmpty ? firstEmpty.id : null)) return;`, put: `if (!B.error(form, err, !s ? "sex" : firstEmpty ? firstEmpty.id : null)) return;` },
    { file: D, find: `      var sex = B.seg("sex", function (v) {\n        bodyFat.render(v);`, put: `      var sex = B.seg("sex", function (v) {\n        bodyFat.render(v || "m");` },
    { file: D, find: `        var err = !(w > 0) ? "Please enter your body weight." :`, put: `        var err = !sex() ? "${PICK}" : !(w > 0) ? "Please enter your body weight." :` },
    { file: D, find: `if (!B.error(form, err, !(w > 0) ? "weight" : "goal")) return;`, put: `if (!B.error(form, err, !sex() ? "sex" : !(w > 0) ? "weight" : "goal")) return;` },
    { file: M, find: `document.getElementById("bf-out").textContent = low.value;\n        bodyFat.render(v);`, put: `document.getElementById("bf-out").textContent = low.value;\n        bodyFat.render(v || "m");` },
    { file: M, find: `var missing = !(hIn > 0) ?`, put: `var missing = !s ? "sex" : !(hIn > 0) ?` },
    { file: M, find: `var EMPTY = { "height-in": tall,`, put: `var EMPTY = { sex: "${PICK}", "height-in": tall,` },
  ] },
};
