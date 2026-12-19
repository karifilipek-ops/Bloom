// Controls whose 48px hit box waits on one of Tony's approvals (DESIGN.md gap 5). The CSS that gives them 48px lives on
// side branches until it is approved:
//   A3b  invisible hit areas      claude/youthful-hopper-2u9hml-pending-A3b
//   A3c  taller / wider controls  claude/youthful-hopper-2u9hml-pending-A3c-profile
// A 48px scan passes `{ pending: PENDING_HIT }` to targets48 (tests/lib/hitbox.js): a small control matching an entry is
// reported in `pendingSmall`, not `small`. Every other control is still checked in full, and overlaps are checked for
// every control, pending or not.
// The list cannot go stale: pendingTracker() counts, per entry, the controls it matched in a run and how many were small.
// An entry that matched controls and found none of them small already holds, and stale() FAILS the suite, so the entry
// comes off this list in the same change that lands its CSS (each side branch deletes its own entries).
// One selector per entry, so one control fixed is enough to make its entry stale.
// Each entry names the suite(s) that own it (owner): a suite that owns an entry must match at least one control with it.
// stale() also FAILS when an owned entry matched nothing in its owning suite (a broken or outdated selector would
// otherwise exempt nothing and never be noticed). Suites pass their name to pendingTracker(ok, suite):
//   "a11y-members" (tests/a11y-members.browser.js), "members" (members.browser.js), "signin" (signin.browser.js).
"use strict";
const PENDING_HIT = [
  // A3c (95d7e7b): the character editor's colour and clothing chips and the name field
  { id: "A3c chips", batch: "A3c", sel: ".pf-chip", owner: ["members"] },
  { id: "A3c name field", batch: "A3c", sel: ".pf-text", owner: ["members"] },
];

// const t = pendingTracker(ok, "suite"); const r = await targets48(p, scope, { pending: t.list }); t.note(r); ... t.stale("label")
function pendingTracker(ok, suite) {
  if (!suite) throw new Error("pendingTracker(ok, suite): name the suite (owner) so owned entries that match nothing fail");
  const seen = {};
  return {
    list: PENDING_HIT,
    note(r) {
      for (const [id, v] of Object.entries(r.pendingSeen || {})) { const e = seen[id] = seen[id] || { matched: 0, small: 0 }; e.matched += v.matched; e.small += v.small; }
      return r;
    },
    stale(label) {
      const stale = Object.entries(seen).filter(([, v]) => v.matched && !v.small).map(([id, v]) => `${id} (${v.matched} matched, all 48x48)`);
      const live = Object.entries(seen).filter(([, v]) => v.small).map(([id, v]) => `${id} ${v.small}/${v.matched}`);
      ok(!stale.length, `${label}: no stale PENDING entry in tests/lib/pending.js` + (stale.length ? "; these already hold, take them off the list: " + stale.join(", ") : " (still pending here: " + (live.join(", ") || "none matched") + ")"));
      const lost = PENDING_HIT.filter((e) => (e.owner || []).includes(suite) && !(seen[e.id] && seen[e.id].matched)).map((e) => `${e.id} (${e.sel})`);
      ok(!lost.length, `${label}: every PENDING entry owned by ${suite} matched a control` + (lost.length ? "; matched nothing (fix the selector, or take the entry off the list): " + lost.join(", ") : ""));
    },
  };
}
module.exports = { PENDING_HIT, pendingTracker };
