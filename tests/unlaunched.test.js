// The test site shows what the live site shows: Habits, photos, measurements, XP and Learn stay out of sight there until
// they are asked for (?unlaunched=1), so what is reviewed is what would go live.   node tests/unlaunched.test.js
const fs = require("fs"), path = require("path"), vm = require("vm");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), src = read("assets/js/layout.js");
const i = src.indexOf("window.BM_UNLAUNCHED = (function"), rule = src.slice(i, src.indexOf("})();", i) + 5);
const host = src.split("\n").find((l) => /window\.BM_PUBLIC_HOST\s*=/.test(l));
const see = (hostname, pathname = "/", search = "", store = {}) => {
  const location = { hostname, pathname, search }, window = { location };
  vm.runInNewContext(host + "\n" + rule, { window, location, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } } });
  return window.BM_UNLAUNCHED;
};
const T = "trainbloom-calculators-git-x-bloom-f5b2.vercel.app";
ok(["bodymath.io", "www.bodymath.io", "trainbloom-calculators.vercel.app"].every((h) => see(h, "/", "?unlaunched=1", { "bm.unlaunched": "1" }) === undefined), "the live site: not decided here, and the address can't switch anything on");
ok(["/", "/profile/", "/trending-weight-tracker/"].every((p) => see(T, p) === false), "the test site: home, Profile and Weight hide what isn't launched");
const kept = {}; ok(see(T, "/profile/", "?unlaunched=1", kept) === true && see(T, "/profile/", "", kept) === true, "?unlaunched=1 shows it, and that browser remembers");
ok(see(T, "/profile/", "?unlaunched=0", kept) === false && see(T, "/profile/", "", kept) === false, "?unlaunched=0 ends it");
ok(["/habits/", "/progress-photos/", "/body-measurements/"].every((p) => see(T, p) === true), "an unlaunched page opened by its own address still works there");
ok(see("localhost") === true && see("127.0.0.1") === true, "a local copy shows everything");
const profile = read("assets/js/profile.js");
ok(!/\(A\.photos \?/.test(profile) && (profile.match(/A\.photos && window\.BM_UNLAUNCHED !== false \?/g) || []).length === 3, "Profile's three photo and measurement doors ask it");
ok(/BM_UNLAUNCHED !== false/.test(read("assets/js/body-entry.js")) && /BM_UNLAUNCHED === false/.test(read("assets/js/members.js")), "so do the Weight page's door and the Habits tab");
ok(/BM_XP_ON = XP_LIVE \|\| window\.BM_UNLAUNCHED === true/.test(src) && /BM_LEARN_ON = LEARN_LIVE \|\| window\.BM_UNLAUNCHED === true/.test(src), "so do XP and Learn");
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
