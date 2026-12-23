// Health-data consent on the client (C29): the health sheet, the consent record, and consentRetry for every health
// write (saved results, weigh-ins and goals, measurements, photos, habits). Loaded by assets/js/auth.js only when it
// is needed: on sign-in, or the first time a page calls one of BMAuth's consent functions while someone is signed in.
// Pages never include it themselves, so the public pages (signed out) never download it. auth.js keeps the same API
// (BMAuth.hasHealthConsent, healthConsent, recordHealthConsent, withdrawHealthConsent, consentRetry) as small
// functions that load this file once and hand over; isConsentError and healthParagraphHTML stay in auth.js (sync).
//
// One record per account (public.health_consents: user_id, version, consented_at), written here directly, never
// through profiles. It counts only for the current policy version (BMLegal.POLICY_VERSION, assets/js/legal.js);
// after a material policy change the sheet asks again. The database refuses health rows without a record
// (consent_required), so every write path keeps its unsent data and runs again after "I agree".
//   hasHealthConsent()      -> Promise<boolean>  current record (read once per page, then cached)
//   healthConsent(opts)     -> Promise<boolean>  the health sheet; one sheet for all callers at the same time
//   recordHealthConsent()   -> Promise<true>     the write alone (the photo sheet records it with its own tap)
//   withdrawHealthConsent() -> Promise<true>     deletes the record (Settings)
//   consentRetry(fn, opts)  -> fn's result; asks first when needed, and once more if the database says no
// window.BMConsent(host) builds these once for auth.js; host: { user(), client(), emit, toast, esc, sbErr,
// isConsentError, HC_TITLE, HC_TEXT } (auth.js's own helpers, so the sheet and the toast are the same ones).
(function () {
  window.BMConsent = function (host) {
    var user = host.user, client = host.client, emit = host.emit, toast = host.toast, esc = host.esc, sbErr = host.sbErr;
    var isConsentError = host.isConsentError, HC_TITLE = host.HC_TITLE, HC_TEXT = host.HC_TEXT;
    var HC_DECLINED = "Saving to your account needs your OK to store health info.";   // after "Not now"
    var HC_LATER = "bm.hcLater";                         // sessionStorage: this account said "Not now" in this tab
    function report(stage, extra) { if (window.BMReport) { try { window.BMReport("health_consent", Object.assign({ stage: stage }, extra || {})); } catch (x) {} } }

    var legalP = null;
    function legal() {                                   // window.BMLegal, loading assets/js/legal.js if the page hasn't
      if (window.BMLegal) return Promise.resolve(window.BMLegal);
      if (!legalP) legalP = new Promise(function (res, rej) {
        var s = document.createElement("script");
        s.src = "/assets/js/legal.js";
        s.onload = function () { if (window.BMLegal) res(window.BMLegal); else { legalP = null; rej(new Error("legal.js")); } };
        s.onerror = function () { legalP = null; rej(new Error("legal.js")); };
        document.head.appendChild(s);
      });
      return legalP;
    }
    var errorsP = null;
    function errors() {                                  // window.BMErrors, loading assets/js/sb-errors.js if the page hasn't
      // (member pages include it before their area scripts; calculator pages don't). Always resolves: without the
      // classifier a consent refusal reads as an ordinary failure, and the save stays queued on this device.
      if (window.BMErrors) return Promise.resolve(window.BMErrors);
      if (!errorsP) errorsP = new Promise(function (res) {
        var s = document.querySelector('script[src="/assets/js/sb-errors.js"]') || document.createElement("script");
        var done = function () { if (!window.BMErrors) errorsP = null; res(window.BMErrors || null); };
        s.addEventListener("load", done); s.addEventListener("error", done);
        setTimeout(done, 5000);                          // a tag that already failed never fires again
        if (!s.parentNode) { s.src = "/assets/js/sb-errors.js"; document.head.appendChild(s); }
      });
      return errorsP;
    }
    // the error a write gets after "Not now": BMErrors kind 'consent', flagged consentDeclined so the area's own
    // error copy stays quiet (the toast below, or the save card, is the one message)
    function declined(e) { e = e || Object.assign(new Error("consent_required"), { code: "P0001", hint: "consent_required" }); e.consentDeclined = true; return e; }
    var hc = { uid: null };
    function hcFor(uid) { if (hc.uid !== uid) hc = { uid: uid, state: null, read: null, open: null, declined: false }; return hc; }
    function saidLater(uid) { try { return sessionStorage.getItem(HC_LATER) === uid; } catch (e) { return false; } }
    function setLater(uid, on) {
      try { if (on) sessionStorage.setItem(HC_LATER, uid); else if (saidLater(uid)) sessionStorage.removeItem(HC_LATER); } catch (e) {}
    }
    function consentState() {                            // "yes" | "no" | "stale" (an older version) | "unknown" (couldn't read)
      if (!user()) return Promise.resolve("no");
      var uid = user().id, h = hcFor(uid);
      if (h.state) return Promise.resolve(h.state);
      if (!h.read) h.read = Promise.all([legal(), client()]).then(function (v) {
        return v[1].from("health_consents").select("version").eq("user_id", uid).maybeSingle().then(function (r) {
          if (r.error) return "unknown";
          var st = !r.data ? "no" : r.data.version === v[0].POLICY_VERSION ? "yes" : "stale";
          if (hc === h) h.state = st;
          return st;
        });
      }).catch(function () { return "unknown"; }).then(function (st) { h.read = null; return st; });
      return h.read;
    }
    function hasHealthConsent() { return consentState().then(function (st) { return st === "yes"; }); }
    function recordHealthConsent() {
      if (!user()) return Promise.reject(new Error("signed out"));
      var uid = user().id;
      return Promise.all([legal(), client()]).then(function (v) {
        return v[1].from("health_consents").upsert({ user_id: uid, version: v[0].POLICY_VERSION, consented_at: new Date().toISOString() }, { onConflict: "user_id" });
      }).then(function (r) {
        if (r.error) throw sbErr(r);
        var h = hcFor(uid); h.state = "yes"; h.declined = false; setLater(uid, false);
        emit("bm:health-consent", { on: true });
        return true;
      });
    }
    function withdrawHealthConsent() {
      if (!user()) return Promise.reject(new Error("signed out"));
      var uid = user().id;
      return client().then(function (c) { return c.from("health_consents").delete().eq("user_id", uid); }).then(function (r) {
        if (r.error) throw sbErr(r);
        var h = hcFor(uid); h.state = "no"; h.declined = false;
        emit("bm:health-consent", { on: false });
        return true;
      });
    }
    // opts.auto: not from a tap (a sign-in upload); then it stays closed after "Not now" in this tab. Otherwise the
    // sheet opens at most once per page unless opts.again (the person tapped Save again).
    function healthConsent(opts) {
      opts = opts || {};
      if (!user()) return Promise.resolve(false);
      var uid = user().id, h = hcFor(uid);
      if (h.open) return h.open;
      if (h.state === "yes") return Promise.resolve(true);
      if (h.declined && !opts.again) return Promise.resolve(false);
      if (opts.auto && saidLater(uid)) return Promise.resolve(false);
      h.open = legal().then(healthSheet, function () { return false; }).then(function (ok) {
        h.open = null;
        if (!ok) { h.declined = true; setLater(uid, true); }
        return ok;
      });
      return h.open;
    }
    // The same bottom sheet as the save and weigh-in sheets (BMMembers.sheet), with a plain fallback on pages without it.
    function openSheet(html, o) {
      if (window.BMMembers && window.BMMembers.sheet) return window.BMMembers.sheet(html, o);
      var d = document.createElement("dialog"), opener = document.activeElement, closed = false;
      d.className = "mb-sheet ph-no-capture " + o.cls;
      d.setAttribute("aria-labelledby", "bm-hc-h");
      d.innerHTML = '<div class="mb-sheethead"><h2 id="bm-hc-h">' + esc(o.title) + "</h2></div>" + html;
      document.body.appendChild(d);
      function close(val) {
        if (closed) return; closed = true;
        d.close(); d.remove();
        if (opener && opener.focus && document.contains(opener)) opener.focus();
        if (o.onClose) o.onClose(val);
      }
      d.addEventListener("cancel", function (e) { e.preventDefault(); close(); });
      d.showModal();
      return { el: d, close: close };
    }
    function healthSheet(L) {
      return new Promise(function (resolve) {
        var body = '<p class="mb-body" id="bm-hc-text">' + esc(HC_TEXT) + "</p>" +
          // the account age rule, confirmed here rather than at sign-in (Tony, 2026-12-23): agreeing is the confirmation
          '<p class="mb-body bm-hc-age" id="bm-hc-age">By tapping I agree, you confirm you&rsquo;re ' + esc(window.BMLegal.MIN_AGE) + " or older.</p>" +   // BMLegal.MIN_AGE
          '<p class="mb-err" data-hc="err" role="alert" hidden></p>' +
          '<button type="button" class="mb-btn" data-hc="agree">I agree</button>' +
          '<button type="button" class="mb-btn mb-ghost" data-hc="later">Not now</button>' +
          '<p class="mb-foot bm-hc-foot"><a class="mb-link" href="' + esc(L.HEALTH_DATA_URL) + '" target="_blank" rel="noopener">Health data policy</a></p>';
        var agreed = false, busy = false, opener = document.activeElement;
        var sh = openSheet(body, { title: HC_TITLE, cls: "bm-hc", onClose: function () {
          resolve(agreed);
          // focus goes back to what opened it, once the caller has re-enabled it (a save button is disabled while saving)
          setTimeout(function () {
            var a = document.activeElement;
            if (opener && opener.focus && document.contains(opener) && (!a || a === document.body)) opener.focus({ preventScroll: true });
          }, 0);
        } }), d = sh.el;
        d.setAttribute("aria-describedby", "bm-hc-text bm-hc-age");
        d.setAttribute("data-health-sheet", "");
        var err = d.querySelector('[data-hc="err"]'), yes = d.querySelector('[data-hc="agree"]');
        d.addEventListener("click", function (e) {
          var b = e.target.closest && e.target.closest("[data-hc]"); if (!b || busy) return;
          if (b.dataset.hc === "later") sh.close();
          if (b.dataset.hc !== "agree") return;
          busy = true; yes.disabled = true; err.hidden = true;
          recordHealthConsent().then(function () { agreed = true; sh.close(); }, function (e) {
            report("record", { status: (e && e.status) || 0, code: (e && e.code) || "" });
            busy = false; yes.disabled = false;
            err.textContent = "Couldn\u2019t save that just now. Check your connection and try again."; err.hidden = false;
          });
        });
        d.addEventListener("keydown", function (e) {      // Tab stays inside the sheet (Escape is "Not now": the dialog's cancel)
          if (e.key !== "Tab") return;
          var f = Array.prototype.filter.call(d.querySelectorAll("button, a[href]"), function (x) { return !x.disabled && !x.hidden && x.getClientRects().length; });
          if (!f.length) return;
          var first = f[0], last = f[f.length - 1];
          if (e.shiftKey && (document.activeElement === first || !d.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && (document.activeElement === last || !d.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
        });
      });
    }
    // Runs fn (a health write: returns a promise, or a Supabase result whose .error may be consent_required). Asks for
    // consent first when there's no current record, and once more if the database still says consent_required; after
    // "I agree" fn runs again. On "Not now" (or Escape) it rejects with the consent error (BMErrors kind 'consent',
    // flagged e.consentDeclined, so the caller shows no generic error of its own) and fn's unsent data stays with the
    // caller. If the person agreed and the database still answers consent_required, it is reported (health_consent,
    // still_refused) and fn's own result or error goes back unflagged, so the caller shows its normal failure.
    // opts: auto (not from a tap), quiet (no toast; the caller explains), before() (keep the unsent data before the
    // sheet opens).
    function consentRetry(fn, opts) {
      opts = opts || {};
      var asked = false, agreed = false;
      if (!user()) return Promise.resolve().then(fn);
      function ask() {
        asked = true;
        if (opts.before) opts.before();
        return healthConsent(opts.auto ? { auto: true } : { again: true }).then(function (ok) { if (ok) agreed = true; return ok; });
      }
      function no(r, e) {
        if (!opts.quiet) toast(HC_DECLINED);
        throw declined((r && r.error) || e);
      }
      function again(r, e) {
        if (asked && agreed) {                           // they agreed, and the database still says no: a failure, not a "Not now"
          report("still_refused");
          if (r) return r;
          throw e;
        }
        if (asked) return no(r, e);                      // asked already and they said "Not now"
        if (user()) hcFor(user().id).state = null;
        return ask().then(function (ok) { return ok ? Promise.resolve().then(fn) : no(r, e); });
      }
      function run() {
        return Promise.resolve().then(fn).then(function (r) {
          return r && r.error && isConsentError(r.error) ? again(r) : r;
        }, function (e) {
          if (!isConsentError(e)) throw e;
          return again(undefined, e);
        });
      }
      return errors().then(consentState).then(function (st) {   // the classifier first: run() tells consent_required apart with it
        if (st === "yes" || st === "unknown") return run();   // unknown: the database decides, and we ask if it says no
        return ask().then(function (ok) { return ok ? run() : no(); });
      });
    }
    // warm-up on sign-in: the classifier, the policy version and the record, so the first health write doesn't wait
    // for a consent read of its own (a 500-row import shows its progress from the first part)
    function warm() { errors(); legal().catch(function () {}); consentState(); }
    return { hasHealthConsent: hasHealthConsent, healthConsent: healthConsent, recordHealthConsent: recordHealthConsent,
      withdrawHealthConsent: withdrawHealthConsent, consentRetry: consentRetry, warm: warm };
  };
})();
