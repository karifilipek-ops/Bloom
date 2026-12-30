// Accounts and saved results (Supabase). Loaded by layout.js on every page where accounts can be on (BM_ACCOUNTS_ON);
// where they are off, layout.js loads assets/js/auth-off.js instead, which sets the same accounts-off BMAuth as stub().
//
// Rules this file follows:
// - Calculators stay fully public. Nobody has to sign in to use one.
// - No anonymous Supabase users. A visitor who taps Save gets the result kept in this browser's local storage
//   (key "bm.saveQueue") until they sign in; then it's uploaded to their account and the local copy is cleared,
//   but only after the upload succeeded. Works the same for new and existing accounts.
// - Every save is a snapshot: its own row, never edited.
// - "Continue with Google" uses Supabase's redirect flow, so it works on preview links and the live site.
// - "Continue with email" sends a 6-digit code (never a link: a link opens in Safari, which doesn't have this tab's
//   pending save). One sign-in component (mountSignIn) draws both on every surface.
// - In-app browsers (Instagram, TikTok, Facebook, Snapchat, ...) block Google sign-in, so there we hide it and open the
//   email code form instead.
// - Analytics never gets an account id, email, name, inputs or results (see analytics.js: cookieless, no identify).
//
// The Supabase library (assets/js/vendor/) is only downloaded when it's needed: someone is signed in, is
// coming back from Google, or taps Save / sign in. Everyone else never loads it.
(function () {
  var SUPABASE_URL = "https://ibuoklisbfeomrtjedui.supabase.co";
  var SUPABASE_KEY = "sb_publishable_vQnkT9sdxx17pyusUjBbCw_k59_JtcD";   // public by design; the database's RLS rules protect the data
  var LIB = "/assets/js/vendor/supabase-js-2.119.0.js";
  var TOKEN_KEY = "sb-ibuoklisbfeomrtjedui-auth-token";

  // Habits (/habits/) reads /api/habits/env (window.BM_HABITS_ENV), loaded by that page before this file. On the
  // test site it names the STAGING project; on the live site (HABITS_MODE=live) it says {live: true} and the page uses
  // the production project below, with accounts following the ACCOUNTS_LIVE switch (layout.js) like every other page.
  // Without either (Habits off, unlisted host, not configured) this file does nothing on those pages.
  // The whole TEST SITE (preview links) uses that staging project too when its host is set up for it (layout.js loads
  // /api/habits/env first there), so the weight tracker, profile, calculators and Habits share one account and XP.
  // The live site (bodymath.io) never does: it always uses the production project above.
  var HABITS = /^\/habits\//.test(location.pathname);
  var HENV = window.BM_HABITS_ENV;
  var LIVE_HOST = /^((www\.)?bodymath\.io|trainbloom-calculators\.vercel\.app)$/.test(location.hostname);   // the public hosts (see layout.js)
  // In-app browsers: one rule, decided before anything else so every BMAuth object (the stubs too) carries it.
  // Embedded webviews: Android '; wv)', and iOS WebKit without a 'Safari/' token (WKWebView).
  var UA = navigator.userAgent || "";
  var IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|TikTok|musical_ly|Bytedance|trill_|Snapchat|LinkedInApp|Pinterest|Barcelona|; wv\)/i.test(UA) ||
    /\bLine\//.test(UA) || (/iPhone|iPad|iPod/.test(UA) && /AppleWebKit/.test(UA) && !/Safari\//.test(UA));
  var APP_NAME = !IN_APP ? "" : /Instagram/i.test(UA) ? "Instagram" : /TikTok|musical_ly|Bytedance|trill_/i.test(UA) ? "TikTok"
    : /FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(UA) ? "Facebook" : /Snapchat/i.test(UA) ? "Snapchat" : /LinkedInApp/i.test(UA) ? "LinkedIn"
    : /Pinterest/i.test(UA) ? "Pinterest" : /Barcelona/i.test(UA) ? "Threads" : /\bLine\//.test(UA) ? "LINE" : "this app";
  function stub() { return { enabled: false, user: function () { return null; }, inApp: IN_APP, appName: APP_NAME }; }
  // A Google return that layout.js moved into sessionStorage is read below. Every early return here drops it, and
  // one older than this is ignored, so a page that never runs sign-in can't leave a toast for a later page.
  var OAUTH_FRESH = 10 * 60 * 1000;
  function dropOauth() { try { sessionStorage.removeItem("bm.oauth"); } catch (e) {} }
  var STAGING = !LIVE_HOST && !!(HENV && HENV.enabled && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(HENV.supabaseUrl || "") && HENV.supabaseUrl !== SUPABASE_URL);
  if (HABITS && !STAGING && !(HENV && HENV.live)) {
    dropOauth();
    window.BMAuth = stub();
    document.dispatchEvent(new CustomEvent("bm:auth-ready"));
    return;
  }
  // Progress photos and body measurements: the test site, or the live site once layout.js's PHOTOS_LIVE switch is on.
  // One value, exposed as BMAuth.photos; account deletion wipes photo files only when it is true.
  var PHOTOS = STAGING || (LIVE_HOST && window.BM_PHOTOS_LIVE === true);
  if (STAGING) {
    SUPABASE_URL = HENV.supabaseUrl;
    SUPABASE_KEY = HENV.supabaseKey;
    TOKEN_KEY = "sb-" + SUPABASE_URL.replace(/^https:\/\/([a-z0-9-]+)\..*$/, "$1") + "-auth-token";
  }
  // Fail closed: only the public hosts use the production project. Any other host (a preview link or local copy)
  // without a staging database has accounts off, and never contacts either project.
  if (!LIVE_HOST && !STAGING) {
    window.BM_ACCOUNTS_ON = false;
    dropOauth();
    window.BMAuth = stub();
    document.dispatchEvent(new CustomEvent("bm:auth-ready"));
    console.info("Bodymath: accounts are off on this host (no staging database configured).");
    return;
  }
  var QUEUE_KEY = "bm.saveQueue";
  var MAX_QUEUE = 50;                                   // pending saves kept on this device (blocked ones count too)
  // Saves the database refused for a reason that a retry alone won't fix are kept, marked blocked: "limit" (the
  // account is at the saved-results cap) or "consent" (no OK to store health info yet), and retried only on the
  // triggers in unblockQueue's comment. UNBLOCK_KEY + uid: when this device last tried them (Date.now()).
  var UNBLOCK_KEY = "bm.unblockAt.", UNBLOCK_EVERY = 24 * 60 * 60 * 1000;
  var SAVE_COPY = {
    limit: "You\u2019ve saved 1,000 results. Delete a few in your profile\u2019s History to save more.",
    consent: "Kept on this device. Saving to your profile needs your OK to store health info.",
    overflow: "Only your latest 50 unsaved results are kept on this device."
  };
  var tokenAtLoad = !!(function () { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } })();   // a sign-in after this is a new one
  var MAX_JSON = 8192;                                   // the database refuses inputs/results bigger than 8 KB

  // Calculator names saved in the database. The database accepts any lowercase name (so new tools need no
  // database change); this list is what the site actually saves. Add new calculators here.
  var CALCULATORS = {
    "/calorie-calculator-tdee/": "tdee",
    "/protein-calculator-1/": "protein",
    "/fiber-calculator/": "fiber",
    "/vo2-max-calculator/": "vo2_max",
    "/1-rep-max-calculator/": "one_rep_max",
    "/muscle-gain-potential-calculator/": "muscle_gain",
    "/how-long-should-i-diet-calculator/": "diet_length",
    "/where-do-you-rank/": "rank"
  };
  var NAME_OK = /^[a-z0-9][a-z0-9_-]{0,63}$/;

  var page = location.pathname.replace(/index\.html$/, "");
  if (page.slice(-1) !== "/") page += "/";
  if (/^\/(lab|tools)\//.test(page)) { dropOauth(); return; }
  var calculator = CALCULATORS[page] || null;
  if (calculator && !NAME_OK.test(calculator)) calculator = null;

  // The launch switch lives in layout.js (ACCOUNTS_LIVE), which runs first and sets window.BM_ACCOUNTS_ON.
  var accountsOn = window.BM_ACCOUNTS_ON;
  if (accountsOn === undefined) accountsOn = !LIVE_HOST;   // a page without layout.js (the same rule as layout.js)
  if (HABITS && STAGING) accountsOn = true;            // the test site's Habits: staging settings are present (checked above)
  if (!accountsOn) {
    dropOauth();
    window.BMAuth = stub();
    document.dispatchEvent(new CustomEvent("bm:auth-ready"));
    return;                                            // nothing else from this file runs: no UI, no Supabase, no Google
  }

  var css = document.createElement("link");
  css.rel = "stylesheet"; css.href = "/assets/css/auth.css";
  document.head.appendChild(css);

  // ---------- small helpers ----------
  function get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function set(key, v) { try { localStorage.setItem(key, v); return true; } catch (e) { return false; } }
  function del(key) { try { localStorage.removeItem(key); } catch (e) {} }
  // a failed Supabase result as an error with its HTTP status attached (BMErrors.withStatus, sb-errors.js, where the
  // page loads it; this file also runs on pages without it)
  function sbErr(r) { return window.BMErrors ? window.BMErrors.withStatus(r) : Object.assign(r.error, { status: r.status }); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function bytes(o) { try { return new Blob([JSON.stringify(o)]).size; } catch (e) { return JSON.stringify(o).length * 3; } }
  function queue() { try { var q = JSON.parse(get(QUEUE_KEY) || "[]"); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
  function emit(type, detail) { document.dispatchEvent(new CustomEvent(type, { detail: detail })); }

  // ---------- coming back from Google: take the one-time code out of the address bar right away ----------
  // (layout.js already moved it into sessionStorage before analytics could see the URL; this is the fallback)
  var params = new URLSearchParams(location.search);
  var oauth = null;
  try { oauth = JSON.parse(sessionStorage.getItem("bm.oauth") || "null"); sessionStorage.removeItem("bm.oauth"); } catch (e) {}
  // layout.js stamps it (t); one older than OAUTH_FRESH, or unstamped, was left by a page that never ran sign-in
  if (oauth && !(typeof oauth.t === "number" && Date.now() - oauth.t >= 0 && Date.now() - oauth.t < OAUTH_FRESH)) oauth = null;
  if (!oauth && (params.has("code") || params.has("error") || params.has("error_code") || params.has("error_description"))) {
    oauth = { code: params.get("code"), error: params.get("error"), error_code: params.get("error_code"), error_description: params.get("error_description") };
    ["code", "error", "error_code", "error_description", "state"].forEach(function (k) { params.delete(k); });
    var qs = params.toString();
    history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
  }

  // ---------- Supabase (loaded on demand) ----------
  var sbP = null, sb = null, user = null;
  function client() {
    if (sbP) return sbP;
    sbP = new Promise(function (res, rej) {
      if (window.supabase && window.supabase.createClient) return res();
      var s = document.createElement("script");
      s.src = LIB; s.onload = res; s.onerror = function () { sbP = null; window.BMReport && window.BMReport("auth_library", { stage: "load" }); var e = new Error("Couldn't load sign-in"); e.load = true; rej(e); };
      document.head.appendChild(s);
    }).then(function () {
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true, storageKey: TOKEN_KEY }
      });
      sb.auth.onAuthStateChange(function (event, session) {
        // Supabase asks for this callback to stay synchronous; do the real work just after.
        setTimeout(function () { onAuth(event, session); }, 0);
      });
      return sb;
    });
    return sbP;
  }

  function onAuth(event, session) {
    var was = user;
    authKnown = true;
    user = session && session.user ? session.user : null;
    if (user) { signingIn = false; member().catch(function () {}); }   // the signed-in code, once (see member())
    if (was && (!user || user.id !== was.id)) leaveWeight();   // their weigh-in never stays for the next person
    if (user && (!was || was.id !== user.id)) {
      emit("bm:signed-in", { id: user.id });
      consent().then(function (c) { c.warm(); }, function () {});
      if (!HABITS) {                                     // Habits pages don't carry saved results or weigh-ins
        dropOthers(user.id);                             // a pending save from another account never goes into this one
        claimQueue(user.id);                             // one saved while signed out is this account's from now on
        memberState = null;
        var signedAs = user.id, fresh = !tokenAtLoad || !!was;   // signed in on this page (or switched): try blocked saves again
        tokenAtLoad = false;
        // members beta: only an invited account saves (the database enforces it too); otherwise nothing is sent
        (BETA && window.BMMembers && window.BMAuth ? window.BMMembers.memberAllowed(window.BMAuth) : Promise.resolve({ member: true })).then(function (m) {
          if (!user || user.id !== signedAs) return;
          memberState = m.member ? "member" : m.error ? "unknown" : "not";
          if (!m.member) { refreshCards(); return; }
          fillWeight(signedAs);
          member().then(function (m) {
            if (!user || user.id !== signedAs) return;
            if (fresh || m.unblockDue(signedAs)) { set(UNBLOCK_KEY + signedAs, String(Date.now())); m.clearBlocked(signedAs, "all"); }
          }, function () {}).then(function () {          // without auth-member.js, held-back saves simply stay held back
            if (!user || user.id !== signedAs) return;
            upload().catch(function () {});              // kept on this device; the card says so
            pendingDeletes().forEach(removeSaved);
          });
        });
        // this browser's weigh-ins are never sent from here: only the Weight tab's Add (importWeighins) sends them
      }
      xpCheck();                                         // the XP total to compare later saves with
    }
    if (!user && was) emit("bm:signed-out", {});
    emit("bm:auth-change", {});
    renderAccount();
    refreshCards();
  }

  // ---------- XP (the test site, and the live site once layout.js's XP switch is on: window.BM_XP_ON) ----------
  // The database awards XP when something is saved (a weigh-in, a measurement, a profile, a first saved result).
  // After a save, the page asks for the account's XP total and, if it went up, says by how much. Nothing is shown
  // while the switch is off on the live site, on Habits pages (they show their own), or for accounts the database
  // won't tell (outside the Habits mode habit_xp_state answers 'habits unavailable').
  var xpTotal = null, xpChain = Promise.resolve();
  function xpCheck(label) {
    if (!(STAGING || window.BM_XP_ON === true) || HABITS || !user) return Promise.resolve(null);
    var uid = user.id;
    xpChain = xpChain.then(function () {
      return client().then(function (c) { return c.rpc("habit_xp_state"); }).then(function (r) {
        if (!r || r.error || !r.data || !user || user.id !== uid) return null;
        var now = +r.data.total || 0, before = xpTotal; xpTotal = now;
        if (label && before != null && now > before) toast("+" + (now - before) + " XP · " + label);
        return r.data;
      }, function () { return null; });
    });
    return xpChain;
  }

  // ---------- weigh-ins kept in this browser -> the account (W7; the rules: assets/js/auth-weight.js) ----------
  var W_LOCAL = "bm.weighins", W_SET = "bm.weightSettings";
  var weighinUpload = null;
  function readLocal() {
    var l = [];
    try { l = JSON.parse(get(W_LOCAL) || "[]"); } catch (e) {}
    return Array.isArray(l) ? l : [];
  }
  function editedAt(r) { var t = r && r.edited ? Date.parse(r.edited) : NaN; return isFinite(t) ? t : -Infinity; }
  function cleanLocal(list) {                           // { rows: one valid row per date, newest edit kept; skipped }
    var byDate = {}, rows = [];
    list.forEach(function (r) {
      if (!localRowOk(r)) return;
      var had = byDate[r.date];
      if (!had) { byDate[r.date] = r; rows.push(r.date); }
      else if (editedAt(r) > editedAt(had)) byDate[r.date] = r;
    });
    rows = rows.map(function (d) { return byDate[d]; });
    return { rows: rows, skipped: list.length - rows.length };
  }
  function uploadWeighins() {
    var local = readLocal(), settings = null;
    try { settings = JSON.parse(get(W_SET) || "null"); } catch (e) {}
    if (weighinUpload) return weighinUpload;
    if (!user || (!local.length && !settings)) return null;
    var uid = user.id, clean = cleanLocal(local);
    weighinUpload = consentRetry(function () { return weightMod().then(function (w) { return w.upload(uid, clean, settings); }); })
      .then(function (r) { weighinUpload = null; return r; }, function (e) { weighinUpload = null; throw e; });   // the browser copy stays; the Weight tab says so
    return weighinUpload;
  }

  // ---------- uploading saved results ----------
  var uploading = null, failed = {};
  // this account's pending saves that go up now (held-back ones wait for unblockQueue)
  function mine() { return queue().filter(function (r) { return !r.blocked && (!r.owner || (user && r.owner === user.id)); }); }
  function toSend(extra, q) {
    var seen = {};
    return (extra ? [extra] : []).concat(q).filter(function (r) { if (!r || !r.client_id || seen[r.client_id] || !NAME_OK.test(r.calculator || "")) return false; seen[r.client_id] = 1; return true; });
  }
  // Saved results are health data (C29): unsent saves stay queued until consent; `extra` (tapped now) asks again.
  // After "Not now" they are held back (blocked: "consent") until bm:consent-given / bm:health-consent or a new sign-in.
  function upload(extra) {
    var ids = user ? toSend(extra, mine()).map(function (r) { return r.client_id; }) : [], uid = user && user.id;
    if (!ids.length) return uploadOnce(extra);
    return consentRetry(function () { return uploadOnce(extra); }, { auto: !extra, quiet: true, before: function () {
      if (extra && queue().every(function (x) { return x.client_id !== extra.client_id; })) enqueue(extra);
    } }).catch(function (e) {
      if (uid && (isConsentError(e) || (e && e.consentDeclined))) {
        block(ids, "consent", uid, extra); setTimeout(refreshCards, 0);   // held back now, so the card says so as it redraws
      }
      throw e;
    });
  }
  function uploadOnce(extra) {
    // Upload everything queued on this device (plus `extra`, a result saved just now). Idempotent: each result has
    // a client_id, and the database ignores one it already has, so a retry or a second tab can't make duplicates.
    if (uploading) { var again = function () { return uploadOnce(extra); }; return uploading.then(again, again); }   // even if that one failed: this result still has to be sent or kept
    var q = mine();
    var rows = toSend(extra, q);
    if (!rows.length || !user) return Promise.resolve({ saved: 0 });
    var uid = user.id;
    function put(c, list) {
      var body = list.map(function (r) {
        return { user_id: uid, calculator: r.calculator, inputs: r.inputs || {}, results: r.results || {},
                 client_id: r.client_id, calculated_at: r.calculated_at || new Date().toISOString() };
      });
      return c.from("saved_results").upsert(body, { onConflict: "user_id,client_id", ignoreDuplicates: true }).then(function (r) {
        if (r.error) throw sbErr(r);
      });
    }
    // The database refuses a batch whole at the saved-results cap, so after such a refusal the rows go one at a time
    // (in order) until one is refused: the ones that went in leave the queue, the rest are held back as before.
    // Resolves { ok: rows saved, err, rest: rows not saved }.
    uploading = client().then(function (c) {
      return put(c, rows).then(function () { return { ok: rows, err: null, rest: [] }; }, function (err) {
        var whole = { ok: [], err: err, rest: rows };
        if (rows.length < 2) return whole;
        return refusalOf(err).then(function (why) {
          if (why !== "limit") return whole;
          var ok = [];
          function next(i) {
            if (i >= rows.length) return { ok: ok, err: null, rest: [] };
            return put(c, [rows[i]]).then(function () { ok.push(rows[i]); return next(i + 1); },
              function (e) { return { ok: ok, err: e, rest: rows.slice(i) }; });
          }
          return next(0);
        });
      });
    }, function (err) { return { ok: [], err: err, rest: rows }; }).then(function (res) {
      var sent = res.ok.map(function (r) { return r.client_id; });
      if (sent.length) {
        // Clear only what was uploaded (something saved in another tab meanwhile stays queued).
        var left = queue().filter(function (x) { return sent.indexOf(x.client_id) < 0; });
        if (left.length) set(QUEUE_KEY, JSON.stringify(left)); else del(QUEUE_KEY);
        res.ok.forEach(function (r) { savedRows[r.client_id] = r; });
        var onPage = function (id) { return (pendingResume && pendingResume.cid === id) || resumedCid === id || cards.some(function (c) { return c.isConnected && c.dataset.cid === id; }); };
        var fromQueue = q.filter(function (x) { return sent.indexOf(x.client_id) >= 0 && !(BETA && onPage(x.client_id)); }).length;   // the card itself says it's saved
        if (fromQueue) toast(fromQueue === 1 ? "Your saved result is now in your profile." : fromQueue + " saved results are now in your profile.");
        sent.forEach(function (id) { done[id] = true; });
        refreshCards();
        emit("bm:results-uploaded", { count: sent.length });
        xpCheck("Result saved");                         // test site: the first saved result earns XP
      }
      if (!res.err) return { saved: sent.length };
      var err = res.err, rest = res.rest.map(function (r) { return r.client_id; });
      // a refusal the queue holds back (limit; consent: upload() asks again, and holds them back after Not now) is not an error
      return refusalOf(err).then(function (why) {
        if (!why) {
          window.BMReport && window.BMReport("saved_results_upload", { stage: "upload", status: err && err.status, code: err && err.code });
          rest.forEach(function (id) { failed[id] = true; });
        }
        setTimeout(refreshCards, 0);
        // Keep the local copy. Nothing is lost; the next sign-in or page load tries again.
        if (extra && rest.indexOf(extra.client_id) >= 0 && queue().every(function (x) { return x.client_id !== extra.client_id; })) enqueue(extra);
        if (why === "limit") block(rest, why, uid, extra && rest.indexOf(extra.client_id) >= 0 ? extra : null);
        throw err;
      });
    }).then(function (r) { uploading = null; return r; }, function (e) { uploading = null; throw e; });
    return uploading;
  }

  // Each pending save remembers whose it is: saved while signed in, it's that account's; saved signed out, it goes to
  // whoever signs in next on this device. When someone else signs in, another account's pending saves are dropped.
  var memberState = null;                              // members beta: "member" | "not" | null (not known yet)
  function claimQueue(uid) {
    var q = queue(), n = 0;
    q.forEach(function (x) { if (!x.owner) { x.owner = uid; n++; } });
    if (n) set(QUEUE_KEY, JSON.stringify(q));
  }
  function dropOthers(uid) {
    var q = queue(), keep = q.filter(function (x) { return !x.owner || x.owner === uid; });
    if (keep.length !== q.length) { if (keep.length) set(QUEUE_KEY, JSON.stringify(keep)); else del(QUEUE_KEY); }
  }
  function enqueue(row) {
    if (user && !row.owner) row = Object.assign({}, row, { owner: user.id });
    var q = queue().filter(function (x) { return x.client_id !== row.client_id; });
    q.push(row);
    if (q.length > MAX_QUEUE) { q = q.slice(q.length - MAX_QUEUE); toast(SAVE_COPY.overflow); }   // keep the newest, and say so
    return set(QUEUE_KEY, JSON.stringify(q));
  }

  // ---------- health-data consent (C29): assets/js/consent.js, loaded on sign-in or first use ----------
  // BMAuth's consent API hands over to it. Signed out, or if it can't load: no consent, and consentRetry runs fn.
  var HC_TITLE = "Your health info";
  var HC_TEXT = "Bodymath stores the results, weigh-ins, measurements and habits you save so these tools can work. " +
    "This is health information. Only you can see it. We never sell it or use it for ads. You can download or delete it any time in Settings.";
  function isConsentError(e) { return !!(window.BMErrors && BMErrors.kind(e) === "consent"); }
  var consentP = null;
  function lazy(src, name, host) {                       // the API window[name](host) from src
    return new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = src;
      sc.onload = function () { if (window[name]) res(window[name](host)); else rej(new Error(src)); };
      sc.onerror = function () { rej(new Error(src)); };
      document.head.appendChild(sc);
    });
  }
  function consent() {
    if (!consentP) consentP = lazy("/assets/js/consent.js", "BMConsent", { user: function () { return user; }, client: client, emit: emit, toast: toast,
      esc: esc, sbErr: sbErr, isConsentError: isConsentError, HC_TITLE: HC_TITLE, HC_TEXT: HC_TEXT })
      .catch(function (e) { consentP = null; throw e; });
    return consentP;
  }
  var weightP = null;
  function weightMod() {
    if (!weightP) weightP = lazy("/assets/js/auth-weight.js", "BMAuthWeight", { client: client, sbErr: sbErr, del: del, get: get, xpCheck: xpCheck,
      toast: toast, emit: emit, editedAt: editedAt, W_LOCAL: W_LOCAL, W_SET: W_SET, TOKEN_KEY: TOKEN_KEY, bw: bw, bwField: bwField,
      user: function () { return user; }, memberState: function () { return memberState; }, resumedCid: function () { return resumedCid; }, localToday: localToday })
      .then(function (w) { weightOn = w; return w; }, function (e) { weightP = null; throw e; });
    return weightP;
  }
  function viaConsent(name, signedOut, failed) {
    return function () {
      var a = arguments;
      if (!user) return signedOut(a);
      return consent().then(function (c) { return c[name].apply(null, a); }, function (e) { return failed(a, e); });
    };
  }
  var notYet = function () { return Promise.resolve(false); }, refuse = function (a, e) { return Promise.reject(e || new Error("signed out")); };
  var runFn = function (a) { return Promise.resolve().then(a[0]); };
  var hasHealthConsent = viaConsent("hasHealthConsent", notYet, notYet);
  var healthConsent = viaConsent("healthConsent", notYet, notYet);
  var recordHealthConsent = viaConsent("recordHealthConsent", refuse, refuse);
  var withdrawHealthConsent = viaConsent("withdrawHealthConsent", refuse, refuse);
  var consentRetry = viaConsent("consentRetry", runFn, runFn);
  function healthParagraphHTML() {
    var url = window.BMLegal && window.BMLegal.HEALTH_DATA_URL;
    return '<p class="mb-body bm-hc-p" data-health-paragraph><strong>' + esc(HC_TITLE) + ".</strong> " + esc(HC_TEXT) +
      (url ? ' <a class="mb-link" href="' + esc(url) + '" target="_blank" rel="noopener">Health data policy</a>' : "") + "</p>";
  }

  // ---------- saves the database refused: the saved-results cap, or no OK to store health info yet ----------
  // Here, not in auth-member.js, so a refused save is held back (and its card says so) the moment it is refused.
  function refusal(err) {                              // "limit" | "consent" | null (any other error: retried as before)
    var kind = null;
    try { kind = window.BMErrors && window.BMErrors.kind ? window.BMErrors.kind(err) : null; } catch (e) {}
    var text = String((err && err.message) || "") + " " + String((err && err.hint) || "");
    if (kind === "consent" || (!kind && /consent_required/.test(text))) return "consent";
    if (/saved_results_limit/.test(text)) return "limit";
    return null;
  }
  var limitSaid = false;
  function block(ids, why, uid, extra) {
    var q = queue(), n = 0;
    q.forEach(function (x) { if (ids.indexOf(x.client_id) >= 0) { x.blocked = why; if (!x.owner) x.owner = uid; n++; } });
    if (n) set(QUEUE_KEY, JSON.stringify(q));
    set(UNBLOCK_KEY + uid, String(Date.now()));        // the 24-hour retry counts from this try
    emit("bm:queue-change", {});
    if (why === "consent") return;                     // upload() has asked already (consentRetry); the card says it
    var onCard = extra && cards.some(function (c) { return c.isConnected && c.dataset.cid === extra.client_id; });
    if (!limitSaid && !onCard) toast(SAVE_COPY.limit); // once per page; a card says it in place
    limitSaid = true;
  }
  function blockedOf(cid) { var r = queue().filter(function (x) { return x.client_id === cid; })[0]; return r && r.blocked || null; }

  // ---------- the signed-in code: assets/js/auth-member.js (retrying held-back saves, X6's consent sheet) ----------
  // Fetched once a session exists, or first by whatever needs it (unblockQueue, a save held back for consent);
  // signed-out visitors never download it. Signing out never waits for it. If it can't load (an error, no answer
  // within MEMBER_WAIT, or its factory throws) nothing is lost: held-back saves stay held back. One report per page; a
  // later call tries again. window.BM_MEMBER_WAIT (ms) shortens the wait for tests.
  var MEMBER_JS = "/assets/js/auth-member.js", MEMBER_WAIT = 10000, M = null, memberP = null, memberReported = false, memberTries = 0;
  function member() {
    if (memberP) return memberP;
    var wait = typeof window.BM_MEMBER_WAIT === "number" ? window.BM_MEMBER_WAIT : MEMBER_WAIT;
    memberP = new Promise(function (res, rej) {
      if (window.BMAuthMember) return res();
      var old = document.querySelector("script[data-bm-auth-member]");
      if (old) old.parentNode.removeChild(old);
      var s = document.createElement("script");
      s.src = MEMBER_JS + (memberTries++ ? "?try=" + memberTries : ""); s.async = true;   // a retry never joins a stalled request
      s.setAttribute("data-bm-auth-member", "1");
      s.onload = function () { if (window.BMAuthMember) res(); else rej(new Error("auth-member")); };
      s.onerror = function () { rej(new Error("auth-member")); };
      setTimeout(function () { rej(new Error("auth-member")); }, wait);   // a request that never answers counts as failed
      document.head.appendChild(s);
    }).then(function () {
      var m = window.BMAuthMember({ get: get, set: set, queue: queue, emit: emit, refreshCards: refreshCards, upload: upload,
        user: function () { return user; }, HABITS: HABITS, QUEUE_KEY: QUEUE_KEY, UNBLOCK_KEY: UNBLOCK_KEY, UNBLOCK_EVERY: UNBLOCK_EVERY });
      if (!m) throw new Error("auth-member");
      M = m;
      var b = M.blockedCounts(); if (b.limit || b.consent) emit("bm:queue-change", {});   // History's counts, now known
      return M;
    }).catch(function (e) {                              // a failed load, or a factory that throws
      memberP = null;
      if (!memberReported) { memberReported = true; try { if (window.BMReport) window.BMReport("auth_member", { stage: "load" }); } catch (x) {} }
      throw e;
    });
    return memberP;
  }
  function refusalOf(err) { return Promise.resolve(refusal(err)); }
  function unblockQueue(reason) {                      // see auth-member.js
    if (!user || HABITS) return Promise.resolve({ saved: 0 });
    return member().then(function (m) { return m.unblockQueue(reason); }, function () { return { saved: 0 }; });
  }
  document.addEventListener("bm:consent-given", function () { unblockQueue("consent"); });
  document.addEventListener("bm:health-consent", function (e) { if (e.detail && e.detail.on) unblockQueue("consent"); });   // X6's I agree

  // ---------- reading a calculation off the page ----------
  // A page can hand over its own calculation instead (window.BMSaveSource, used by "Where Do You Rank?", 1-Rep Max and Fiber):
  // snapshot() -> { inputs, results }, and resume(inputs) -> a promise that settles once the form is refilled.
  function snapshot() {
    var own = window.BMSaveSource && window.BMSaveSource.snapshot();
    if (own) return { inputs: fit(own.inputs), results: fit(own.results) };
    // Never save a number mid count-up. The card reads the result as soon as it is drawn, so the count has to go on afterwards.
    var B = window.Bloom;
    return B && B.finalNumbers ? B.finalNumbers(read) : read();
    function read() {
      var form = document.getElementById("form"), results = document.getElementById("results");
      var inputs = {}, out = {};
      if (form) {
        form.querySelectorAll(".seg[data-name]").forEach(function (g) {
          if (g.dataset.value != null) inputs[g.dataset.name] = g.dataset.value;
        });
        form.querySelectorAll("select[id]").forEach(function (e) { inputs[e.id] = e.value; });
        form.querySelectorAll("input[id]").forEach(function (e) {
          if (e.closest(".bm-save")) return;
          if (e.type === "number" || e.type === "range") { if (e.value !== "") inputs[e.id] = parseFloat(e.value); }
          else if (e.type === "checkbox") inputs[e.id] = e.checked;
          else if (e.type === "date" && e.value) inputs[e.id] = e.value;   // a local calendar date, kept as typed (no time zone shift)
        });
      }
      if (results) {
        results.querySelectorAll('[id^="r-"], [id^="g-"]').forEach(function (e) {
          if (e.tagName === "INPUT" || e.closest("[hidden]")) return;
          var t = ((e.dataset && e.dataset.final) || e.textContent || "").replace(/\s+/g, " ").trim();
          if (t) out[e.id.replace(/-/g, "_")] = t.slice(0, 600);
        });
      }
      return { inputs: fit(inputs), results: fit(out) };
    }
    // Stay under the database's 8 KB limit: drop the longest text first (big tables), never the headline numbers.
    function fit(o) {
      while (bytes(o) > MAX_JSON - 64) {
        var longest = Object.keys(o).sort(function (a, b) { return String(o[b]).length - String(o[a]).length; })[0];
        if (!longest) break;
        delete o[longest];
      }
      return o;
    }
  }

  // ---------- the "Save this to your profile" card, under each result ----------
  var cards = [], done = {};

  // Where the card goes on each calculator: right after this part of the results.
  var PLACE = {
    tdee: ":scope > #g-note",                   // end of "Find your daily target" (the profile's calorie goal), above the activity table
    protein: ":scope > #r-basis",               // the protein targets and the line under them
    fiber: ":scope > #r-basis",                 // the target, its range and the line saying what it's based on
    vo2_max: ":scope > #r-method",              // VO2 max, rating meter and stats (before the norms table)
    one_rep_max: ":scope > #lvl",               // the 1RM and the strength level (before the percentage table)
    muscle_gain: ":scope > #r-extra",           // the potential number and gauge (before the tables and timeline)
    creatine: ":scope > .stats",                // the daily dose and its stats (before the loading tip)
    diet_length: ":scope > .stats",             // weeks and stats (before the chart)
    rank: ":scope > .rk-actions"                // under the page's own Save button, which presses this card's
  };

  function makeCard(resume) {
    var results = document.getElementById("results");
    if (!calculator || !results) return;
    var card = results.querySelector(".bm-save");
    if (!card) {
      card = el("div", "bm-save ph-no-capture");
      card.setAttribute("aria-live", "polite");
      // Directly under the main result, above any long tables.
      var after = PLACE[calculator] && results.querySelector(PLACE[calculator]);
      var next = results.querySelector(":scope > .next-card");
      if (after) after.insertAdjacentElement("afterend", card);
      else if (next) results.insertBefore(card, next);
      else results.appendChild(card);
      card.addEventListener("click", function (e) {
        if (e.target.closest && e.target.closest("a[data-view]")) { viewSaved(); return; }   // the link goes on to Profile as usual
        var b = e.target.closest && e.target.closest("button");
        if (!b) return;
        e.preventDefault();                               // the card sits inside the calculator <form>
        if (b.dataset.act === "save") save(card);
        if (b.dataset.act === "consent") member().then(function (m) { return m.askConsent(true); }).catch(function () {});
        if (b.dataset.act === "recheck" && user && window.BMMembers && window.BMAuth) {   // ask again, then upload if it says member
          b.disabled = true;
          window.BMMembers.memberAllowed(window.BMAuth, true).then(function (m) {
            memberState = m.member ? "member" : m.error ? "unknown" : "not";
            if (m.member) upload().catch(function () {});
            refreshCards();
          });
        }
        if (b.dataset.act === "update") {                  // a new snapshot that replaces the saved one
          if (!card.dataset.replaces) card.dataset.replaces = card.dataset.cid;
          card.dataset.cid = uuid(); card.dataset.at = new Date().toISOString();
          save(card);
        }
        if (b.dataset.act === "recalc") { var f = document.getElementById("form"); if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true })); }
      });
      cards.push(card);
    }
    card.dataset.cid = resume ? resume.cid : uuid();      // a new calculation = a new snapshot
    card.dataset.state = resume ? resume.state : "idle";
    card.dataset.at = resume && resume.at || new Date().toISOString();
    // What gets saved is fixed here, when the result is drawn: the inputs and the result of THIS calculation.
    card._snap = snapshot(); card._form = formKey();
    delete card.dataset.prev; results.classList.remove("bm-stale");
    drawCard(card);
  }

  // ---------- a result that no longer matches the form ----------
  // Changing an input (outside the result) without recalculating makes the shown result out of date. The card then
  // offers Recalculate instead of Save, so a saved record is always one calculation. Changing it back restores it.
  function formKey() {
    var form = document.getElementById("form"), results = document.getElementById("results"), parts = [];
    if (!form) return "";
    form.querySelectorAll(".seg[data-name], select[id], input[id]").forEach(function (e) {
      if ((results && results.contains(e)) || e.closest(".bm-save")) return;
      if (e.classList.contains("seg")) parts.push(e.dataset.name + "=" + (e.dataset.value || ""));
      else if (e.type === "checkbox") parts.push(e.id + "=" + e.checked);
      else if (e.type !== "button" && e.type !== "submit") parts.push(e.id + "=" + e.value);
    });
    return parts.join("&");
  }
  function checkStale() {
    if (window.BMSaveSource && window.BMSaveSource.ownForm) return;   // its form changes with the test on screen; it says bm:result-changed itself
    var results = document.getElementById("results");
    cards.forEach(function (card) {
      if (!card.isConnected || card._form == null || card.dataset.state === "saving") return;
      var changed = formKey() !== card._form, st = card.dataset.state;
      if (changed && st !== "stale") { card.dataset.prev = st; card.dataset.state = "stale"; drawCard(card); }
      else if (!changed && st === "stale") { card.dataset.state = card.dataset.prev || "idle"; delete card.dataset.prev; drawCard(card); }
      if (results) results.classList.toggle("bm-stale", card.dataset.state === "stale");
    });
  }
  if (calculator) ["input", "change", "click"].forEach(function (t) {
    document.addEventListener(t, function (e) {
      var form = document.getElementById("form");
      if (!cards.length || !form || !e.target || !form.contains(e.target)) return;
      setTimeout(checkStale, 0);                       // after the page's own handler (unit switches rewrite numbers)
    }, true);
  });

  // ---------- TDEE: the card saves the daily target as the profile's calorie goal ----------
  var GOAL_CARD = calculator === "tdee";
  function goalNow() {
    var el = document.getElementById("g-cal"), rate = document.getElementById("g-rate"), sub = document.getElementById("g-sub");
    var seg = document.querySelector('.seg[data-name="goal"]'), sl = document.getElementById("g-slider");
    return {
      cal: el ? (el.dataset.final || el.textContent || "").trim() : "",
      sub: [rate && rate.textContent.trim(), sub && sub.textContent.trim()].filter(Boolean).join(" · "),
      key: goalKey(seg && seg.dataset.value, sl && sl.value, el && (el.dataset.final || el.textContent))
    };
  }
  // The same calorie goal is the same key however it was read: goal, pace stop, calories as digits. The source of truth
  // for "saved" is the record the database confirmed (savedRows), not whatever the screen showed at that moment.
  function goalKey(goal, pace, cal) { return [goal || "", pace == null || pace === "" ? "" : String(+pace), String(cal || "").replace(/\D/g, "")].join("|"); }
  function rowKey(r) { return r && r.inputs ? goalKey(r.inputs.goal, r.inputs["g-slider"], r.results && r.results.g_cal) : ""; }
  var savedRows = {}, resuming = false;
  function keyFor(card) { var r = savedRows[card.dataset.cid]; return r ? rowKey(r) : goalNow().key; }
  function goalBlock(g) {
    return '<div class="bm-save-num">' + esc(g.cal) + " <small>cal / day</small></div>" + (g.sub ? '<p class="bm-save-sub">' + esc(g.sub) + "</p>" : "");
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // An updated goal replaces the earlier save of the same calculation (no pile of near-duplicates).
  var DEL_KEY = "bm.pendingDelete";
  function removeSaved(cid) {
    return client().then(function (c) { return c.from("saved_results").delete().eq("client_id", cid); }).then(function (r) {
      if (r.error) throw sbErr(r);
      var left = pendingDeletes().filter(function (x) { return x !== cid; });
      if (left.length) set(DEL_KEY, JSON.stringify(left)); else del(DEL_KEY);
    }).catch(function () {                                  // try again on the next sign-in or page load
      var p = pendingDeletes(); if (p.indexOf(cid) < 0) p.push(cid); set(DEL_KEY, JSON.stringify(p.slice(-20)));
    });
  }
  function pendingDeletes() { try { var p = JSON.parse(get(DEL_KEY) || "[]"); return Array.isArray(p) ? p : []; } catch (e) { return []; } }
  document.addEventListener("bm:result-changed", function () {
    if (window.BMSaveSource) {                             // the score (or the strength level) changed on the results page
      cards.forEach(function (card) {
        if (!card.isConnected) return;
        card._snap = snapshot();                           // what a Save sends from now on (a save already under way keeps its own copy)
        if (card.dataset.state === "local") {              // still only on this device: keep that copy in step
          var now = card._snap;
          enqueue({ client_id: card.dataset.cid, calculator: calculator, inputs: now.inputs, results: now.results, calculated_at: card.dataset.at });
        } else if (card.dataset.state !== "idle") {        // already saved: this is a new result, not saved yet
          card.dataset.cid = uuid(); card.dataset.at = new Date().toISOString(); card.dataset.state = "idle"; drawCard(card);
        }
      });
      return;
    }
    if (!GOAL_CARD) return;
    cards.forEach(function (card) {
      if (!card.isConnected) return;
      var st = card.dataset.state;
      if (st === "stale") return;                          // the form changed: Recalculate first
      if (st !== "saving") card._snap = snapshot();        // the pace is part of this result: one record for all of it
      if (st === "local") {                                // not uploaded yet: keep the device copy in step with the slider
        var snap = card._snap;
        enqueue({ client_id: card.dataset.cid, calculator: calculator, inputs: snap.inputs, results: snap.results, calculated_at: card.dataset.at });
      }
      if (!resuming && (st === "saved" || st === "changed") && card.dataset.key) card.dataset.state = goalNow().key === card.dataset.key ? "saved" : "changed";
      if (st !== "saving") drawCard(card);
    });
  });

  // ---------- members beta (window.BMMembers on the page): "Save my calorie goal", a sign-in sheet when signed out ----------
  var BETA = !!window.BMMembers;
  var SAVE_WORDS = { tdee: ["Save my calorie goal", "Save your calorie goal", "Calories", "Calorie goal saved"], protein: ["Save my protein goal", "Save your protein goal", "Protein", "Protein goal saved"],
    fiber: ["Save my fiber target", "Save your fiber target", "Fiber", "Fiber target saved"], one_rep_max: ["Save my lift", "Save your lift", "1RM", "Lift saved"] };
  var BOOKMARK = '<svg viewBox="0 0 8 8" width="20" height="20" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 0h6v8h-1v-1h-1v-1h-2v1h-1v1h-1zM2 1v5h1v-1h2v1h1v-5z"/></svg>';
  function words() { return SAVE_WORDS[calculator] || ["Save this result", "Save this result", "Result", "Result saved"]; }
  function chipValue(card) {
    var r = (card._snap || snapshot()).results;
    if (calculator === "tdee") return (r.g_cal || r.r_tdee || "") + " cal / day";
    if (calculator === "protein") return (r.r_opt || "") + " g / day";
    if (calculator === "fiber") return (r.r_target || "") + " g / day";
    if (calculator === "one_rep_max") return (r.r_1rm || "");
    var k = Object.keys(r)[0]; return k ? String(r[k]).slice(0, 40) : "";
  }
  var ICONS = { tdee: "tdee", protein: "protein", fiber: "fiber", one_rep_max: "1rm", vo2_max: "vo2", strength_standards: "strength", muscle_gain: "muscle", diet_length: "diet", rank: "where-do-you-rank" };
  // The sign-in sheet after Save while signed out (assets/js/signin.js draws it). The result waits in bm.saveQueue.
  function saveSheet(card, row) {
    var w = words();
    signinMod().then(function (s) {
      s.saveSheet(card, row, { title: w[1], label: w[2], value: chipValue(card), icon: ICONS[calculator], goal: calculator === "tdee" || calculator === "protein",
        signedIn: function () { return !!user; }, redraw: drawCard, mount: mountSignIn,
        drop: function () {                                // cancelled: nothing pending, back to the result
          var left = queue().filter(function (x) { return x.client_id !== row.client_id; });
          if (left.length) set(QUEUE_KEY, JSON.stringify(left)); else del(QUEUE_KEY);
        } });
    }, function () {});
  }
  function justSaved(cid) {                              // the profile briefly highlights the saved value once, for this account
    if (!BETA || !user || noted[cid]) return; noted[cid] = true;
    try { sessionStorage.setItem("bm.justSaved", JSON.stringify({ calculator: calculator, uid: user.id })); } catch (e) {}
  }
  var noted = {};
  // "View in your profile", tapped: Profile brings the saved value into view before ringing it (only for this tap)
  function viewSaved() {
    if (!BETA || !user || !calculator) return;
    try { sessionStorage.setItem("bm.justSaved", JSON.stringify({ calculator: calculator, uid: user.id, view: true })); } catch (e) {}
  }

  function drawCard(card) {
    var st = card.dataset.state, cid = card.dataset.cid;
    if (BETA) return drawBeta(card);
    if (st === "stale") {
      card.innerHTML = '<div class="bm-save-k bm-save-stale">Your inputs changed</div><p>This result is from your last calculation. Recalculate to save one that matches.</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="recalc">Recalculate</button></div>';
      return;
    }
    if (done[cid] && st !== "changed") st = card.dataset.state = "saved";
    if (GOAL_CARD && st === "saved" && !card.dataset.key && !resuming) card.dataset.key = keyFor(card);
    if (GOAL_CARD) {
      var g = goalNow(), gh = null;
      if (st === "saved") gh = '<div class="bm-save-k">Saved &#10003;</div><p>Your calorie goal:</p>' + goalBlock(g) +
        '<div class="bm-save-row"><a class="btn bm-btn" href="/profile/">View your profile &gt;</a></div>';
      else if (st === "changed") gh = '<div class="bm-save-k">Your goal changed</div>' + goalBlock(g) +
        '<p>Your profile still has the calorie goal you saved before.</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="update">Update my calorie goal</button></div>';
      else if (st === "idle") gh = '<div class="bm-save-k">Save as your calorie goal?</div>' + goalBlock(g) +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &gt;</button></div>';
      if (gh) { card.innerHTML = gh; return; }
    }
    else if (st === "saving" && failed[cid]) st = card.dataset.state = "error";
    else if (st === "saving" && !user && !signingIn) st = card.dataset.state = "local";   // sign-in didn't happen: offer it again
    var html, bq = done[cid] ? null : blockedOf(cid);
    if (bq === "consent") {                              // held back for consent: Save asks again
      card.dataset.state = bq;
      card.innerHTML = '<div class="bm-save-k">Kept on this device</div><p>' + CONSENT_NOTE + '</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &gt;</button></div>';
      return;
    }
    if (bq) { card.dataset.state = bq; card.innerHTML = '<div class="bm-save-k">Kept on this device</div><p>' + esc(SAVE_COPY[bq]) + "</p>"; return; }
    if (st === "limit" || st === "consent") st = card.dataset.state = done[cid] ? "saved" : "saving";
    if (st === "saved") {
      html = '<div class="bm-save-k">Saved &#10003;</div><p>This result is in your profile.</p>' +
        '<div class="bm-save-row"><a class="btn bm-btn" href="/profile/">View your profile &gt;</a></div>';
    } else if (st === "saving") {
      html = '<div class="bm-save-k">Saving&hellip;</div><p>One second.</p>';
    } else if (st === "local") {
      html = '<div class="bm-save-k">Saved on this device</div><p>Sign in to keep it in your profile. It&rsquo;s free.</p><div class="bm-si-host"></div>';
    } else if (st === "nolocal") {
      html = '<div class="bm-save-k">Sign in to save this</div><p>This browser isn&rsquo;t letting the page keep a copy on this device, so sign in to save it to your profile.</p><div class="bm-si-host"></div>';
    } else if (st === "error") {
      var kept = queue().some(function (x) { return x.client_id === cid; });
      html = '<div class="bm-save-k">Couldn&rsquo;t save just now</div><p>' + (kept ? "It&rsquo;s kept on this device and will upload next time. You can also try again." : "Nothing was saved. Check your connection and try again.") + '</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Try again</button></div>';
    } else {
      html = '<div class="bm-save-k">Save this to your profile</div><p>Keep this result so you can come back to it later.</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &gt;</button></div>';
    }
    card.innerHTML = html;
    var host = card.querySelector(".bm-si-host");
    if (host) mountSignIn(host, { context: "save" });
  }

  function drawBeta(card) {
    var st = card.dataset.state, cid = card.dataset.cid, w = words();
    card.classList.add("bm-beta");
    if (done[cid] && st !== "changed" && st !== "stale") st = card.dataset.state = "saved";
    var bq = done[cid] ? null : blockedOf(cid);
    if (bq && st !== "stale") st = card.dataset.state = bq;
    else if (st === "limit" || st === "consent") st = card.dataset.state = done[cid] ? "saved" : failed[cid] ? "error" : "saving";
    if (st === "saving" && failed[cid]) st = card.dataset.state = "error";
    if (st === "saving" && !user && !signingIn) st = card.dataset.state = "idle";
    if (st === "saved") { justSaved(cid); if (GOAL_CARD && !card.dataset.key && !resuming) card.dataset.key = keyFor(card); }
    var btn = function (label, act) { return '<button type="button" class="mb-btn bm-savebtn" data-act="' + act + '">' + BOOKMARK + "<span>" + label + "</span></button>"; };
    var html;
    if (user && memberState === "not") {               // signed in, not in the invite-only beta: the result stays, nothing is saved
      card.innerHTML = '<p class="bm-save-free">Saving isn&rsquo;t open to this account yet. This calculator stays free.</p>';
      return;
    }
    if (user && memberState === "unknown") {           // the membership check failed: nothing is saved until it answers
      card.innerHTML = '<p class="bm-save-free">We couldn&rsquo;t check your account just now, so nothing was saved. Your result is still here.</p>' +
        '<button type="button" class="mb-btn bm-savebtn mb-ghost" data-act="recheck">Try again</button>';
      return;
    }
    if (st === "stale") html = '<p class="bm-save-k bm-save-stale">Your inputs changed</p><p class="bm-save-free">This result is from your last calculation. Recalculate to save one that matches.</p>' + btn("Recalculate", "recalc").replace(BOOKMARK, "");
    else if (st === "saving") html = '<button type="button" class="mb-btn bm-savebtn" disabled>Saving&hellip;</button>';
    else if (st === "saved") html = '<p class="bm-saved">&#10003; ' + esc(w[3]) + '</p><a class="mb-btn bm-savebtn mb-ghost" href="/profile/" data-view="1">View in your profile</a>';
    else if (st === "changed") html = '<p class="bm-save-free">Your profile still has the goal you saved before.</p>' + btn("Update my calorie goal", "update");
    else if (st === "limit") html = '<p class="bm-save-free">' + esc(SAVE_COPY.limit) + '</p><a class="mb-btn bm-savebtn mb-ghost" href="/profile/?view=results">Open History</a>';
    // consent: tapping it saves again, which asks again (consentRetry); I agree then uploads it
    else if (st === "consent") html = '<p class="bm-save-free">' + esc(SAVE_COPY.consent) + "</p>" + btn("Give your OK", "save").replace(BOOKMARK, "");
    else if (st === "error") html = '<p class="bm-save-k">Couldn&rsquo;t save just now</p><p class="bm-save-free">' + (queue().some(function (x) { return x.client_id === cid; }) ? "It&rsquo;s kept on this device and will upload next time." : "Nothing was saved. Check your connection and try again.") + "</p>" + btn("Try again", "save");
    else if (st === "nolocal" || st === "local") html = btn(w[0], "save") + '<p class="bm-save-free">' + (card._finish ? "Finish signing in to save this result." : "Sign in to finish saving. It&rsquo;s free.") + "</p>";
    else html = btn(w[0], "save") + (user ? "" : '<p class="bm-save-free">Free with a Bodymath account</p>');
    card.innerHTML = html;
  }

  var CONSENT_NOTE = "Saving it to your account needs your OK to store health info.";
  function refreshCards() { cards.forEach(function (c) { if (c.isConnected) drawCard(c); }); }

  function save(card) {
    if (card.dataset.state === "saving" || card.dataset.state === "stale") return;   // one write per tap; never an out-of-date result
    if (BETA && user && (memberState === "not" || memberState === "unknown")) return;
    var snap = card._snap || snapshot();
    var row = { client_id: card.dataset.cid, calculator: calculator, inputs: snap.inputs, results: snap.results,
                calculated_at: card.dataset.at || new Date().toISOString() };
    emit("bm:save-clicked", { calculator: calculator, signed_in: !!user });
    if (user) {
      card.dataset.state = "saving"; drawCard(card);
      delete failed[row.client_id];
      upload(row).then(function () {
        done[row.client_id] = true;
        if (card.dataset.cid !== row.client_id) return;    // a newer result has taken this card's place
        card.dataset.state = "saved";
        if (GOAL_CARD) card.dataset.key = rowKey(row);
        if (card.dataset.replaces) { var old = card.dataset.replaces; delete card.dataset.replaces; removeSaved(old); toast("Calorie goal updated."); }
        drawCard(card);
      },
        function (e) {
          if (card.dataset.cid !== row.client_id) return;  // a newer result has taken this card's place
          card.dataset.state = blockedOf(row.client_id) || (isConsentError(e) ? "consent" : "error"); drawCard(card);
          if (isConsentError(e)) setTimeout(function () {          // focus the redrawn button
            var a = document.activeElement, again = card.querySelector("[data-act=save]");
            if (again && (!a || a === document.body)) again.focus({ preventScroll: true });
          }, 0);
        });
      return;
    }
    // Not signed in: keep it here until they sign in. Signed in elsewhere in this browser? Check first.
    var kept = enqueue(row) && queue().some(function (x) { return x.client_id === row.client_id; });
    if (BETA) {                                            // members beta: ask to sign in (mockups 11, 17); cancel returns to the result
      if (get(TOKEN_KEY)) { client().then(function (c) { return c.auth.getSession(); }).catch(function () {}); }
      card.dataset.state = kept ? "local" : "nolocal"; drawCard(card);
      if (!IN_APP) client().catch(function () {});
      saveSheet(card, row);
      return;
    }
    card.dataset.state = kept ? "local" : "nolocal"; drawCard(card);
    if (get(TOKEN_KEY)) { client().then(function (c) { return c.auth.getSession(); }).catch(function () {}); return; }
    if (!IN_APP) client().catch(function () {});          // warm up so "Continue with Google" is instant
  }

  // Google sign-in is Supabase's redirect flow only. The privacy page says this site keeps nothing in the browser for
  // third parties: that statement must change before any third-party sign-in widget is added here.
  // failed(message): where it was tapped says that it didn't start. Without it, a toast does.
  function googleSignIn(failed) {
    if (IN_APP) return;
    rememberPlace();
    client().then(function (c) {
      return c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    }).then(function (r) { if (r && r.error) throw sbErr(r); }).catch(function (e) {
      if (e && e.load) report({ method: "google", step: "load", status: 0 });
      (typeof failed === "function" ? failed : toast)("Sign-in didn't start. Check your connection and try again.");
    });
  }

  function copyLink(btn) {
    var url = location.origin + location.pathname;
    function ok() { btn.textContent = "Link copied"; setTimeout(function () { btn.textContent = "Copy link"; }, 2000); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, function () { window.prompt("Copy this link:", url); });
    else window.prompt("Copy this link:", url);
  }

  // ---------- the sign-in component: Google plus a 6-digit email code, the same on every surface ----------
  // BMAuth.mountSignIn(container, { context: "menu"|"save"|"panel"|"weight"|"habits", note, onStart(method), onDone() })
  // draws it into container and returns { el, destroy }. The email flow's state lives here, not in the surface, so a
  // re-render (an auth event, a page redraw, a cold Supabase client firing INITIAL_SESSION) never loses step 2.
  // Codes only: never a link (a link opens in Safari, without this tab's pending save or sign-in verifier).
  // The component itself is assets/js/signin.js (with assets/css/signin.css), loaded the first time a surface mounts it.
  // These stay here: the copy for a Google return (read as this file starts), the report, the legal line, and the two
  // code calls BMAuth also hands out.
  var SI = {
    inApp: function () { return "Google sign-in doesn\u2019t work inside " + APP_NAME + "\u2019s browser. Sign in with your email instead: we\u2019ll send you a 6-digit code."; },
    paused: "New sign-ups are paused right now. The calculators are still free, and your result is kept on this device.",
    network: "Couldn\u2019t reach Bodymath. Check your connection and try again.",
    other: "Sign-in didn\u2019t finish. Try again.",
    cancelled: "Sign-in was cancelled.",
    oauthOther: "Sign-in didn\u2019t finish. Try again, or sign in with your email."
  };
  // never the email or the code; the monitor keeps only stage, status and code, so the step also goes as the stage
  function report(d) { try { if (window.BMReport) window.BMReport("signin", Object.assign({ stage: d.step }, d)); } catch (e) {} }
  function legalHTML() {
    var L = window.BMLegal;
    if (!L) return "";
    // the age is confirmed on the health-data sheet (consent.js), where storing anything about the body starts (Tony, 2026-12-23)
    return '<p class="bm-legal">By continuing you agree to the <a href="' + esc(L.TERMS_URL) +
      '">Terms</a> and <a href="' + esc(L.PRIVACY_URL) + '">Privacy Policy</a>.</p>';
  }
  function emailCode(email) {
    return client().then(function (c) { return c.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true } }); })
      .then(function (r) { if (r && r.error) throw sbErr({ error: r.error, status: r.error.status }); return r && r.data; });   // auth errors carry their own status
  }
  function verifyCode(email, code) {
    return client().then(function (c) { return c.auth.verifyOtp({ email: email, token: code, type: "email" }); })
      .then(function (r) { if (r && r.error) throw sbErr({ error: r.error, status: r.error.status }); return r && r.data; });   // auth errors carry their own status
  }
  var siP = null, siCss = null;
  function signinMod() {
    if (!siCss) siCss = new Promise(function (res) {      // its stylesheet first, so the component never draws unstyled
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/assets/css/signin.css"; l.onload = l.onerror = res;
      document.head.appendChild(l);
    });
    if (!siP) siP = Promise.all([siCss,
      lazy("/assets/js/signin.js", "BMSignIn", { IN_APP: IN_APP, APP_NAME: APP_NAME, SI: SI, esc: esc, el: el, report: report, legalHTML: legalHTML,
        emailCode: emailCode, verifyCode: verifyCode, googleSignIn: googleSignIn, copyLink: copyLink, toast: toast,
        verified: function () { if (!user) signingIn = true; } })
    ]).then(function (v) { return v[1]; }, function (e) { siP = null; throw e; });
    return siP;
  }
  // If signin.js can't load, the component's place says so with the network line under 'Continue with email' (open at
  // once in an in-app browser), reported once per page. Only opening it again tries the load again.
  var siDown = false, siReported = false, siOpen = IN_APP;
  function mountSignIn(container, o) {
    o = o || {};
    var root = el("div", "bm-signin ph-no-capture"), gone = false, h = null;
    root.setAttribute("data-context", o.context || "panel");
    container.appendChild(root);
    function failed() {
      siDown = true;
      if (!siReported) { siReported = true; report({ method: "email", step: "load", status: 0 }); }
      var draw = function () {
        root.innerHTML = '<button type="button" class="bm-si-alt" data-si="open" aria-expanded="' + siOpen + '">Continue with email</button>' +
          (siOpen ? '<div class="bm-si-form" role="group" aria-label="Sign in with email"><p class="bm-si-err" role="alert">' + esc(SI.network) + "</p></div>" : "");
      };
      draw();
      root.onclick = function (e) {
        var b = e.target.closest && e.target.closest('[data-si="open"]'); if (!b) return;
        e.preventDefault();
        siOpen = !siOpen || IN_APP;
        if (siOpen) { root.onclick = null; load(true); } else draw();
      };
    }
    function load(opened) {
      signinMod().then(function (s) {
        siDown = false;
        if (gone) return;
        root.textContent = "";
        h = s.mount(root, o);
        var b = opened && !IN_APP && root.querySelector('[data-si="open"]');
        if (b && b.getAttribute("aria-expanded") !== "true") b.click();   // it was opened while the file was missing
      }, function () { if (!gone) failed(); });
    }
    if (siDown) failed(); else load(false);
    return { el: root, destroy: function () { gone = true; if (h) h.destroy(); else if (root.parentNode) root.parentNode.removeChild(root); } };
  }
  // ---------- "sign in" in the footer when signed out; top right, their initial when signed in ----------
  // Redrawn only when the signed-in account actually changes, so an auth event never resets the open menu.
  var acct = null, authKnown = !get(TOKEN_KEY), acctShown = null;   // with a stored session, wait to hear if it's still valid
  // The sign-in sheet: the members' bottom sheet (members.js) with the sign-in component in it. Home and the calculators
  // have members.js already; the few pages that don't (Privacy, Terms, ...) get it on the first tap.
  function sheetMod() {
    var has = function () { return window.BMMembers && window.BMMembers.sheet ? window.BMMembers : null; };
    if (has()) return Promise.resolve(has());
    var add = function (tag, at, src) {
      return new Promise(function (res, rej) { var x = document.createElement(tag); if (tag === "link") x.rel = "stylesheet"; x[at] = src; x.onload = res; x.onerror = rej; document.head.appendChild(x); });
    };
    return Promise.all([add("link", "href", "/assets/css/members.css"), window.BMErrors ? null : add("script", "src", "/assets/js/sb-errors.js")])
      .then(function () { return add("script", "src", "/assets/js/members.js"); }).then(function () { if (!has()) throw new Error("members.js"); return has(); });
  }
  var signSheet = null;                                  // the open sheet, or one on its way (a second tap does nothing)
  function openSignIn() {
    if (signSheet || user) return;
    if (!IN_APP) client().catch(function () {});         // warm up so the Google button is instant
    var s = signSheet = { sh: null };
    // the component's own files first, so the sheet rises with everything in it (without them it says so itself)
    Promise.all([sheetMod(), signinMod().catch(function () {})]).then(function (v) {
      if (user) { signSheet = null; return; }
      var si = null;
      s.sh = v[0].sheet('<p class="mb-body">' + (HABITS ? "Sign in to use Habits." : "Sign in to see and save results to your profile.") + '</p><div class="bm-si-host"></div>', { title: "Sign in", cls: "bm-signsheet",
        onClose: function () { if (si) si.destroy(); signSheet = null; },
        returnFocus: function () { var b = acct && acct.querySelector(".bm-acct-btn"); if (b && b.getClientRects().length) b.focus({ preventScroll: true }); } });
      si = mountSignIn(s.sh.el.querySelector(".bm-si-host"), { context: "menu", onDone: function () { s.sh.close(); } });
    }, function () { signSheet = null; location.href = "/profile/"; });   // no sheet to open: the profile page has its own sign-in
  }
  function renderAccount() {
    if (!authKnown) return;
    var tapped = false;
    if (!acct) {
      acct = document.querySelector(".bm-acct[data-early]");   // layout.js drew it with the page
      if (acct) { tapped = acct.hasAttribute("data-tapped"); acct.removeAttribute("data-early"); acct.removeAttribute("data-tapped"); acct.firstChild.onclick = null; }
      else acct = el("div", "bm-acct ph-no-capture", '<button type="button" class="bm-acct-btn"></button>');
      var drop = el("div", "bm-acct-menu"); drop.id = "bm-acct-menu"; drop.hidden = true; acct.appendChild(drop);
      var btn = acct.querySelector(".bm-acct-btn"), menu = drop;
      acct.open = function (on) { menu.hidden = !on; if (user) btn.setAttribute("aria-expanded", on ? "true" : "false"); };
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (user) acct.open(menu.hidden); else openSignIn();
      });
      // a click outside closes the menu (by the event's path: a control inside may have been redrawn by then)
      document.addEventListener("click", function (e) { if (acct && (e.composedPath ? e.composedPath() : [e.target]).indexOf(acct) < 0 && !acct.contains(e.target)) acct.open(false); });
      // Escape closes it and gives focus back to the button, only when it was open
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && acct && !menu.hidden) { acct.open(false); btn.focus(); } });
      // focus moving to something else on the page closes it; switching apps (blur, a hidden tab) never does
      acct.addEventListener("focusout", function (e) { var t = e.relatedTarget; if (t && t.nodeType === 1 && !acct.contains(t)) acct.open(false); });
      menu.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button");
        if (!b) return;
        if (b.dataset.act === "out") {
          acct.open(false);
          signOutSafely().then(function (r) { if (r && r.ok) toast(SIGNED_OUT); else if (r && !r.cancelled) toast(SIGN_OUT_FAILED); });
        }
      });
    }
    var shown = user ? "in:" + user.id + ":" + (user.email || "") : "out";
    if (shown === acctShown) return;
    acctShown = shown;
    var btn = acct.querySelector(".bm-acct-btn"), menu = acct.querySelector(".bm-acct-menu");
    acct.classList.toggle("in", !!user);
    acct.open(false);
    if (user) {
      var email = user.email || "";
      acct.classList.remove("bm-acct-foot");
      if (acct.parentNode !== document.body) document.body.appendChild(acct);
      btn.textContent = (email.charAt(0) || "?").toUpperCase();
      btn.setAttribute("aria-label", "Account menu");
      btn.removeAttribute("aria-haspopup"); btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", "bm-acct-menu");
      menu.innerHTML = '<div class="bm-acct-who"></div>' + (HABITS && !STAGING ? "" : '<a class="bm-acct-link" href="/profile/">Your profile</a>') +
        '<button type="button" class="bm-acct-out" data-act="out">Sign out</button>';
      menu.querySelector(".bm-acct-who").textContent = email ? "Signed in as " + email : "Signed in";
      if (signSheet && signSheet.sh) signSheet.sh.close();   // signed in some other way (another tab) while it was open
    } else {
      btn.textContent = "sign in";
      btn.removeAttribute("aria-label"); btn.removeAttribute("aria-expanded"); btn.removeAttribute("aria-controls"); btn.setAttribute("aria-haspopup", "dialog");
      menu.innerHTML = "";
      // Habits has no footer: there it stays in its app header's corner
      if (!acct.classList.contains("bm-acct-foot") && (HABITS || !window.BMAcctPlace || !window.BMAcctPlace(acct))) document.body.appendChild(acct);
      signinMod().catch(function () {});                 // here before the tap, so the sheet opens at once
    }
    if (tapped && !user) openSignIn();                   // tapped before this file was here
  }

  // ---------- toast ----------
  var toastEl = null, toastT = 0;
  // An open sheet is modal: what is outside it is behind it, and isn't read out. So the toast goes in the sheet, over it
  // (a popover, where the browser has them), above its top edge as far as the screen allows; when the sheet closes, back out.
  function toastIn(home) {
    var sheet = home !== document.body, pop = sheet && !!toastEl.showPopover;
    if (toastEl.parentNode !== home) {
      toastEl.classList.remove("on"); toastEl.removeAttribute("popover"); home.appendChild(toastEl);
      if (pop) { toastEl.setAttribute("popover", "manual"); toastEl.showPopover(); }
      if (sheet) home.addEventListener("close", function () { if (toastEl.parentNode === home) { var on = toastEl.classList.contains("on"); toastIn(document.body); toastEl.classList.toggle("on", on); } }, { once: true });
      toastEl.offsetWidth;                               // in its place before it comes up, so it rises there too
    }
    toastEl.style.bottom = pop ? innerHeight - Math.max(home.offsetTop - 12, toastEl.offsetHeight + 8) + "px" : "";
  }
  function toast(msg) {
    if (!toastEl) { toastEl = el("div", "bm-toast ph-no-capture"); toastEl.setAttribute("role", "status"); }
    toastEl.textContent = msg;
    toastIn(Array.prototype.slice.call(document.querySelectorAll("dialog[open]:not(.mb-out)")).pop() || document.body);
    toastEl.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove("on"); }, 4200);
  }

  // ---------- coming back from Google to where they left off ----------
  // Going to Google reloads the page, which wipes the form and the result. So just before leaving we keep the
  // calculation (inputs, the save card's id and whether it was already saved on this device) in local storage,
  // and on the way back we refill the form, recalculate, and put the same save card back: "Saving…" while the
  // upload runs, then "Saved ✓". Kept for 30 minutes, for this page only, and used once.
  var RESUME_KEY = "bm.resume", RESUME_MAX_AGE = 30 * 60 * 1000;
  var signingIn = !!(oauth && oauth.code);
  function rememberPlace() {
    var results = document.getElementById("results"), card = results && results.querySelector(".bm-save");
    if (!calculator || !results || results.hidden || !card) { del(RESUME_KEY); return; }
    var snap = card._snap || snapshot();
    var queued = queue().some(function (x) { return x.client_id === card.dataset.cid; });
    set(RESUME_KEY, JSON.stringify({ page: page, t: Date.now(), cid: card.dataset.cid, at: card.dataset.at,
      queued: queued || card.dataset.state === "saved", inputs: snap.inputs }));
  }
  function resumePlace() {
    var r = null;
    try { r = JSON.parse(get(RESUME_KEY) || "null"); } catch (e) {}
    del(RESUME_KEY);
    if (!r || r.page !== page || !calculator || Date.now() - r.t > RESUME_MAX_AGE || !r.inputs) {
      var up = document.getElementById("results");         // calc.js put a result back (browser Back) before this file was here to add its card
      if (calculator && !window.BMSaveSource && up && !up.hidden && !up.querySelector(".bm-save")) makeCard(null);
      return;
    }
    var form = document.getElementById("form");
    if (!form) return;
    if (window.BMSaveSource) {                           // the page refills itself, then the same submit as below
      window.BMSaveSource.resume(r.inputs).then(function () { finish(function () {}); }, function () { refreshCards(); });
      return;
    }
    var results = document.getElementById("results");
    var inResults = function (e) { return results && results.contains(e); };
    function apply(inside) {
      Object.keys(r.inputs).forEach(function (k) {
        var v = r.inputs[k];
        var group = form.querySelector('.seg[data-name="' + k + '"]');
        if (group) {
          if (inResults(group) !== inside || group.dataset.value === String(v)) return;
          var b = group.querySelector('button[data-value="' + String(v).replace(/"/g, "") + '"]');
          if (b) b.click();                            // through the page's own handler (units, sex, ...)
          return;
        }
        var el = document.getElementById(k);
        if (!el || !form.contains(el) || inResults(el) !== inside) return;
        if (el.type === "checkbox") el.checked = !!v; else el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }
    try {
      apply(false);                                    // the form: choices first, then numbers (unit switches can rewrite numbers)
      apply(false);
      finish(function () { apply(true); });            // controls inside the result (TDEE goal and pace)
    } catch (e) { pendingResume = null; }
    function finish(after) {
      var results = document.getElementById("results");
      var state = r.queued ? (signingIn || user ? "saving" : "local") : "idle";
      if (state === "saving" && !queue().some(function (x) { return x.client_id === r.cid; }) && !done[r.cid]) {
        done[r.cid] = true;                            // already uploaded (this page beat us to it)
      }
      pendingResume = { cid: r.cid, at: r.at, state: state }; resumedCid = r.cid;
      resuming = GOAL_CARD;                            // the goal and pace inside the result are restored below
      if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      setTimeout(function () {
        after();
        var card = results && results.querySelector(".bm-save");
        // what a later Save or Try again sends is the restored result, goal and pace included: bm:result-changed leaves
        // the snapshot alone while the card is saving, and on a slow device the restore can land while it still is
        if (card && card.dataset.cid === r.cid && card.dataset.state !== "stale") card._snap = snapshot();
        if (resuming) { resuming = false; settleGoal(); }
        if (card && !results.hidden) {
          if (window.Bloom && window.Bloom.finishCount) window.Bloom.finishCount();
          card.scrollIntoView({ block: "center" });
        }
      }, 120);
    }
  }
  var pendingResume = null, resumedCid = null;
  // after the return has restored the result: a saved goal that matches the screen says "saved"; only a real change
  // offers Update. If the upload is still running, the card settles when it lands (refreshCards).
  function settleGoal() {
    cards.forEach(function (card) {
      if (!card.isConnected) return;
      var st = card.dataset.state;
      if (st === "saved" || st === "changed" || done[card.dataset.cid]) {
        if (!card.dataset.key) card.dataset.key = keyFor(card);
        card.dataset.state = goalNow().key === card.dataset.key ? "saved" : "changed";
        drawCard(card);
      }
    });
  }

  // ---------- body weight from the weight tracker (members beta; the rules: assets/js/auth-weight.js) ----------
  // one_rep_max: the bodyweight its "How strong is that?" step asks (it took over the Strength Standards calculator's
  // bodyweight field, 2026-12-23); its "Weight lifted" (#weight) is never filled.
  var BODY_WEIGHT = { tdee: "weight", protein: "weight", creatine: "weight", diet_length: "weight", muscle_gain: "weight",
    one_rep_max: "bw", vo2_max: "weight" };
  var bw = { touched: false, filled: null, seq: 0, setting: false }, weightOn = null;
  function bwField() { var id = calculator && BODY_WEIGHT[calculator]; return id ? document.getElementById(id) : null; }
  // calc.js asks this before it keeps answers in the tab (Back) or carries them to the next page: the untouched weigh-in
  // is never one of them, so the browser keeps no copy of it (the page fills it again for the same member).
  window.BMWeighinHeld = function (el) { var f = bwField(); return !!f && el === f && !!bw.filled && !bw.touched && el.value === bw.filled.value; };
  function fillWeight(uid) {
    var seq = ++bw.seq;
    if (!BETA || !bwField() || bw.touched) return;
    weightMod().then(function (w) { w.fill(uid, seq); }, function () {});
  }
  function leaveWeight() { if (weightOn) weightOn.leave(); else bw.seq++; }
  if (calculator && BODY_WEIGHT[calculator]) {
    ["input", "change"].forEach(function (t) {
      document.addEventListener(t, function (e) { if (!bw.setting && e.target === bwField()) { bw.touched = true; if (weightOn) weightOn.unhint(); } }, true);
    });
  }

  // ---------- wiring ----------
  if (calculator) {
    document.addEventListener("submit", function (e) {
      if (!e.target || e.target.id !== "form") return;
      setTimeout(function () {                            // after the page's own handler has drawn the result
        var err = e.target.querySelector(".form-error");
        var results = document.getElementById("results");
        if (err && !err.hidden && err.textContent.trim()) return;
        var resume = pendingResume; pendingResume = null;
        if (results && !results.hidden) makeCard(resume);
      }, 40);
    });
  }

  // Load Supabase now only if it has something to do.
  function keptNote() { return queue().length ? " Your result is still saved on this device." : ""; }
  function signInFailed(msg) { signingIn = false; toast(msg); refreshCards(); emit("bm:auth-change", {}); }
  // Coming back from Google with an error, in this order: disabled sign-ups get the paused copy; access_denied with no
  // other error_code (they pressed Cancel) is "cancelled"; anything else didn't finish, and is reported.
  function oauthMessage(o) {
    if (o.error_code === "signup_disabled" || /signups? not allowed/i.test(o.error_description || "")) return SI.paused;
    if (o.error === "access_denied" && (!o.error_code || o.error_code === "access_denied")) return SI.cancelled + keptNote();
    report({ method: "google", step: "oauth_return", status: 0 });
    return SI.oauthOther + keptNote();
  }
  if (oauth && oauth.code) {
    client().then(function (c) { return c.auth.exchangeCodeForSession(oauth.code); }).then(function (r) {
      if (r.error) { report({ method: "google", step: "oauth_exchange", status: +r.error.status || 0 }); signInFailed(SI.oauthOther + keptNote()); }
    }).catch(function (e) { report({ method: "google", step: e && e.load ? "load" : "oauth_exchange", status: 0 }); signInFailed(SI.oauthOther + keptNote()); });
  } else if (oauth && (oauth.error || oauth.error_code || oauth.error_description)) {
    toast(oauthMessage(oauth));
  }
  // The calculator page's own script runs after this file may have loaded, so wait for it before refilling the form.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(resumePlace, 0); });
  else setTimeout(resumePlace, 0);
  if (get(TOKEN_KEY)) client().catch(function () { authKnown = true; renderAccount(); emit("bm:auth-change", {}); });
  if (document.body) renderAccount(); else document.addEventListener("DOMContentLoaded", renderAccount);

  // ---------- signing out, and what this browser keeps afterwards ----------
  // All of it lives here, so signing out never waits for a lazily loaded file (only the confirm sheet draws through
  // signin.js, with window.confirm if that can't load).
  // signOutSafely(opts): Habits' own before-sign-out step (its push device), then every A.beforeSignOut(fn) hook in
  // order (a hook resolving {cancel: true} stops here: nothing changes). Then this device's session only (scope
  // 'local'); if Supabase can't be reached, the session is removed from this browser anyway. Then everything of this
  // account in this browser (clearUserLocal, clearHabitsLocal). Signed-out weigh-ins kept on this device
  // (bm.weighins, bm.weightSettings) stay. {skipHooks: true}: after deleting the account, when there is nothing to ask.
  // Resolves {ok: true} once no session is left in this browser; {ok: false} when it is still there (nothing claims
  // the person signed out, and the page stays signed in); {ok: false, cancelled: true} when a hook stopped it.
  var signOutHooks = [];
  var SIGNED_OUT = "Signed out on this device.", SIGN_OUT_FAILED = "Couldn't sign out. Try again.";   // the menu and Settings
  function beforeSignOut(fn) { if (typeof fn === "function") signOutHooks.push(fn); }
  // Saves of this account still on this device (blocked ones too): try to upload them, then ask before signing out,
  // since signing out removes them. 'Stay signed in' (or closing the sheet) cancels the sign-out.
  beforeSignOut(function pendingSaves() {
    if (!user || HABITS) return null;
    var uid = user.id, mine = function () { return queue().filter(function (x) { return x.owner === uid; }).length; };
    if (!mine()) return null;
    return Promise.race([uploadOnce().catch(function () {}), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {
      var n = mine();
      return n ? confirmSignOut(n) : null;
    });
  });
  function confirmSignOut(n) {                         // 'Stay signed in' / 'Sign out anyway' (assets/js/signin.js draws it)
    var msg = (n === 1 ? "1 result hasn\u2019t" : n + " results haven\u2019t") + " reached your profile yet. Signing out removes " + (n === 1 ? "it" : "them") + " from this device.";
    var ask = function () { return window.confirm(msg) ? null : { cancel: true }; };
    if (!window.BMMembers || !window.BMMembers.sheet) return ask();
    return signinMod().then(function (s) { return s.confirmSignOut(msg); }, ask);
  }
  function clearUserLocal(uid) {
    if (uid) {
      var q = queue(), keep = q.filter(function (x) { return x.owner !== uid; });
      if (keep.length !== q.length) { if (keep.length) set(QUEUE_KEY, JSON.stringify(keep)); else del(QUEUE_KEY); }
      del("bm.unblockAt." + uid);
      try { sessionStorage.removeItem("bm.charDraft." + uid); } catch (e) {}   // the character editor's unsaved draft
    }
    del(RESUME_KEY); del(DEL_KEY);
    del(TOKEN_KEY); del(TOKEN_KEY + "-code-verifier");
  }
  // Habits keeps a draft, the last view, its push installation and a "may use Habits" note per account: none of it
  // stays after sign-out or deletion, on any page, and this browser's push subscription for Habits ends.
  function clearHabitsLocal() {
    var hadPush = !!get("bm.habits.installation");   // set only once Habits push was used on this browser
    [localStorage, sessionStorage].forEach(function (st) {
      try {
        for (var i = st.length - 1; i >= 0; i--) {
          var k = st.key(i);
          if (k && (st === localStorage ? k.indexOf("bm.habits") === 0 : k.indexOf("bm.habitsOk.") === 0)) st.removeItem(k);
        }
      } catch (e) {}
    });
    try {
      if (hadPush && navigator.serviceWorker && navigator.serviceWorker.getRegistration) {   // (no push used here: pushManager is never read)
        navigator.serviceWorker.getRegistration("/habits/").then(function (r) { return r && r.pushManager ? r.pushManager.getSubscription() : null; })
          .then(function (sub) { return sub ? sub.unsubscribe() : null; }).catch(function () {});
      }
    } catch (e) {}
  }
  function signOutSafely(opts) {
    opts = opts || {};
    var uid = user ? user.id : null;
    var steps = opts.skipHooks ? [] : [function () { return window.BMHabitsBeforeSignOut ? window.BMHabitsBeforeSignOut() : null; }].concat(signOutHooks);
    var chain = Promise.resolve(null);
    steps.forEach(function (fn) {
      chain = chain.then(function (r) { return r && r.cancel ? r : Promise.resolve().then(fn).then(function (x) { return x && x.cancel ? x : null; }, function () { return null; }); });
    });
    return chain.then(function (r) {
      if (r && r.cancel) return { ok: false, cancelled: true };
      return client().then(function (c) { return c.auth.signOut({ scope: "local" }); })
        .then(function (res) { return res && res.error ? res.error : null; }, function (e) { return e || new Error("sign-out"); })
        .then(function (err) {
          // the session first: only once it is gone from this browser is anything else of the account cleared
          del(TOKEN_KEY); del(TOKEN_KEY + "-code-verifier");
          var stuck = !!get(TOKEN_KEY);
          // one report: 'failed' when the session is still here, 'fallback' when the server call failed but it is gone
          if ((err || stuck) && window.BMReport) { try { window.BMReport("signout", { stage: stuck ? "failed" : "fallback", status: (err && err.status) || 0 }); } catch (e) {} }
          if (stuck) return { ok: false };                // the session is still in this browser: still signed in, and said so; nothing cleared
          leaveWeight();
          clearUserLocal(uid);
          clearHabitsLocal();
          var was = user; user = null;
          if (was) { emit("bm:signed-out", {}); emit("bm:auth-change", {}); renderAccount(); refreshCards(); }
          return { ok: true };
        });
    });
  }

  // For analytics.js and for tests.
  // A message carried over a page change (e.g. after deleting an account), shown once.
  try { var carried = sessionStorage.getItem("bm.toast"); if (carried) { sessionStorage.removeItem("bm.toast"); setTimeout(function () { toast(carried); }, 300); } } catch (e) {}

  // ---------- this browser's weigh-ins (signed out): which rows an account would accept ----------
  // This file runs on every page, but trend.js and weight-validate.js only on some, so these use them when they're
  // there and otherwise apply the same rules inline. None of them throws, whatever is in local storage.
  function validDay(s) {
    if (window.BMTrend && window.BMTrend.validDate) return window.BMTrend.validDate(s);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === "string" ? s : "");
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3], t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  }
  function okWeight(w, unit) {
    if (window.BMWeightValidate) return window.BMWeightValidate.validWeight(w, unit);
    if (typeof w !== "number" || !isFinite(w)) return false;
    var r = Math.round(w * 10) / 10;
    /* weight bounds: keep equal to weight-validate.js */
    if (unit === "lb") return r >= 44 && r <= 1499.9;
    if (unit === "kg") return r >= 20 && r <= 700;
    return false;
  }
  function localToday() {                               // the person's own calendar day (profile-common's todayISO)
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function localRowOk(r) {
    if (window.BMWeightValidate && window.BMWeightValidate.rowOk) return window.BMWeightValidate.rowOk(r, localToday());
    return !!r && validDay(r.date) && r.date >= /* first date: keep equal to weight-validate.js */ "2000-01-01" && r.date <= localToday() &&
      (r.unit === "lb" || r.unit === "kg") && typeof r.weight === "number" && isFinite(r.weight) && okWeight(r.weight, r.unit);
  }
  function localWeighins() {                            // the number of rows an upload would send (cleanLocal)
    try { return cleanLocal(readLocal()).rows.length; } catch (e) { return 0; }
  }

  window.BMAuth = {
    user: function () { return user ? { id: user.id } : null; },
    // For the profile page (profile.js):
    known: function () { return authKnown && !signingIn; },
    email: function () { return user && user.email || ""; },
    provider: function () { return (user && user.app_metadata && user.app_metadata.provider) || ""; },   // 'google' or 'email'
    signOutCopy: { done: SIGNED_OUT, failed: SIGN_OUT_FAILED },
    firstName: function () {                             // from Google; the default display name on the profile
      var m = (user && user.user_metadata) || {};
      var n = m.given_name || (m.full_name || m.name || "").split(" ")[0] || "";
      return String(n).slice(0, 40);
    },
    client: client,
    mountSignIn: mountSignIn,                            // the only sign-in UI (menu, save sheet, profile panels, weight)
    emailCode: emailCode,                                // a 6-digit code by email (never a link)
    verifyCode: verifyCode,
    supabaseUrl: SUPABASE_URL,                           // the project this page talks to (photos upload to Storage with fetch)
    publishableKey: SUPABASE_KEY,                        // public by design, like the constant above
    signIn: googleSignIn,
    saveResult: function () {                            // a page's own Save button ("Where Do You Rank?")
      var results = document.getElementById("results"), card = results && results.querySelector(".bm-save");
      if (!card && results && !results.hidden) { makeCard(null); card = results.querySelector(".bm-save"); }
      if (card && (card.dataset.state === "idle" || card.dataset.state === "error")) save(card);
      return card || null;
    },
    copyLink: copyLink,
    toast: toast,
    networkCopy: SI.network,                             // P1's approved network line, for other screens' failures
    signOut: signOutSafely,                              // {skipHooks} only after deleting the account; resolves {ok} or {cancelled}
    signOutSafely: signOutSafely,
    beforeSignOut: beforeSignOut,
    clearUserLocal: clearUserLocal,
    clearHabitsLocal: clearHabitsLocal,
    unblockQueue: unblockQueue,                          // retry saves held back by the cap or for consent (see its comment)
    blocked: function () { return M ? M.blockedCounts() : { limit: 0, consent: 0 }; },   // { limit, consent }: this account's held-back saves on this device (bm:queue-change once known)
    habits: HABITS,
    staging: STAGING,                                    // the test site, on the staging database
    photos: PHOTOS,                                      // progress photos and measurements are on for this site
    xpCheck: xpCheck,                                    // after a save: "+10 XP · Weight logged" when it earned some
    accessToken: function () {                           // Habits: the verified session token for its own API
      return client().then(function (c) { return c.auth.getSession(); }).then(function (r) { return r && r.data && r.data.session ? r.data.session.access_token : null; });
    },
    forget: function () { del(QUEUE_KEY); del(RESUME_KEY); del(W_LOCAL); del(W_SET); },
    uploadingWeighins: function () { return weighinUpload; },
    localWeighins: localWeighins,
    localRowOk: localRowOk,                              // the same rule for the upload's clean step (W7)
    okWeight: okWeight,                                  // the weight rule, for pages without weight-validate.js
    importWeighins: function () { return uploadWeighins() || Promise.resolve({ sent: 0, skipped: 0 }); },   // the only caller: the Weight tab's Add
    skipWeighins: function () { del(W_LOCAL); del(W_SET); },   // after deleting the account: nothing of theirs left in this browser
    enabled: true,
    inApp: IN_APP,
    appName: APP_NAME,
    queue: queue,
    calculator: calculator,
    hasHealthConsent: hasHealthConsent,
    healthConsent: healthConsent,
    recordHealthConsent: recordHealthConsent,
    withdrawHealthConsent: withdrawHealthConsent,
    consentRetry: consentRetry,
    isConsentError: isConsentError,
    healthParagraphHTML: healthParagraphHTML
  };
  emit("bm:auth-ready", {});
})();
