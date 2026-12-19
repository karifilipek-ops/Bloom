// Accounts and saved results (Supabase). Loaded on every page by layout.js.
//
// Rules this file follows:
// - Calculators stay fully public. Nobody has to sign in to use one.
// - No anonymous Supabase users. A visitor who taps Save gets the result kept in this browser's local storage
//   (key "bm.saveQueue") until they sign in; then it's uploaded to their account and the local copy is cleared,
//   but only after the upload succeeded. Works the same for new and existing accounts.
// - Every save is a snapshot: its own row, never edited.
// - "Continue with Google" uses Supabase's redirect flow, so it works on preview links and the live site.
//   Google One Tap is extra, only on bodymath.io / www.bodymath.io, and only after someone taps Save.
// - In-app browsers (Instagram, TikTok, Facebook) block Google sign-in, so there we hide it and ask people to
//   open the page in Safari or Chrome instead.
// - Analytics never gets an account id, email, name, inputs or results (see analytics.js: cookieless, no identify).
//
// The Supabase library (assets/js/vendor/) is only downloaded when it's needed: someone is signed in, is
// coming back from Google, or taps Save / sign in. Everyone else never loads it.
(function () {
  var SUPABASE_URL = "https://ibuoklisbfeomrtjedui.supabase.co";
  var SUPABASE_KEY = "sb_publishable_vQnkT9sdxx17pyusUjBbCw_k59_JtcD";   // public by design; the database's RLS rules protect the data
  var GOOGLE_CLIENT_ID = "597421461456-tovsaoo1o4q713pk1kcfv97pfpa82haj.apps.googleusercontent.com";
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
  var STAGING = !LIVE_HOST && !!(HENV && HENV.enabled && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(HENV.supabaseUrl || "") && HENV.supabaseUrl !== SUPABASE_URL);
  if (HABITS && !STAGING && !(HENV && HENV.live)) {
    window.BMAuth = { enabled: false, user: function () { return null; } };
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
    window.BMAuth = { enabled: false, user: function () { return null; } };
    document.dispatchEvent(new CustomEvent("bm:auth-ready"));
    console.info("Bodymath: accounts are off on this host (no staging database configured).");
    return;
  }
  var QUEUE_KEY = "bm.saveQueue";
  var MAX_QUEUE = 20;
  var MAX_JSON = 8192;                                   // the database refuses inputs/results bigger than 8 KB

  // Calculator names saved in the database. The database accepts any lowercase name (so new tools need no
  // database change); this list is what the site actually saves. Add new calculators here.
  var CALCULATORS = {
    "/calorie-calculator-tdee/": "tdee",
    "/protein-calculator-1/": "protein",
    "/vo2-max-calculator/": "vo2_max",
    "/1-rep-max-calculator/": "one_rep_max",
    "/strength-standards-calculator/": "strength_standards",
    "/muscle-gain-potential-calculator/": "muscle_gain",
    "/creatine-calculator/": "creatine",
    "/how-long-should-i-diet-calculator/": "diet_length"
  };
  var NAME_OK = /^[a-z0-9][a-z0-9_-]{0,63}$/;

  var page = location.pathname.replace(/index\.html$/, "");
  if (page.slice(-1) !== "/") page += "/";
  if (/^\/(lab|tools)\//.test(page)) return;
  var calculator = CALCULATORS[page] || null;
  if (calculator && !NAME_OK.test(calculator)) calculator = null;

  var UA = navigator.userAgent || "";
  var IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|TikTok|musical_ly|Bytedance|trill_/i.test(UA);
  var APP_NAME = /Instagram/i.test(UA) ? "Instagram" : /TikTok|musical_ly|Bytedance|trill_/i.test(UA) ? "TikTok"
    : /FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(UA) ? "Facebook" : "this app";
  var ONE_TAP_HOST = /^(www\.)?bodymath\.io$/.test(location.hostname);

  // The launch switch lives in layout.js (ACCOUNTS_LIVE), which runs first and sets window.BM_ACCOUNTS_ON.
  var accountsOn = window.BM_ACCOUNTS_ON;
  if (accountsOn === undefined) accountsOn = !LIVE_HOST;   // a page without layout.js (the same rule as layout.js)
  if (HABITS && STAGING) accountsOn = true;            // the test site's Habits: staging settings are present (checked above)
  if (!accountsOn) {
    window.BMAuth = { enabled: false, user: function () { return null; } };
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
  if (!oauth && (params.has("code") || params.has("error_description"))) {
    oauth = { code: params.get("code"), error: params.get("error_description") };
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
      s.src = LIB; s.onload = res; s.onerror = function () { sbP = null; window.BMReport && window.BMReport("auth_library", { stage: "load" }); rej(new Error("Couldn't load sign-in")); };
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
    if (user) signingIn = false;
    if (was && (!user || user.id !== was.id)) leaveWeight();   // their weigh-in never stays for the next person
    if (user && (!was || was.id !== user.id)) {
      emit("bm:signed-in", { id: user.id });
      legal().catch(function () {});                     // the policy version, for the health-data consent check
      errors();                                          // the error classifier, for the same check
      if (!HABITS) {                                     // Habits pages don't carry saved results or weigh-ins
        dropOthers(user.id);                             // a pending save from another account never goes into this one
        claimQueue(user.id);                             // one saved while signed out is this account's from now on
        memberState = null;
        var signedAs = user.id;
        // members beta: only an invited account saves (the database enforces it too); otherwise nothing is sent
        (BETA && window.BMMembers && window.BMAuth ? window.BMMembers.memberAllowed(window.BMAuth) : Promise.resolve({ member: true })).then(function (m) {
          if (!user || user.id !== signedAs) return;
          memberState = m.member ? "member" : m.error ? "unknown" : "not";
          if (!m.member) { refreshCards(); return; }
          fillWeight(signedAs);
          upload().catch(function () {});                // kept on this device; the card says so
          pendingDeletes().forEach(removeSaved);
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

  // ---------- weigh-ins kept in this browser (Trending Weight Tracker) -> the account ----------
  // Sent only when the person taps Add on the Weight tab (importWeighins); nothing here runs on sign-in.
  // Cleaned first (cleanLocal): one row per date (the latest local edit), and only rows an account would accept
  // (localRowOk), so the "N weigh-ins" prompt counts exactly the rows that can be sent. For a date that exists in
  // both places, the most recently edited entry wins (weight, note and tags together). The account's dates are read
  // 200 at a time (short URLs, each answer far under the 1,000-row cap) and the rows are sent 500 at a time, one part
  // after another; a retry sends the same rows again harmlessly. The browser copy (rows left out included) is cleared
  // only after every part succeeded. A goal set while signed out is carried over only if the account doesn't have one.
  var W_LOCAL = "bm.weighins", W_SET = "bm.weightSettings";
  var W_SETTING_KEYS = ["weight_goal", "weight_goal_unit", "goal_mode", "goal_start", "milestone_step", "goal_range_low", "goal_range_high", "preferred_unit"];
  var W_READ_CHUNK = 200, W_SEND_CHUNK = 500;
  var weighinUpload = null;
  function readLocal() {
    var l = [];
    try { l = JSON.parse(get(W_LOCAL) || "[]"); } catch (e) {}
    return Array.isArray(l) ? l : [];
  }
  // a note and tags the account accepts (weight_log: note at most 280 characters, at most 12 tags and 400 characters
  // joined by commas; text without NUL or unpaired surrogates). Entries saved by this site already fit; older or
  // hand-edited copies are trimmed to fit rather than left to make the whole upload fail.
  function okText(s) { return String(s).replace(/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1"); }
  function noteFor(v) {
    if (typeof v !== "string") return null;
    var s = Array.from(okText(v)).slice(0, 280).join("");
    return s ? s : null;
  }
  function tagsFor(v) {
    var out = [], len = 0;
    (Array.isArray(v) ? v : []).forEach(function (t) {
      if (typeof t !== "string" || out.length >= 12) return;
      t = okText(t); var add = Array.from(t).length + (out.length ? 1 : 0);
      if (len + add > 400) return;
      out.push(t); len += add;
    });
    return out;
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
  function chunks(list, n) { var out = []; for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }
  function inSeries(parts, fn) {                        // one part after another; stops at the first failure
    return parts.reduce(function (p, part) { return p.then(function () { return fn(part); }); }, Promise.resolve());
  }
  function uploadWeighins() {
    var local = readLocal(), settings = null;
    try { settings = JSON.parse(get(W_SET) || "null"); } catch (e) {}
    if (weighinUpload) return weighinUpload;
    if (!user || (!local.length && !settings)) return null;
    var uid = user.id, clean = cleanLocal(local), remote = {};
    weighinUpload = consentRetry(function () { return client().then(function (c) {   // health data: asks for consent first
      return inSeries(chunks(clean.rows.map(function (e) { return e.date; }), W_READ_CHUNK), function (dates) {
        return c.from("weight_log").select("logged_on, updated_at").eq("user_id", uid).in("logged_on", dates).then(function (r) {
          if (r.error) throw sbErr(r);
          (r.data || []).forEach(function (x) { remote[x.logged_on] = x.updated_at; });
        });
      }).then(function () {
        var send = clean.rows.filter(function (e) {
          return !remote[e.date] || editedAt(e) > Date.parse(remote[e.date]);
        }).map(function (e) {
          return { user_id: uid, logged_on: e.date, weight: e.weight, unit: e.unit, note: noteFor(e.note), tags: tagsFor(e.tags) };
        });
        return inSeries(chunks(send, W_SEND_CHUNK), function (part) {
          return c.from("weight_log").upsert(part, { onConflict: "user_id,logged_on" }).then(function (u) { if (u.error) throw sbErr(u); });
        }).then(function () { return send.length; });
      }).then(function (n) {
        if (!settings) return n;
        return c.from("profiles").select("weight_goal, goal_mode, goal_range_low").maybeSingle().then(function (p) {
          if (p.error) throw sbErr(p);
          var d = p.data || {};
          if (d.weight_goal != null || d.goal_mode != null || d.goal_range_low != null) return n;
          var row = { user_id: uid };
          W_SETTING_KEYS.forEach(function (k) { if (settings[k] != null) row[k] = settings[k]; });
          return c.from("profiles").upsert(row, { onConflict: "user_id" }).then(function (u) { if (u.error) throw sbErr(u); return n; });
        });
      }).then(function (n) {
        del(W_LOCAL); del(W_SET);
        if (n) xpCheck("Weight logged");
        var copy = window.BM_WEIGHT_COPY;
        if (n || clean.skipped) toast(copy && copy.uploadedSkipped ? copy.uploadedSkipped(n, clean.skipped) : n + " weigh-ins from this device are now in your profile.");
        emit("bm:weighins-uploaded", { count: n, skipped: clean.skipped });
        weighinUpload = null;
        return { sent: n, skipped: clean.skipped };
      });
    }); }).catch(function (e) { weighinUpload = null; throw e; });   // the browser copy stays; the Weight tab says so
    return weighinUpload;
  }

  // ---------- uploading saved results ----------
  var uploading = null, failed = {}, blocked = {};
  function mine() { return queue().filter(function (r) { return !r.owner || (user && r.owner === user.id); }); }
  function toSend(extra, q) {                            // one row per save
    var seen = {};
    return (extra ? [extra] : []).concat(q).filter(function (r) { if (!r || !r.client_id || seen[r.client_id] || !NAME_OK.test(r.calculator || "")) return false; seen[r.client_id] = 1; return true; });
  }
  // Saved results are health data: the account needs a current health-data consent first (the database refuses
  // them without one). Until the person agrees, every unsent save stays queued on this device; after "I agree" the
  // upload runs again by itself. `extra` (a save tapped just now) asks again even after an earlier "Not now".
  function upload(extra) {
    var ids = user ? toSend(extra, mine()).map(function (r) { return r.client_id; }) : [];
    if (!ids.length) return uploadOnce(extra);
    return consentRetry(function () { return uploadOnce(extra); }, { auto: !extra, quiet: true, before: function () {
      if (extra && queue().every(function (x) { return x.client_id !== extra.client_id; })) enqueue(extra);   // never lost while asking
    } }).catch(function (e) {
      if (isConsentError(e)) { ids.forEach(function (id) { blocked[id] = true; }); setTimeout(refreshCards, 0); }
      throw e;
    });
  }
  function uploadOnce(extra) {
    // Upload everything queued on this device (plus `extra`, a result saved just now). Idempotent: each result has
    // a client_id, and the database ignores one it already has, so a retry or a second tab can't make duplicates.
    if (uploading) return uploading.then(function () { return uploadOnce(extra); });
    var q = mine();
    var rows = toSend(extra, q);
    if (!rows.length || !user) return Promise.resolve({ saved: 0 });
    var sent = rows.map(function (r) { return r.client_id; });
    var body = rows.map(function (r) {
      return { user_id: user.id, calculator: r.calculator, inputs: r.inputs || {}, results: r.results || {},
               client_id: r.client_id, calculated_at: r.calculated_at || new Date().toISOString() };
    });
    uploading = client().then(function (c) {
      return c.from("saved_results").upsert(body, { onConflict: "user_id,client_id", ignoreDuplicates: true });
    }).then(function (r) {
      if (r.error) throw sbErr(r);
      // Clear only what was uploaded (something saved in another tab meanwhile stays queued).
      var left = queue().filter(function (x) { return sent.indexOf(x.client_id) < 0; });
      if (left.length) set(QUEUE_KEY, JSON.stringify(left)); else del(QUEUE_KEY);
      rows.forEach(function (r) { savedRows[r.client_id] = r; });
      var onPage = function (id) { return (pendingResume && pendingResume.cid === id) || resumedCid === id || cards.some(function (c) { return c.isConnected && c.dataset.cid === id; }); };
      var fromQueue = q.filter(function (x) { return sent.indexOf(x.client_id) >= 0 && !(BETA && onPage(x.client_id)); }).length;   // the card itself says it's saved
      if (fromQueue) toast(fromQueue === 1 ? "Your saved result is now in your profile." : fromQueue + " saved results are now in your profile.");
      sent.forEach(function (id) { done[id] = true; delete blocked[id]; });
      refreshCards();
      xpCheck("Result saved");                           // test site: the first saved result earns XP
      return { saved: rows.length };
    }).catch(function (err) {
      if (!isConsentError(err)) {                        // consent: upload() asks, then tries again (not a failure to report)
        window.BMReport && window.BMReport("saved_results_upload", { stage: "upload", status: err && err.status, code: err && err.code });
        sent.forEach(function (id) { failed[id] = true; });
      }
      setTimeout(refreshCards, 0);
      // Keep the local copy. Nothing is lost; the next sign-in or page load tries again.
      if (extra && queue().every(function (x) { return x.client_id !== extra.client_id; })) enqueue(extra);
      throw err;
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
  // At most MAX_QUEUE pending saves. A full queue never drops one to make room: every queued save is kept, the new
  // one isn't queued (enqueue returns false) and its card says so (queueFull, FULL_NOTE).
  function enqueue(row) {
    if (user && !row.owner) row = Object.assign({}, row, { owner: user.id });
    var all = queue(), q = all.filter(function (x) { return x.client_id !== row.client_id; });
    if (q.length === all.length && q.length >= MAX_QUEUE) return false;   // full, and this one is new
    q.push(row);
    return set(QUEUE_KEY, JSON.stringify(q));
  }
  function queueFull(cid) {                              // this save isn't queued because the queue is full
    var q = queue();
    return q.length >= MAX_QUEUE && q.every(function (x) { return x.client_id !== cid; });
  }
  var FULL_NOTE = "You have " + MAX_QUEUE + " results waiting to save. Sign in or try again later to save them before adding more.";

  // ---------- health-data consent (saved results, weigh-ins and goals, measurements, photos, habits) ----------
  // One record per account (public.health_consents: user_id, version, consented_at), written here directly, never
  // through profiles. It counts only for the current policy version (BMLegal.POLICY_VERSION, assets/js/legal.js);
  // after a material policy change the sheet asks again. The database refuses health rows without a record
  // (consent_required), so every write path keeps its unsent data and runs again after "I agree".
  //   hasHealthConsent()      -> Promise<boolean>  current record (read once per page, then cached)
  //   healthConsent(opts)     -> Promise<boolean>  the health sheet; one sheet for all callers at the same time
  //   recordHealthConsent()   -> Promise<true>     the write alone (the photo sheet records it with its own tap)
  //   withdrawHealthConsent() -> Promise<true>     deletes the record (Settings)
  //   consentRetry(fn, opts)  -> fn's result; asks first when needed, and once more if the database says no
  //   healthParagraphHTML()   -> the health paragraph, for the photo sheet
  var HC_TITLE = "Your health info";
  var HC_TEXT = "Bodymath stores the results, weigh-ins, measurements and habits you save so these tools can work. " +
    "This is health information. Only you can see it. We never sell it or use it for ads. You can download or delete it any time in Settings.";
  var HC_DECLINED = "Saving to your account needs your OK to store health info.";   // after "Not now"
  var HC_LATER = "bm.hcLater";                           // sessionStorage: this account said "Not now" in this tab
  var legalP = null;
  function legal() {                                     // window.BMLegal, loading assets/js/legal.js if the page hasn't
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
  function errors() {                                    // window.BMErrors, loading assets/js/sb-errors.js if the page hasn't
    // (member pages include it before their area scripts; calculator pages don't). Always resolves: without the
    // classifier a consent refusal reads as an ordinary failure, and the save stays queued on this device.
    if (window.BMErrors) return Promise.resolve(window.BMErrors);
    if (!errorsP) errorsP = new Promise(function (res) {
      var s = document.querySelector('script[src="/assets/js/sb-errors.js"]') || document.createElement("script");
      var done = function () { if (!window.BMErrors) errorsP = null; res(window.BMErrors || null); };
      s.addEventListener("load", done); s.addEventListener("error", done);
      setTimeout(done, 5000);                            // a tag that already failed never fires again
      if (!s.parentNode) { s.src = "/assets/js/sb-errors.js"; document.head.appendChild(s); }
    });
    return errorsP;
  }
  // consent_required from the database: one classifier, BMErrors.kind (assets/js/sb-errors.js, C27)
  function isConsentError(e) {
    return !!(window.BMErrors && BMErrors.kind(e) === "consent");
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
  function consentState() {                              // "yes" | "no" | "stale" (an older version) | "unknown" (couldn't read)
    if (!user) return Promise.resolve("no");
    var uid = user.id, h = hcFor(uid);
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
    if (!user) return Promise.reject(new Error("signed out"));
    var uid = user.id;
    return Promise.all([legal(), client()]).then(function (v) {
      return v[1].from("health_consents").upsert({ user_id: uid, version: v[0].POLICY_VERSION, consented_at: new Date().toISOString() }, { onConflict: "user_id" });
    }).then(function (r) {
      if (r.error) { if (r.error.status == null && typeof r.error === "object") r.error.status = r.status; throw r.error; }
      var h = hcFor(uid); h.state = "yes"; h.declined = false; setLater(uid, false);
      emit("bm:health-consent", { on: true });
      return true;
    });
  }
  function withdrawHealthConsent() {
    if (!user) return Promise.reject(new Error("signed out"));
    var uid = user.id;
    return client().then(function (c) { return c.from("health_consents").delete().eq("user_id", uid); }).then(function (r) {
      if (r.error) throw r.error;
      var h = hcFor(uid); h.state = "no"; h.declined = false;
      emit("bm:health-consent", { on: false });
      return true;
    });
  }
  // opts.auto: not from a tap (a sign-in upload); then it stays closed after "Not now" in this tab. Otherwise the sheet
  // opens at most once per page unless opts.again (the person tapped Save again).
  function healthConsent(opts) {
    opts = opts || {};
    if (!user) return Promise.resolve(false);
    var uid = user.id, h = hcFor(uid);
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
      d.setAttribute("aria-describedby", "bm-hc-text");
      d.setAttribute("data-health-sheet", "");
      var err = d.querySelector('[data-hc="err"]'), yes = d.querySelector('[data-hc="agree"]');
      d.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("[data-hc]"); if (!b || busy) return;
        if (b.dataset.hc === "later") sh.close();
        if (b.dataset.hc !== "agree") return;
        busy = true; yes.disabled = true; err.hidden = true;
        recordHealthConsent().then(function () { agreed = true; sh.close(); }, function (e) {
          if (window.BMReport) { try { window.BMReport("health_consent", { stage: "record", status: (e && e.status) || 0, code: (e && e.code) || "" }); } catch (x) {} }
          busy = false; yes.disabled = false;
          err.textContent = "Couldn\u2019t save that just now. Check your connection and try again."; err.hidden = false;
        });
      });
      d.addEventListener("keydown", function (e) {        // Tab stays inside the sheet (Escape is "Not now": the dialog's cancel)
        if (e.key !== "Tab") return;
        var f = Array.prototype.filter.call(d.querySelectorAll("button, a[href]"), function (x) { return !x.disabled && !x.hidden && x.getClientRects().length; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || !d.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !d.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      });
    });
  }
  function healthParagraphHTML() {
    var url = window.BMLegal && window.BMLegal.HEALTH_DATA_URL;
    return '<p class="mb-body bm-hc-p" data-health-paragraph><strong>' + esc(HC_TITLE) + ".</strong> " + esc(HC_TEXT) +
      (url ? ' <a class="mb-link" href="' + esc(url) + '" target="_blank" rel="noopener">Health data policy</a>' : "") + "</p>";
  }
  // Runs fn (a health write: returns a promise, or a Supabase result whose .error may be consent_required). Asks for
  // consent first when there's no current record, and once more if the database still says consent_required; after
  // "I agree" fn runs again. On "Not now" (or Escape) it rejects with the consent error (BMErrors kind 'consent', flagged
  // e.consentDeclined, so the caller shows no generic error of its own) and fn's unsent data stays with the caller.
  // If the person agreed and the database still answers consent_required, it is reported (health_consent,
  // still_refused) and fn's own result or error goes back unflagged, so the caller shows its normal failure.
  // opts: auto (not from a tap), quiet (no toast; the caller explains), before() (keep the unsent data before the
  // sheet opens).
  function consentRetry(fn, opts) {
    opts = opts || {};
    var asked = false, agreed = false;
    if (!user) return Promise.resolve().then(fn);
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
      if (asked && agreed) {                             // they agreed, and the database still says no: a failure, not a "Not now"
        if (window.BMReport) { try { window.BMReport("health_consent", { stage: "still_refused" }); } catch (x) {} }
        if (r) return r;
        throw e;
      }
      if (asked) return no(r, e);                        // asked already and they said "Not now"
      if (user) hcFor(user.id).state = null;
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

  // ---------- reading a calculation off the page ----------
  function snapshot() {
    var form = document.getElementById("form"), results = document.getElementById("results");
    var inputs = {}, out = {};
    if (window.Bloom && window.Bloom.finishCount) window.Bloom.finishCount();   // never save a number mid count-up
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
    // Stay under the database's 8 KB limit: drop the longest text first (big tables), never the headline numbers.
    function fit(o) {
      while (bytes(o) > MAX_JSON - 64) {
        var longest = Object.keys(o).sort(function (a, b) { return String(o[b]).length - String(o[a]).length; })[0];
        if (!longest) break;
        delete o[longest];
      }
      return o;
    }
    return { inputs: fit(inputs), results: fit(out) };
  }

  // ---------- the "Save this to your profile" card, under each result ----------
  var cards = [], done = {};
  var G_LOGO = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

  // Where the card goes on each calculator: right after this part of the results.
  var PLACE = {
    tdee: ":scope > #g-note",                   // end of "Find your daily target" (the profile's calorie goal), above the activity table
    protein: ":scope > #r-basis",               // the protein targets and the line under them
    vo2_max: ":scope > #r-method",              // VO2 max, rating meter and stats (before the norms table)
    one_rep_max: ":scope > .big",               // the 1RM (before the percentage table)
    strength_standards: ":scope > #r-lifts",    // overall level and each lift (before the standards table)
    muscle_gain: ":scope > #gauge",             // the potential number and gauge (before the tables and timeline)
    creatine: ":scope > .stats",                // the daily dose and its stats (before the loading tip)
    diet_length: ":scope > .stats"              // weeks and stats (before the chart)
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
        if (b.dataset.act === "google") googleSignIn();
        if (b.dataset.act === "copy") copyLink(b);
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
    one_rep_max: ["Save my lift", "Save your lift", "1RM", "Lift saved"] };
  var BOOKMARK = '<svg viewBox="0 0 8 8" width="20" height="20" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 0h6v8h-1v-1h-1v-1h-2v1h-1v1h-1zM2 1v5h1v-1h2v1h1v-5z"/></svg>';
  function words() { return SAVE_WORDS[calculator] || ["Save this result", "Save this result", "Result", "Result saved"]; }
  function chipValue(card) {
    var r = (card._snap || snapshot()).results;
    if (calculator === "tdee") return (r.g_cal || r.r_tdee || "") + " cal / day";
    if (calculator === "protein") return (r.r_opt || "") + " g / day";
    if (calculator === "one_rep_max") return (r.r_1rm || "");
    var k = Object.keys(r)[0]; return k ? String(r[k]).slice(0, 40) : "";
  }
  var ICONS = { tdee: "tdee", protein: "protein", one_rep_max: "1rm-bar", vo2_max: "vo2", strength_standards: "strength", muscle_gain: "muscle", creatine: "creatine", diet_length: "diet" };
  function saveSheet(card, row) {
    var w = words(), M = window.BMMembers;
    var body = '<div class="bm-chip"><img src="/assets/icons/' + ICONS[calculator] + '.png" alt=""><span>' + esc(chipValue(card)) + "</span><small>" + esc(w[2]) + "</small></div>" +
      (IN_APP ? '<p class="mb-body">Google sign-in doesn&rsquo;t work inside ' + APP_NAME + '&rsquo;s browser. Copy the link and open it in Safari or Chrome, then save again there. This result isn&rsquo;t carried over.</p>' +
        '<button type="button" class="mb-btn" data-act="copy">Copy link</button>'
        : '<p class="mb-body">Calculators are always free. Sign in to keep this ' + (calculator === "tdee" || calculator === "protein" ? "goal" : "result") + ' on all your devices.</p>' +
        '<button type="button" class="bm-google bm-google-wide" data-act="google">' + G_LOGO + "<span>Continue with Google</span></button>") +
      '<div class="bm-sheetfoot"><a class="mb-link" href="/privacy/">Privacy</a><button type="button" class="mb-link" data-act="later">Maybe later</button></div>';
    var signed = false;
    var sh = M.sheet(body, { title: w[1], onClose: function () {
      if (signed) return;                                // on the way to Google: keep the pending save
      var left = queue().filter(function (x) { return x.client_id !== row.client_id; });   // cancelled: nothing pending, back to the result
      if (left.length) set(QUEUE_KEY, JSON.stringify(left)); else del(QUEUE_KEY);
      card.dataset.state = "idle"; drawCard(card);
    } });
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return;
      if (b.dataset.act === "later") sh.close();
      if (b.dataset.act === "copy") copyLink(b);
      if (b.dataset.act === "google") { signed = true; googleSignIn(); }
    });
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
        '<div class="bm-save-row"><a class="btn bm-btn" href="/profile/">View your profile &#9656;</a></div>';
      else if (st === "changed") gh = '<div class="bm-save-k">Your goal changed</div>' + goalBlock(g) +
        '<p>Your profile still has the calorie goal you saved before.</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="update">Update my calorie goal</button></div>';
      else if (st === "idle") gh = '<div class="bm-save-k">Save as your calorie goal?</div>' + goalBlock(g) +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &#9656;</button></div>';
      if (gh) { card.innerHTML = gh; return; }
    }
    else if (st === "saving" && blocked[cid]) st = card.dataset.state = "consent";
    else if (st === "saving" && failed[cid]) st = card.dataset.state = "error";
    else if (st === "saving" && !user && !signingIn) st = card.dataset.state = "local";   // sign-in didn't happen: offer it again
    if ((st === "local" || st === "nolocal" || st === "consent" || st === "error") && queueFull(cid)) st = card.dataset.state = "full";
    var html;
    if (st === "full") {
      html = '<div class="bm-save-k">Not saved yet</div><p>' + esc(FULL_NOTE) + '</p>' +
        (user ? '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Try again</button></div>'
          : IN_APP ? '' : '<div class="bm-save-row"><button type="button" class="bm-google" data-act="google">' + G_LOGO + '<span>Continue with Google</span></button></div>');
    } else if (st === "saved") {
      html = '<div class="bm-save-k">Saved &#10003;</div><p>This result is in your profile.</p>' +
        '<div class="bm-save-row"><a class="btn bm-btn" href="/profile/">View your profile &#9656;</a></div>';
    } else if (st === "saving") {
      html = '<div class="bm-save-k">Saving&hellip;</div><p>One second.</p>';
    } else if (st === "local") {
      html = '<div class="bm-save-k">Saved on this device</div>' +
        (IN_APP
          ? '<p>To keep it in your profile, open this page in Safari or Chrome and sign in there. Google sign-in doesn&rsquo;t work inside ' + APP_NAME + '&rsquo;s browser.</p>' +
            '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="copy">Copy link</button></div>'
          : '<p>Sign in to keep it in your profile. It&rsquo;s free.</p>' +
            '<div class="bm-save-row"><button type="button" class="bm-google" data-act="google">' + G_LOGO + '<span>Continue with Google</span></button></div>');
    } else if (st === "nolocal") {
      html = '<div class="bm-save-k">Sign in to save this</div><p>This browser isn&rsquo;t letting the page keep a copy on this device, so sign in to save it to your profile.</p>' +
        (IN_APP ? '' : '<div class="bm-save-row"><button type="button" class="bm-google" data-act="google">' + G_LOGO + '<span>Continue with Google</span></button></div>');
    } else if (st === "consent") {
      html = '<div class="bm-save-k">Kept on this device</div><p>' + CONSENT_NOTE + '</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &#9656;</button></div>';
    } else if (st === "error") {
      var kept = queue().some(function (x) { return x.client_id === cid; });
      html = '<div class="bm-save-k">Couldn&rsquo;t save just now</div><p>' + (kept ? "It&rsquo;s kept on this device and will upload next time. You can also try again." : "Nothing was saved. Check your connection and try again.") + '</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Try again</button></div>';
    } else {
      html = '<div class="bm-save-k">Save this to your profile</div><p>Keep this result so you can come back to it later.</p>' +
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &#9656;</button></div>';
    }
    card.innerHTML = html;
  }

  function drawBeta(card) {
    var st = card.dataset.state, cid = card.dataset.cid, w = words();
    card.classList.add("bm-beta");
    if (done[cid] && st !== "changed" && st !== "stale") st = card.dataset.state = "saved";
    if (st === "saving" && blocked[cid]) st = card.dataset.state = "consent";
    if (st === "saving" && failed[cid]) st = card.dataset.state = "error";
    if (st === "saving" && !user && !signingIn) st = card.dataset.state = "idle";
    if ((st === "local" || st === "nolocal" || st === "consent" || st === "error") && queueFull(cid)) st = card.dataset.state = "full";
    if (st === "saved") { justSaved(cid); if (GOAL_CARD && !card.dataset.key && !resuming) card.dataset.key = keyFor(card); }
    var btn = function (label, act) { return '<button type="button" class="mb-btn bm-savebtn" data-act="' + act + '">' + BOOKMARK + "<span>" + label + "</span></button>"; };
    var html;
    if (user && memberState === "not") {               // signed in, not in the invite-only beta: the result stays, nothing is saved
      card.innerHTML = '<p class="bm-save-free">Saving is part of the members beta, which is invite-only for now. This calculator stays free.</p>';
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
    else if (st === "full") html = '<p class="bm-save-k">Not saved yet</p><p class="bm-save-free">' + esc(FULL_NOTE) + "</p>" + btn(user ? "Try again" : w[0], "save");
    else if (st === "consent") html = '<p class="bm-save-k">Kept on this device</p><p class="bm-save-free">' + CONSENT_NOTE + "</p>" + btn(w[0], "save");
    else if (st === "error") html = '<p class="bm-save-k">Couldn&rsquo;t save just now</p><p class="bm-save-free">' + (queue().some(function (x) { return x.client_id === cid; }) ? "It&rsquo;s kept on this device and will upload next time." : "Nothing was saved. Check your connection and try again.") + "</p>" + btn("Try again", "save");
    else if (st === "nolocal" || st === "local") html = btn(w[0], "save") + '<p class="bm-save-free">Sign in to finish saving. It&rsquo;s free.</p>';
    else html = btn(w[0], "save") + (user ? "" : '<p class="bm-save-free">Free with a Bodymath account</p>');
    card.innerHTML = html;
  }

  // after "Not now" on the health sheet: the result stays queued here, and saving it to the account needs consent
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
      delete failed[row.client_id]; delete blocked[row.client_id];
      upload(row).then(function () {
        done[row.client_id] = true; card.dataset.state = "saved";
        if (GOAL_CARD) card.dataset.key = rowKey(row);
        if (card.dataset.replaces) { var old = card.dataset.replaces; delete card.dataset.replaces; removeSaved(old); toast("Calorie goal updated."); }
        drawCard(card);
      },
        function (e) {
          card.dataset.state = isConsentError(e) ? "consent" : "error"; drawCard(card);
          if (isConsentError(e)) setTimeout(function () {          // the tapped button was redrawn: focus its replacement
            var a = document.activeElement, again = card.querySelector("[data-act=save]");
            if (again && (!a || a === document.body)) again.focus({ preventScroll: true });
          }, 0);
        });
      return;
    }
    // Not signed in: keep it here until they sign in. Signed in elsewhere in this browser? Check first.
    var kept = enqueue(row) && queue().some(function (x) { return x.client_id === row.client_id; });
    if (!kept && queueFull(row.client_id)) {               // full: every queued save stays, this one isn't added (FULL_NOTE)
      card.dataset.state = "full"; drawCard(card);
      if (BETA && !IN_APP) { client().catch(function () {}); saveSheet(card, row); }
      return;
    }
    if (BETA) {                                            // members beta: ask to sign in (mockups 11, 17); cancel returns to the result
      if (get(TOKEN_KEY)) { client().then(function (c) { return c.auth.getSession(); }).catch(function () {}); }
      card.dataset.state = kept ? "local" : "nolocal"; drawCard(card);
      if (!IN_APP) client().catch(function () {});
      saveSheet(card, row);
      return;
    }
    card.dataset.state = kept ? "local" : "nolocal"; drawCard(card);
    if (get(TOKEN_KEY)) { client().then(function (c) { return c.auth.getSession(); }).catch(function () {}); return; }
    if (!IN_APP) {
      client().catch(function () {});                     // warm up so "Continue with Google" is instant
      oneTap();
    }
  }

  function googleSignIn() {
    if (IN_APP) return;
    rememberPlace();
    client().then(function (c) {
      return c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    }).then(function (r) { if (r && r.error) throw sbErr(r); }).catch(function () {
      toast("Sign-in didn't start. Check your connection and try again.");
    });
  }

  function copyLink(btn) {
    var url = location.origin + location.pathname;
    function ok() { btn.textContent = "Link copied"; setTimeout(function () { btn.textContent = "Copy link"; }, 2000); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, function () { window.prompt("Copy this link:", url); });
    else window.prompt("Copy this link:", url);
  }

  // ---------- Google One Tap (bodymath.io only, after Save) ----------
  var tapShown = false;
  function oneTap() {
    if (!ONE_TAP_HOST || IN_APP || tapShown || user) return;
    tapShown = true;
    var raw = uuid() + uuid();
    var hashP = crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (x) { return (x + 256).toString(16).slice(1); }).join("");
    });
    var gsiP = new Promise(function (res, rej) {
      if (window.google && window.google.accounts && window.google.accounts.id) return res();
      var s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
    Promise.all([hashP, gsiP, client()]).then(function (v) {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: v[0],                                      // Google gets the hash; Supabase gets the raw nonce to check it
        use_fedcm_for_prompt: true,
        itp_support: true,
        cancel_on_tap_outside: true,
        callback: function (resp) {
          v[2].auth.signInWithIdToken({ provider: "google", token: resp.credential, nonce: raw }).then(function (r) {
            if (r.error) toast("Sign-in didn't work. Try Continue with Google.");
          });
        }
      });
      window.google.accounts.id.prompt();
    }).catch(function () { /* One Tap is a bonus; the Google button still works */ });
  }

  // ---------- top right: "sign in" when signed out, their initial when signed in ----------
  var acct = null, authKnown = !get(TOKEN_KEY);           // with a stored session, wait to hear if it's still valid
  function signInHTML() {
    return IN_APP
      ? '<p class="bm-acct-note">Google sign-in doesn&rsquo;t work inside ' + APP_NAME + '&rsquo;s browser. Open this page in Safari or Chrome to sign in.</p>' +
        '<button type="button" class="bm-acct-out" data-act="copy">Copy link</button>'
      : '<p class="bm-acct-note">' + (HABITS ? "Sign in to use Habits." : "Sign in to see and save results to your profile.") + '</p>' +
        '<button type="button" class="bm-google" data-act="google">' + G_LOGO + '<span>Continue with Google</span></button>';
  }
  function renderAccount() {
    if (!authKnown) return;
    if (!acct) {
      acct = el("div", "bm-acct ph-no-capture");
      acct.innerHTML = '<button type="button" class="bm-acct-btn" aria-expanded="false" aria-haspopup="true"></button><div class="bm-acct-menu" hidden></div>';
      document.body.appendChild(acct);
      var btn = acct.querySelector(".bm-acct-btn"), menu = acct.querySelector(".bm-acct-menu");
      acct.open = function (on) { menu.hidden = !on; btn.setAttribute("aria-expanded", on ? "true" : "false"); };
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (menu.hidden && !user && !IN_APP) client().catch(function () {});   // warm up so the Google button is instant
        acct.open(menu.hidden);
      });
      document.addEventListener("click", function (e) { if (acct && !acct.contains(e.target)) acct.open(false); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && acct) acct.open(false); });
      menu.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button");
        if (!b) return;
        if (b.dataset.act === "google") googleSignIn();
        if (b.dataset.act === "copy") copyLink(b);
        if (b.dataset.act === "out") {
          acct.open(false);
          signOutSafely().then(function (r) { if (r && r.ok) toast("Signed out."); });
        }
      });
    }
    var btn = acct.querySelector(".bm-acct-btn"), menu = acct.querySelector(".bm-acct-menu");
    acct.classList.toggle("in", !!user);
    if (user) {
      var email = user.email || "";
      btn.textContent = (email.charAt(0) || "?").toUpperCase();
      btn.setAttribute("aria-label", "Account menu");
      menu.innerHTML = '<div class="bm-acct-who"></div>' + (HABITS && !STAGING ? "" : '<a class="bm-acct-link" href="/profile/">Your profile</a>') +
        '<button type="button" class="bm-acct-out" data-act="out">Sign out</button>';
      menu.querySelector(".bm-acct-who").textContent = email ? "Signed in as " + email : "Signed in";
    } else {
      btn.textContent = "sign in";
      btn.removeAttribute("aria-label");
      menu.innerHTML = signInHTML();
    }
  }

  // ---------- toast ----------
  var toastEl = null, toastT = 0;
  function toast(msg) {
    if (!toastEl) { toastEl = el("div", "bm-toast ph-no-capture"); toastEl.setAttribute("role", "status"); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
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
    if (!r || r.page !== page || !calculator || Date.now() - r.t > RESUME_MAX_AGE || !r.inputs) return;
    var form = document.getElementById("form");
    if (!form) return;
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
      var state = r.queued ? (signingIn || user ? "saving" : "local") : "idle";
      if (state === "saving" && !queue().some(function (x) { return x.client_id === r.cid; }) && !done[r.cid]) {
        done[r.cid] = true;                            // already uploaded (this page beat us to it)
      }
      pendingResume = { cid: r.cid, at: r.at, state: state }; resumedCid = r.cid;
      resuming = GOAL_CARD;                            // the goal and pace inside the result are restored below
      if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      setTimeout(function () {
        apply(true);                                   // controls inside the result (TDEE goal and pace)
        var card = results && results.querySelector(".bm-save");
        if (resuming) { resuming = false; settleGoal(); }
        if (card && !results.hidden) {
          if (window.Bloom && window.Bloom.finishCount) window.Bloom.finishCount();
          card.scrollIntoView({ block: "center" });
        }
      }, 120);
    } catch (e) { pendingResume = null; }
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

  // ---------- body weight from the weight tracker (members beta) ----------
  // On a calculator that asks for the person's own body weight, a signed-in member's empty field starts at their
  // latest logged weigh-in (by date; never the trend or the goal), in the units the calculator shows. It is only a
  // starting value: it never replaces anything typed or restored (also while the account is still loading), it's
  // read-only (nothing here writes to the log), and it leaves with the account: signing out or switching accounts
  // clears it while it's still the untouched weigh-in. Weights lifted (1RM, the strength standards lifts) are never filled.
  var BODY_WEIGHT = { tdee: "weight", protein: "weight", creatine: "weight", diet_length: "weight", muscle_gain: "weight",
    strength_standards: "bw", vo2_max: "weight" };
  var LB_PER_KG = 2.2046226218;                          // as the weight tracker converts (profile-common.js)
  var bw = { touched: false, filled: null, seq: 0, setting: false };
  function bwField() { var id = calculator && BODY_WEIGHT[calculator]; return id ? document.getElementById(id) : null; }
  function bwUnit() { var g = document.querySelector('.seg[data-name="units"]'); return g && g.dataset.value === "metric" ? "kg" : "lb"; }
  function bwText(e, unit) {
    var w = e.unit === unit ? e.weight : unit === "kg" ? e.weight / LB_PER_KG : e.weight * LB_PER_KG;
    return String(Math.round(w * 10) / 10);
  }
  function bwSet(el, v) {                                // through the page's own listeners, like a restored value
    bw.setting = true;
    try { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
    finally { bw.setting = false; }
  }
  function bwHeld(el) { return !!bw.filled && !bw.touched && el.value === bw.filled.value; }   // still exactly the weigh-in
  function fillWeight(uid) {
    var seq = ++bw.seq;
    if (!BETA || !bwField() || bw.touched) return;
    client().then(function (c) {
      return c.from("weight_log").select("weight, unit, logged_on").eq("user_id", uid).order("logged_on", { ascending: false }).limit(1);
    }).then(function (r) {
      if (seq !== bw.seq || !user || user.id !== uid || memberState !== "member") return;   // another account by now
      var e = r && !r.error && r.data && r.data[0], el = bwField(), results = document.getElementById("results");
      if (!e || !(+e.weight > 0) || (e.unit !== "lb" && e.unit !== "kg") || !el) return;
      if (bw.touched || el.value !== "" || document.activeElement === el || resumedCid || (results && !results.hidden)) return;
      var entry = { weight: +e.weight, unit: e.unit }, v = bwText(entry, bwUnit());
      bwSet(el, v);
      bw.filled = { value: v, entry: entry, uid: uid };
    }).catch(function () {});
  }
  function leaveWeight() {
    bw.seq++;                                            // a weigh-in still on its way is dropped
    var el = bwField();
    if (el && bwHeld(el)) bwSet(el, "");
    bw.filled = null;
  }
  if (calculator && BODY_WEIGHT[calculator]) {
    ["input", "change"].forEach(function (t) {
      document.addEventListener(t, function (e) { if (!bw.setting && e.target === bwField()) bw.touched = true; }, true);
    });
    document.addEventListener("click", function (e) {    // lb <-> kg: the untouched weigh-in follows (after the page's own switch)
      var b = e.target.closest && e.target.closest('.seg[data-name="units"] button'), el = bwField();
      if (!b || !el || !bwHeld(el)) return;
      var v = bwText(bw.filled.entry, bwUnit());
      if (v !== el.value) bwSet(el, v);
      bw.filled.value = v;
    });
    // Leaving the page, the browser keeps no copy of the weigh-in (Back can restore form fields, or the whole page,
    // after a sign-out elsewhere). The same page back from memory gets it again only for the same account.
    addEventListener("pagehide", function () {
      var el = bwField();
      if (el && bwHeld(el)) { el.value = ""; bw.away = true; }
    });
    addEventListener("pageshow", function (e) {
      var el = bwField(), back = bw.away;
      bw.away = false;
      if (!back || !el || !bw.filled) return;
      var uid = null;
      try { uid = JSON.parse(get(TOKEN_KEY) || "null").user.id; } catch (x) {}
      if (e.persisted && el.value === "" && uid === bw.filled.uid) el.value = bw.filled.value;
      else bw.filled = null;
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
  function signInFailed(msg) { window.BMReport && window.BMReport("auth_oauth", { stage: "exchange" }); signingIn = false; toast(msg); refreshCards(); emit("bm:auth-change", {}); }
  if (oauth && oauth.code) {
    client().then(function (c) { return c.auth.exchangeCodeForSession(oauth.code); }).then(function (r) {
      if (r.error) signInFailed("Sign-in didn't finish." + keptNote());
    }).catch(function () { signInFailed("Sign-in didn't finish." + keptNote()); });
  } else if (oauth && oauth.error) {
    window.BMReport && window.BMReport("auth_oauth", { stage: "provider" });
    toast("Sign-in was cancelled." + keptNote());
  }
  // The calculator page's own script runs after this file may have loaded, so wait for it before refilling the form.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(resumePlace, 0); });
  else setTimeout(resumePlace, 0);
  if (get(TOKEN_KEY)) client().catch(function () { authKnown = true; renderAccount(); emit("bm:auth-change", {}); });
  if (document.body) renderAccount(); else document.addEventListener("DOMContentLoaded", renderAccount);

  // ---------- signing out, and what this browser keeps afterwards ----------
  // signOutSafely(opts): Habits' own before-sign-out step (its push device), then every A.beforeSignOut(fn) hook in
  // order (a hook resolving {cancel: true} stops here: nothing changes). Then this device's session only (scope
  // 'local'); if Supabase can't be reached, the session is removed from this browser anyway. Then everything of this
  // account in this browser (clearUserLocal, clearHabitsLocal). Signed-out weigh-ins kept on this device
  // (bm.weighins, bm.weightSettings) stay. {skipHooks: true}: after deleting the account, when there is nothing to ask.
  // Resolves {ok} (true once no session is left in this browser) or {ok: false, cancelled: true}.
  var signOutHooks = [];
  function beforeSignOut(fn) { if (typeof fn === "function") signOutHooks.push(fn); }
  function clearUserLocal(uid) {
    if (uid) {
      var q = queue(), keep = q.filter(function (x) { return x.owner !== uid; });
      if (keep.length !== q.length) { if (keep.length) set(QUEUE_KEY, JSON.stringify(keep)); else del(QUEUE_KEY); }
      del("bm.unblockAt." + uid);
    }
    del(RESUME_KEY); del(DEL_KEY);
    del(TOKEN_KEY); del(TOKEN_KEY + "-code-verifier");
  }
  // Habits keeps a draft, the last view, its push installation and a "may use Habits" note per account: none of it
  // stays after sign-out or deletion, on any page, and this browser's push subscription for Habits ends.
  function clearHabitsLocal() {
    [localStorage, sessionStorage].forEach(function (st) {
      try {
        for (var i = st.length - 1; i >= 0; i--) {
          var k = st.key(i);
          if (k && (st === localStorage ? k.indexOf("bm.habits") === 0 : k.indexOf("bm.habitsOk.") === 0)) st.removeItem(k);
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
          if (err && window.BMReport) { try { window.BMReport("signout", { step: "fallback", status: err.status || 0 }); } catch (e) {} }
          leaveWeight();
          clearUserLocal(uid);
          clearHabitsLocal();
          var was = user; user = null;
          if (was) { emit("bm:signed-out", {}); emit("bm:auth-change", {}); renderAccount(); refreshCards(); }
          return { ok: !get(TOKEN_KEY) };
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
    firstName: function () {                             // from Google; the default display name on the profile
      var m = (user && user.user_metadata) || {};
      var n = m.given_name || (m.full_name || m.name || "").split(" ")[0] || "";
      return String(n).slice(0, 40);
    },
    client: client,
    supabaseUrl: SUPABASE_URL,                           // the project this page talks to (photos upload to Storage with fetch)
    publishableKey: SUPABASE_KEY,                        // public by design, like the constant above
    signInHTML: signInHTML,
    signIn: googleSignIn,
    copyLink: copyLink,
    toast: toast,
    signOut: signOutSafely,                              // {skipHooks} only after deleting the account; resolves {ok} or {cancelled}
    signOutSafely: signOutSafely,
    beforeSignOut: beforeSignOut,
    clearUserLocal: clearUserLocal,
    clearHabitsLocal: clearHabitsLocal,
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
    queue: queue,
    calculator: calculator,
    // health-data consent (see "health-data consent" above)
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
