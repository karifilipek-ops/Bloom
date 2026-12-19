// The signed-in half of assets/js/auth.js: retrying saves the database held back (the saved-results cap, or no OK to
// store health info yet) and X6's consent sheet for them. auth.js loads this file once a session exists (a sign-in, or
// a stored one on page load), and before anything that needs it (unblockQueue, a save held back for consent), so
// signed-out visitors never pay for it. Refusals, held-back saves and signing out stay in auth.js, so none of them
// waits for this file. It defines one factory and keeps only its own per-page note (consentAsked): the queue and the
// user stay in auth.js. If it can't load, nothing is lost: held-back saves stay on this device.
(function () {
  "use strict";
  window.BMAuthMember = function (k) {
    // k: { get, set, queue, emit, refreshCards, upload, user(), HABITS, QUEUE_KEY, UNBLOCK_KEY, UNBLOCK_EVERY }
    var get = k.get, set = k.set, queue = k.queue, emit = k.emit;
    var QUEUE_KEY = k.QUEUE_KEY, UNBLOCK_KEY = k.UNBLOCK_KEY, UNBLOCK_EVERY = k.UNBLOCK_EVERY;
    var consentAsked = false;
    // X6's health consent sheet (BMAuth.healthConsent), at most once per page unless asked again from a button.
    function askConsent(again) {
      var A = window.BMAuth;
      k.refreshCards();
      if (!A || typeof A.healthConsent !== "function" || (consentAsked && !again)) return Promise.resolve(false);
      consentAsked = true;
      return Promise.resolve().then(function () { return A.healthConsent(again ? { again: true } : undefined); }).then(function (ok) {
        if (ok) return unblockQueue("consent").then(function () { return true; });
        k.refreshCards(); return false;
      }, function () { return false; });
    }
    // unblockQueue(reason): clears blocked: reason ("limit", "consent", or "all") on this account's pending saves and
    // uploads once; a repeated refusal marks them again (no loop). Called when: a saved result is deleted in History
    // (limit); Profile reads fewer than 1,000 saved results (limit); bm:consent-given (consent); every new sign-in
    // (all); and on page load at most once every 24 hours, by UNBLOCK_KEY + uid (all).
    function clearBlocked(uid, reason) {
      var q = queue(), n = 0;
      q.forEach(function (x) { if (x.blocked && x.owner === uid && (reason === "all" || x.blocked === reason)) { delete x.blocked; n++; } });
      if (n) { set(QUEUE_KEY, JSON.stringify(q)); emit("bm:queue-change", {}); }
      return n;
    }
    function unblockQueue(reason) {
      var user = k.user();
      if (!user || k.HABITS) return Promise.resolve({ saved: 0 });
      if (!clearBlocked(user.id, reason || "all")) return Promise.resolve({ saved: 0 });
      k.refreshCards();
      return k.upload().catch(function () { return { saved: 0 }; });
    }
    function unblockDue(uid) {                           // the once-a-day retry (space freed or consent given elsewhere)
      if (!queue().some(function (x) { return x.blocked && x.owner === uid; })) return false;
      var at = +get(UNBLOCK_KEY + uid) || 0, now = Date.now();
      if (now - at < UNBLOCK_EVERY && at < now + UNBLOCK_EVERY) return false;
      set(UNBLOCK_KEY + uid, String(now));
      return true;
    }
    function blockedCounts() {                           // for History: this account's blocked saves on this device
      var out = { limit: 0, consent: 0 }, user = k.user();
      if (user) queue().forEach(function (x) { if (x.blocked && x.owner === user.id && out[x.blocked] != null) out[x.blocked]++; });
      return out;
    }

    return { askConsent: askConsent, clearBlocked: clearBlocked, unblockQueue: unblockQueue, unblockDue: unblockDue,
      blockedCounts: blockedCounts };
  };
})();
