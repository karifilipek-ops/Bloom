// The signed-in half of assets/js/auth.js: saves the database refused (the saved-results cap, or no OK to store health
// info yet), and signing out with what this browser keeps afterwards.
// auth.js loads this file once a session exists (a sign-in, or a stored one on page load), and before anything that
// needs it (BMAuth.signOut, unblockQueue, a refused save), so signed-out visitors never pay for it. It defines one
// factory and keeps only its own per-page notes (limitSaid, consentAsked): the queue, the user and the sign-out hooks
// stay in auth.js. If it can't load, nothing is lost: the queue stays on this device, and auth.js still removes the
// session on sign-out.
(function () {
  "use strict";
  window.BMAuthMember = function (k) {
    // k: { get, set, del, queue, emit, toast, refreshCards, upload, uploadOnce, signinMod, cards(), user(), hooks, endSession(),
    //      leaveWeight(), signedOut(), HABITS, QUEUE_KEY, UNBLOCK_KEY, UNBLOCK_EVERY, RESUME_KEY, DEL_KEY, TOKEN_KEY, SAVE_COPY }
    var get = k.get, set = k.set, del = k.del, queue = k.queue, emit = k.emit;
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

    // ---------- signing out, and what this browser keeps afterwards ----------
    // signOutSafely(opts): Habits' own before-sign-out step (its push device), then every A.beforeSignOut(fn) hook in
    // order (a hook resolving {cancel: true} stops here: nothing changes). Then this device's session only (scope
    // 'local'); if Supabase can't be reached, the session is removed from this browser anyway (auth.js's endSession).
    // Then everything of this account in this browser (clearUserLocal, clearHabitsLocal). Signed-out weigh-ins kept on
    // this device (bm.weighins, bm.weightSettings) stay. {skipHooks: true}: after deleting the account, when there is
    // nothing to ask. Resolves {ok: true} once no session is left in this browser; {ok: false} when it is still there
    // (nothing claims the person signed out, and the page stays signed in); {ok: false, cancelled: true} when a hook
    // stopped it. The hooks list is auth.js's (k.hooks), so hooks added before this file arrived are all here.
    // Saves of this account still on this device (blocked ones too): try to upload them, then ask before signing out,
    // since signing out removes them. 'Stay signed in' (or closing the sheet) cancels the sign-out. First in the list,
    // as when auth.js added it before any page could.
    k.hooks.unshift(function pendingSaves() {
      var user = k.user();
      if (!user || k.HABITS) return null;
      var uid = user.id, mine = function () { return queue().filter(function (x) { return x.owner === uid; }).length; };
      if (!mine()) return null;
      return Promise.race([k.uploadOnce().catch(function () {}), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {
        var n = mine();
        return n ? confirmSignOut(n) : null;
      });
    });
    function confirmSignOut(n) {                         // 'Stay signed in' / 'Sign out anyway' (assets/js/signin.js draws it)
      var msg = (n === 1 ? "1 result hasn\u2019t" : n + " results haven\u2019t") + " reached your profile yet. Signing out removes " + (n === 1 ? "it" : "them") + " from this device.";
      var ask = function () { return window.confirm(msg) ? null : { cancel: true }; };
      if (!window.BMMembers || !window.BMMembers.sheet) return ask();
      return k.signinMod().then(function (s) { return s.confirmSignOut(msg); }, ask);
    }
    function clearUserLocal(uid) {
      if (uid) {
        var q = queue(), keep = q.filter(function (x) { return x.owner !== uid; });
        if (keep.length !== q.length) { if (keep.length) set(QUEUE_KEY, JSON.stringify(keep)); else del(QUEUE_KEY); }
        del("bm.unblockAt." + uid);
        try { sessionStorage.removeItem("bm.charDraft." + uid); } catch (e) {}   // the character editor's unsaved draft
      }
      del(k.RESUME_KEY); del(k.DEL_KEY);
      del(k.TOKEN_KEY); del(k.TOKEN_KEY + "-code-verifier");
    }
    // Habits keeps a draft, the last view, its push installation and a "may use Habits" note per account: none of it
    // stays after sign-out or deletion, on any page, and this browser's push subscription for Habits ends.
    function clearHabitsLocal() {
      [localStorage, sessionStorage].forEach(function (st) {
        try {
          for (var i = st.length - 1; i >= 0; i--) {
            var key = st.key(i);
            if (key && (st === localStorage ? key.indexOf("bm.habits") === 0 : key.indexOf("bm.habitsOk.") === 0)) st.removeItem(key);
          }
        } catch (e) {}
      });
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
          navigator.serviceWorker.getRegistration("/habits/").then(function (r) { return r && r.pushManager ? r.pushManager.getSubscription() : null; })
            .then(function (sub) { return sub ? sub.unsubscribe() : null; }).catch(function () {});
        }
      } catch (e) {}
    }
    function signOutSafely(opts) {
      opts = opts || {};
      var user = k.user(), uid = user ? user.id : null;
      var steps = opts.skipHooks ? [] : [function () { return window.BMHabitsBeforeSignOut ? window.BMHabitsBeforeSignOut() : null; }].concat(k.hooks);
      var chain = Promise.resolve(null);
      steps.forEach(function (fn) {
        chain = chain.then(function (r) { return r && r.cancel ? r : Promise.resolve().then(fn).then(function (x) { return x && x.cancel ? x : null; }, function () { return null; }); });
      });
      return chain.then(function (r) {
        if (r && r.cancel) return { ok: false, cancelled: true };
        return k.endSession().then(function (gone) {
          if (!gone) return { ok: false };                 // the session is still in this browser: still signed in, and said so; nothing cleared
          k.leaveWeight();
          clearUserLocal(uid);
          clearHabitsLocal();
          k.signedOut();
          return { ok: true };
        });
      });
    }

    return { refusal: refusal, block: block, blockedOf: blockedOf, askConsent: askConsent, clearBlocked: clearBlocked,
      unblockQueue: unblockQueue, unblockDue: unblockDue, blockedCounts: blockedCounts, confirmSignOut: confirmSignOut,
      clearUserLocal: clearUserLocal, clearHabitsLocal: clearHabitsLocal, signOutSafely: signOutSafely };
  };
})();
