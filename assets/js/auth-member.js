// The signed-in half of assets/js/auth.js: saves the database refused (the saved-results cap, or no OK to store health
// info yet). auth.js loads this file once a session exists (a sign-in, or a stored one on page load), and before
// anything that needs it (unblockQueue, a refused save), so signed-out visitors never pay for it. Signing out lives in
// auth.js and never waits for this file. It defines one factory and keeps only its own per-page notes (limitSaid,
// consentAsked): the queue and the user stay in auth.js. If it can't load, nothing is lost: the queue stays on this
// device.
(function () {
  "use strict";
  window.BMAuthMember = function (k) {
    // k: { get, set, queue, emit, toast, refreshCards, upload, cards(), user(), HABITS, QUEUE_KEY, UNBLOCK_KEY, UNBLOCK_EVERY, SAVE_COPY }
    var get = k.get, set = k.set, queue = k.queue, emit = k.emit;
    var QUEUE_KEY = k.QUEUE_KEY, UNBLOCK_KEY = k.UNBLOCK_KEY, UNBLOCK_EVERY = k.UNBLOCK_EVERY, SAVE_COPY = k.SAVE_COPY;

    // ---------- saves the database refused: the saved-results cap, or no OK to store health info yet ----------
    function refusal(err) {                              // "limit" | "consent" | null (any other error: retried as before)
      var kind = null;
      try { kind = window.BMErrors && window.BMErrors.kind ? window.BMErrors.kind(err) : null; } catch (e) {}
      var text = String((err && err.message) || "") + " " + String((err && err.hint) || "");
      if (kind === "consent" || (!kind && /consent_required/.test(text))) return "consent";
      if (/saved_results_limit/.test(text)) return "limit";
      return null;
    }
    var limitSaid = false, consentAsked = false;
    function block(ids, why, uid, extra) {
      var q = queue(), n = 0;
      q.forEach(function (x) { if (ids.indexOf(x.client_id) >= 0) { x.blocked = why; if (!x.owner) x.owner = uid; n++; } });
      if (n) set(QUEUE_KEY, JSON.stringify(q));
      set(UNBLOCK_KEY + uid, String(Date.now()));        // the 24-hour retry counts from this try
      emit("bm:queue-change", {});
      if (why === "consent") return;                     // upload() has asked already (consentRetry); the card says it
      var onCard = extra && k.cards().some(function (c) { return c.isConnected && c.dataset.cid === extra.client_id; });
      if (!limitSaid && !onCard) k.toast(SAVE_COPY.limit); // once per page; a card says it in place
      limitSaid = true;
    }
    function blockedOf(cid) { var r = queue().filter(function (x) { return x.client_id === cid; })[0]; return r && r.blocked || null; }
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

    return { refusal: refusal, block: block, blockedOf: blockedOf, askConsent: askConsent, clearBlocked: clearBlocked,
      unblockQueue: unblockQueue, unblockDue: unblockDue, blockedCounts: blockedCounts };
  };
})();
