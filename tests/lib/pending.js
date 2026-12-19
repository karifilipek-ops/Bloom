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
"use strict";
const PENDING_HIT = [
  // A3c (95d7e7b): the character editor's colour and clothing chips and the name field
  { id: "A3c chips", batch: "A3c", sel: ".pf-chip" },
  { id: "A3c name field", batch: "A3c", sel: ".pf-text" },
];

// const t = pendingTracker(ok); const r = await targets48(p, scope, { pending: t.list }); t.note(r); ... t.stale("suite")
function pendingTracker(ok) {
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
    },
  };
}
module.exports = { PENDING_HIT, pendingTracker };
