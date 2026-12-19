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
  // A3b (3c3547d): the member header, the name under the room, card links, segment buttons, links, the history sheet
  { id: "A3b brand", batch: "A3b", sel: "html.mb-on .site-header .brand-mark", owner: ["a11y-members", "members"] },
  { id: "A3b header buttons", batch: "A3b", sel: ".mb-hbtn", owner: ["a11y-members", "members"] },
  { id: "A3b name", batch: "A3b", sel: ".mb-name", owner: ["a11y-members"] },
  { id: "A3b card line links", batch: "A3b", sel: ".mb-kline a", owner: ["a11y-members"] },
  { id: "A3b logged-today Edit", batch: "A3b", sel: ".mb-logged button", owner: ["a11y-members"] },
  { id: "A3b head links", batch: "A3b", sel: ".pf-headlink", owner: ["a11y-members"] },
  { id: "A3b profile segments", batch: "A3b", sel: "#profile .mb-seg button", owner: ["a11y-members"] },
  { id: "A3b sheet segments", batch: "A3b", sel: "dialog.mb-sheet .mb-seg button", owner: ["a11y-members"] },
  { id: "A3b profile links", batch: "A3b", sel: "#profile .mb-link", owner: ["a11y-members"] },
  { id: "A3b sheet links", batch: "A3b", sel: "dialog.mb-sheet .mb-link", owner: ["a11y-members"] },
  { id: "A3b footer links", batch: "A3b", sel: "#profile .mb-foot a", owner: ["a11y-members"] },
  { id: "A3b sheet close", batch: "A3b", sel: ".mb-x", owner: ["a11y-members"] },
  { id: "A3b history close", batch: "A3b", sel: ".pf-x", owner: ["a11y-members"] },
  { id: "A3b history delete", batch: "A3b", sel: ".pf-del", owner: ["a11y-members"] },
  { id: "A3b history Delete/Cancel", batch: "A3b", sel: ".pf-mini", owner: ["a11y-members"] },
  { id: "A3b weigh-in field", batch: "A3b", sel: "dialog.mb-sheet .mb-step input", owner: ["a11y-members"] },
  // A3b (d724b24, 7537bf5): the sign-in tab and Google's button
  { id: "A3b account button", batch: "A3b", sel: ".bm-acct-btn", owner: ["signin"] },
  { id: "A3b Google button", batch: "A3b", sel: ".bm-google", owner: ["a11y-members", "signin"] },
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
