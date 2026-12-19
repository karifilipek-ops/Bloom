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
    if (user) signingIn = false;
    if (was && (!user || user.id !== was.id)) leaveWeight();   // their weigh-in never stays for the next person
    if (user && (!was || was.id !== user.id)) {
      emit("bm:signed-in", { id: user.id });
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
          if (fresh || unblockDue(signedAs)) { set(UNBLOCK_KEY + signedAs, String(Date.now())); clearBlocked(signedAs, "all"); }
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
    weighinUpload = client().then(function (c) {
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
    }).catch(function (e) { weighinUpload = null; throw e; });   // the browser copy stays; the Weight tab says so
    return weighinUpload;
  }

  // A Supabase result's error with its HTTP status attached (BMErrors.withStatus where sb-errors.js is on the page;
  // calculator pages don't load it, so the same rule inline), so reports and BMErrors.kind can see the status.
  function withStatus(r) {
    if (window.BMErrors && window.BMErrors.withStatus) return window.BMErrors.withStatus(r);
    var e = r && r.error;
    if (!e || typeof e !== "object" || r.status == null || e.status != null) return e;
    try { e.status = r.status; } catch (x) { e = Object.assign({}, e, { status: r.status }); }
    return e;
  }

  // ---------- uploading saved results ----------
  var uploading = null, failed = {};
  function upload(extra) {
    // Upload everything queued on this device (plus `extra`, a result saved just now). Idempotent: each result has
    // a client_id, and the database ignores one it already has, so a retry or a second tab can't make duplicates.
    if (uploading) return uploading.then(function () { return upload(extra); });
    var q = queue().filter(function (r) { return !r.blocked && (!r.owner || (user && r.owner === user.id)); });
    var seen = {}, rows = (extra ? [extra] : []).concat(q).filter(function (r) { if (!r || !r.client_id || seen[r.client_id] || !NAME_OK.test(r.calculator || "")) return false; seen[r.client_id] = 1; return true; });   // one row per save
    if (!rows.length || !user) return Promise.resolve({ saved: 0 });
    var uid = user.id;
    function put(c, list) {
      var body = list.map(function (r) {
        return { user_id: uid, calculator: r.calculator, inputs: r.inputs || {}, results: r.results || {},
                 client_id: r.client_id, calculated_at: r.calculated_at || new Date().toISOString() };
      });
      return c.from("saved_results").upsert(body, { onConflict: "user_id,client_id", ignoreDuplicates: true }).then(function (r) {
        if (r.error) throw withStatus(r);
      });
    }
    // The database refuses a batch whole at the saved-results cap, so after such a refusal the rows go one at a time
    // (in order) until one is refused: the ones that went in leave the queue, the rest are held back as before.
    // Resolves { ok: rows saved, err, rest: rows not saved }.
    uploading = client().then(function (c) {
      return put(c, rows).then(function () { return { ok: rows, err: null, rest: [] }; }, function (err) {
        if (rows.length < 2 || refusal(err) !== "limit") return { ok: [], err: err, rest: rows };
        var ok = [];
        function next(i) {
          if (i >= rows.length) return { ok: ok, err: null, rest: [] };
          return put(c, [rows[i]]).then(function () { ok.push(rows[i]); return next(i + 1); },
            function (e) { return { ok: ok, err: e, rest: rows.slice(i) }; });
        }
        return next(0);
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
      var why = refusal(err);                            // a refusal the queue holds back (limit, consent) is not an error
      if (!why) {
        window.BMReport && window.BMReport("saved_results_upload", { stage: "upload", status: err && err.status, code: err && err.code });
        rest.forEach(function (id) { failed[id] = true; });
      }
      setTimeout(refreshCards, 0);
      // Keep the local copy. Nothing is lost; the next sign-in or page load tries again.
      if (extra && rest.indexOf(extra.client_id) >= 0 && queue().every(function (x) { return x.client_id !== extra.client_id; })) enqueue(extra);
      if (why) block(rest, why, uid, extra && rest.indexOf(extra.client_id) >= 0 ? extra : null);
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
  function enqueue(row) {
    if (user && !row.owner) row = Object.assign({}, row, { owner: user.id });
    var q = queue().filter(function (x) { return x.client_id !== row.client_id; });
    q.push(row);
    if (q.length > MAX_QUEUE) { q = q.slice(q.length - MAX_QUEUE); toast(SAVE_COPY.overflow); }   // keep the newest, and say so
    return set(QUEUE_KEY, JSON.stringify(q));
  }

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
    if (why === "consent") { askConsent(); return; }
    var onCard = extra && cards.some(function (c) { return c.isConnected && c.dataset.cid === extra.client_id; });
    if (!limitSaid && !onCard) toast(SAVE_COPY.limit); // once per page; a card says it in place
    limitSaid = true;
  }
  function blockedOf(cid) { var r = queue().filter(function (x) { return x.client_id === cid; })[0]; return r && r.blocked || null; }
  // X6's health consent sheet (BMAuth.healthConsent), at most once per page unless asked again from a button.
  function askConsent(again) {
    var A = window.BMAuth;
    refreshCards();
    if (!A || typeof A.healthConsent !== "function" || (consentAsked && !again)) return Promise.resolve(false);
    consentAsked = true;
    return Promise.resolve().then(function () { return A.healthConsent(); }).then(function (ok) {
      if (ok) return unblockQueue("consent").then(function () { return true; });
      refreshCards(); return false;
    }, function () { return false; });
  }
  document.addEventListener("bm:consent-given", function () { unblockQueue("consent"); });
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
    if (!user || HABITS) return Promise.resolve({ saved: 0 });
    if (!clearBlocked(user.id, reason || "all")) return Promise.resolve({ saved: 0 });
    refreshCards();
    return upload().catch(function () { return { saved: 0 }; });
  }
  function unblockDue(uid) {                           // the once-a-day retry (space freed or consent given elsewhere)
    if (!queue().some(function (x) { return x.blocked && x.owner === uid; })) return false;
    var at = +get(UNBLOCK_KEY + uid) || 0, now = Date.now();
    if (now - at < UNBLOCK_EVERY && at < now + UNBLOCK_EVERY) return false;
    set(UNBLOCK_KEY + uid, String(now));
    return true;
  }
  function blockedCounts() {                           // for History: this account's blocked saves on this device
    var out = { limit: 0, consent: 0 };
    if (user) queue().forEach(function (x) { if (x.blocked && x.owner === user.id && out[x.blocked] != null) out[x.blocked]++; });
    return out;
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
        if (b.dataset.act === "consent") askConsent(true);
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
  // The sign-in sheet after Save while signed out. The result waits in bm.saveQueue. Closing the sheet drops it only
  // before sign-in started ('Maybe later', X or Escape at the email step); once a code was sent, closing keeps it
  // queued and the card says how to finish; after a verified code the sheet closes itself and the upload runs.
  function saveSheet(card, row) {
    var w = words(), M = window.BMMembers;
    var body = '<div class="bm-chip"><img src="/assets/icons/' + ICONS[calculator] + '.png" alt=""><span>' + esc(chipValue(card)) + "</span><small>" + esc(w[2]) + "</small></div>" +
      '<p class="mb-body">Calculators are always free. Sign in to keep this ' + (calculator === "tdee" || calculator === "protein" ? "goal" : "result") + ' on all your devices.</p>' +
      '<div class="bm-si-host"></div>' +
      '<div class="bm-sheetfoot"><a class="mb-link" href="/privacy/">Privacy</a><button type="button" class="mb-link" data-act="later">Maybe later</button></div>';
    var signed = null, verified = false, si = null;
    var sh = M.sheet(body, { title: w[1], returnFocus: function () {   // the card was redrawn: back to its Save button
      if (!card.isConnected) return;
      var b = card.querySelector(".bm-savebtn:not([disabled])");
      if (b) { b.focus({ preventScroll: true }); return; }
      if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");   // no Save button now (saving, signed in): the card itself
      card.focus({ preventScroll: true });
    }, onClose: function () {
      if (si) { si.destroy(); si = null; }
      if (verified || signed === "google") return;         // signed in, or on the way to Google: keep the pending save
      if (em.step === 2 && !user) {                        // a code is on its way (from here or the menu): keep it, say how to finish
        card._finish = true; card.dataset.state = "local"; drawCard(card); return;
      }
      var left = queue().filter(function (x) { return x.client_id !== row.client_id; });   // cancelled: nothing pending, back to the result
      if (left.length) set(QUEUE_KEY, JSON.stringify(left)); else del(QUEUE_KEY);
      card.dataset.state = "idle"; drawCard(card);
    } });
    si = mountSignIn(sh.el.querySelector(".bm-si-host"), { context: "save",
      onStart: function (how) { signed = how; },
      onDone: function () { verified = true; card._finish = false; card.dataset.state = "saving"; drawCard(card); sh.close(); } });
    // 'Maybe later' and X ignore taps for the same moments after opening as the backdrop (a fast second tap of the
    // Save button can land on them and would cancel the save)
    var openedAt = performance.now(), guardMs = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? 300 : 650;
    sh.el.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-act=later], [data-mb=close]");
      if (t && performance.now() - openedAt < guardMs) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return;
      if (b.dataset.act === "later") sh.close();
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
    else if (st === "saving" && failed[cid]) st = card.dataset.state = "error";
    else if (st === "saving" && !user && !signingIn) st = card.dataset.state = "local";   // sign-in didn't happen: offer it again
    var html, bq = done[cid] ? null : blockedOf(cid);
    if (bq) { card.dataset.state = bq; card.innerHTML = '<div class="bm-save-k">Kept on this device</div><p>' + esc(SAVE_COPY[bq]) + "</p>"; return; }
    if (st === "limit" || st === "consent") st = card.dataset.state = done[cid] ? "saved" : "saving";
    if (st === "saved") {
      html = '<div class="bm-save-k">Saved &#10003;</div><p>This result is in your profile.</p>' +
        '<div class="bm-save-row"><a class="btn bm-btn" href="/profile/">View your profile &#9656;</a></div>';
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
        '<div class="bm-save-row"><button type="button" class="btn bm-btn" data-act="save">Save &#9656;</button></div>';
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
    else if (st === "limit") html = '<p class="bm-save-free">' + esc(SAVE_COPY.limit) + '</p><a class="mb-btn bm-savebtn mb-ghost" href="/profile/?view=results">Open History</a>';
    else if (st === "consent") html = '<p class="bm-save-free">' + esc(SAVE_COPY.consent) + "</p>" + (window.BMAuth && typeof window.BMAuth.healthConsent === "function" ? btn("Give your OK", "consent").replace(BOOKMARK, "") : "");
    else if (st === "error") html = '<p class="bm-save-k">Couldn&rsquo;t save just now</p><p class="bm-save-free">' + (queue().some(function (x) { return x.client_id === cid; }) ? "It&rsquo;s kept on this device and will upload next time." : "Nothing was saved. Check your connection and try again.") + "</p>" + btn("Try again", "save");
    else if (st === "nolocal" || st === "local") html = btn(w[0], "save") + '<p class="bm-save-free">' + (card._finish ? "Finish signing in to save this result." : "Sign in to finish saving. It&rsquo;s free.") + "</p>";
    else html = btn(w[0], "save") + (user ? "" : '<p class="bm-save-free">Free with a Bodymath account</p>');
    card.innerHTML = html;
  }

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
        done[row.client_id] = true; card.dataset.state = "saved";
        if (GOAL_CARD) card.dataset.key = rowKey(row);
        if (card.dataset.replaces) { var old = card.dataset.replaces; delete card.dataset.replaces; removeSaved(old); toast("Calorie goal updated."); }
        drawCard(card);
      },
        function () { card.dataset.state = blockedOf(row.client_id) || "error"; drawCard(card); });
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
  // third parties: that statement must change before Google One Tap or any other third-party widget is added here.
  function googleSignIn() {
    if (IN_APP) return;
    rememberPlace();
    client().then(function (c) {
      return c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    }).then(function (r) { if (r && r.error) throw sbErr(r); }).catch(function (e) {
      if (e && e.load) report({ method: "google", step: "load", status: 0 });
      toast("Sign-in didn't start. Check your connection and try again.");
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
  var SI = {
    inApp: function () { return "Google sign-in doesn\u2019t work inside " + APP_NAME + "\u2019s browser. Sign in with your email instead: we\u2019ll send you a 6-digit code."; },
    badCode: "That code didn\u2019t work or has expired. Check it, or send a new one.",
    tooMany: "Too many tries. Wait a minute, then send a new code.",
    paused: "New sign-ups are paused right now. The calculators are still free, and your result is kept on this device.",
    network: "Couldn\u2019t reach Bodymath. Check your connection and try again.",
    other: "Sign-in didn\u2019t finish. Try again.",
    noEmail: "Enter your email address.",
    noCode: "Enter the 6-digit code from the email.",
    cancelled: "Sign-in was cancelled.",
    oauthOther: "Sign-in didn\u2019t finish. Try again, or sign in with your email."
  };
  var SEND_WAIT = 60000;                                  // Supabase's per-address wait between two codes
  var em = { step: 1, email: "", draft: "", code: "", open: IN_APP, busy: false, error: "", cool: {}, announce: "" };
  var mounts = [], siSeq = 0, siTick = 0;
  function report(d) { try { if (window.BMReport) window.BMReport("signin", d); } catch (e) {} }   // never the email or the code
  // The legal line's age and links come only from assets/js/legal.js (loaded here when the page doesn't have it).
  function legalReady() {
    if (window.BMLegal || document.querySelector('script[data-bm-legal]')) return;
    var s = document.createElement("script");
    s.src = "/assets/js/legal.js"; s.async = true; s.setAttribute("data-bm-legal", "1");
    s.onload = function () { mounts.forEach(siRender); };
    document.head.appendChild(s);
  }
  function legalHTML() {
    var L = window.BMLegal;
    if (!L) return "";
    return '<p class="bm-legal">By continuing you confirm you&rsquo;re ' + esc(L.MIN_AGE) + ' or older and agree to <span class="bm-legal-links">the <a href="' + esc(L.TERMS_URL) +
      '">Terms</a> and <a href="' + esc(L.PRIVACY_URL) + '">Privacy Policy</a>.</span></p>';
  }
  function emailCode(email) {
    return client().then(function (c) { return c.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true } }); })
      .then(function (r) { if (r && r.error) throw sbErr(r); return r && r.data; });
  }
  function verifyCode(email, code) {
    return client().then(function (c) { return c.auth.verifyOtp({ email: email, token: code, type: "email" }); })
      .then(function (r) { if (r && r.error) throw sbErr(r); return r && r.data; });
  }
  // OTP errors -> copy. Supabase answers disabled sign-ups with 422 signup_disabled / otp_disabled or the message
  // "Signups not allowed for otp". Failures that aren't the person's (429, 5xx, network, the library not loading) are reported.
  function otpError(e, step) {
    var st = +(e && e.status) || 0, code = String(e && (e.code || e.error_code) || ""), msg = String(e && (e.message || e.msg) || "");
    var kind = null;
    try { kind = window.BMErrors && window.BMErrors.kind ? window.BMErrors.kind(e) : null; } catch (x) {}
    if ((st === 422 && (code === "signup_disabled" || code === "otp_disabled")) || /signups? not allowed/i.test(msg)) return SI.paused;
    var rep = function () { report({ method: "email", step: step === "verify" ? "otp_verify" : "otp_send", status: st }); };
    if (st === 429 || /rate_limit/.test(code)) { rep(); return SI.tooMany; }
    if (!st || (e && e.load) || kind === "offline") { rep(); return SI.network; }
    if (st >= 500) { rep(); return SI.other; }
    if (step === "verify") return SI.badCode;            // otp_expired, an invalid code: the person's, not reported
    return SI.other;
  }
  function coolLeft(email) { var t = em.cool[String(email || "").trim().toLowerCase()]; return t ? Math.max(0, t - Date.now()) : 0; }
  function mmss(ms) { var s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function siHTML(m) {
    var id = "bm-si-" + m.id, h = "", open = IN_APP || em.open || em.step === 2;
    if (IN_APP && em.step === 1) h += '<p class="bm-si-note">' + esc(SI.inApp()) + "</p>";   // at step 2 the code is what matters
    else if (m.o.note) h += '<p class="bm-si-note">' + esc(m.o.note) + "</p>";
    if (!IN_APP) h += '<button type="button" class="bm-google' + (m.o.context === "save" ? " bm-google-wide" : "") + '" data-si="google">' + G_LOGO + "<span>Continue with Google</span></button>" +
      '<button type="button" class="bm-si-alt" data-si="open" aria-expanded="' + open + '" aria-controls="' + id + '-f">Continue with email</button>';
    if (open) {
      var err = em.error ? ' aria-invalid="true"' : "";
      h += '<div class="bm-si-form" id="' + id + '-f" role="group" aria-label="Sign in with email">';
      if (em.step === 1) {
        h += '<label class="bm-si-label" for="' + id + '-e">Email</label>' +
          '<input class="bm-si-input" id="' + id + '-e" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" enterkeyhint="send" required aria-describedby="' + id + '-err"' + err + ' value="' + esc(em.draft) + '">' +
          '<p class="bm-si-err" id="' + id + '-err" role="alert">' + esc(em.error) + "</p>" +
          '<button type="button" class="bm-si-go" data-si="send"' + (em.busy ? ' aria-disabled="true"' : "") + ">Send code</button>";
      } else {
        h += '<p class="bm-si-sent">We sent a 6-digit code to <b>' + esc(em.email) + "</b>.</p>" +
          '<label class="bm-si-label" for="' + id + '-c">Code</label>' +
          '<input class="bm-si-input bm-si-code" id="' + id + '-c" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" enterkeyhint="go" required aria-describedby="' + id + '-err"' + err + ' value="' + esc(em.code) + '">' +
          '<p class="bm-si-err" id="' + id + '-err" role="alert">' + esc(em.error) + "</p>" +
          '<button type="button" class="bm-si-go" data-si="verify"' + (em.busy ? ' aria-disabled="true"' : "") + ">" + (em.busy ? "Checking&hellip;" : "Verify") + "</button>" +
          '<div class="bm-si-more"><button type="button" class="bm-si-link" data-si="change">Use a different email</button>' +
          '<button type="button" class="bm-si-link" data-si="resend">Send a new code</button></div>';
      }
      h += "</div>";
    }
    if (IN_APP) h += '<p class="bm-si-copy"><button type="button" class="bm-si-link" data-si="copy">Copy link</button></p>';
    return h + legalHTML();
  }
  // the send buttons' wait, updated in place every second (no redraw, so typing and focus are never disturbed)
  function siTimers() {
    mounts.forEach(function (m) {
      var go = m.body.querySelector('[data-si="send"]'), rs = m.body.querySelector('[data-si="resend"]'), left;
      if (go) { left = coolLeft(em.draft); go.disabled = left > 0; go.innerHTML = em.busy ? "Sending&hellip;" : left ? "Send code (" + mmss(left) + ")" : "Send code"; }
      if (rs) { left = coolLeft(em.email); rs.disabled = left > 0 || em.busy; rs.textContent = left ? "Send a new code (" + mmss(left) + ")" : "Send a new code"; }
    });
    var now = Date.now(), any = mounts.length && Object.keys(em.cool).some(function (k) { return em.cool[k] > now; });
    if (any && !siTick) siTick = setInterval(siTimers, 1000);
    if (!any && siTick) { clearInterval(siTick); siTick = 0; }
  }
  function siRender(m) {
    var a = document.activeElement, key = null, sel = null;
    if (a && m.body.contains(a)) { key = a.getAttribute("data-si") || a.name || null; try { sel = [a.selectionStart, a.selectionEnd]; } catch (e) {} }
    m.body.innerHTML = siHTML(m);
    siTimers();
    var want = m.focus || key; m.focus = null;
    if (!want) return;
    var t = m.body.querySelector('[data-si="' + want + '"], [name="' + want + '"]');
    if (!t || t.disabled) t = m.body.querySelector(".bm-si-input");
    if (!t) return;
    t.focus({ preventScroll: true });
    if (sel && t === m.body.querySelector('[name="' + key + '"]') && sel[0] != null) try { t.setSelectionRange(sel[0], sel[1]); } catch (e) {}
  }
  function siAll() {
    mounts = mounts.filter(function (m) { return m.root.isConnected; });
    mounts.forEach(siRender);
    if (em.announce) { var say = em.announce; em.announce = ""; mounts.forEach(function (m) { m.status.textContent = say; }); }
  }
  function siSend(m, email) {
    email = String(email || "").trim();
    if (em.busy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { em.error = SI.noEmail; m.focus = "email"; siAll(); return; }
    if (coolLeft(email) > 0) return;
    em.busy = true; em.error = ""; siAll();
    emailCode(email).then(function () {
      em.busy = false; em.step = 2; em.email = email; em.code = ""; em.cool[email.toLowerCase()] = Date.now() + SEND_WAIT;
      em.announce = "Code sent. Enter the 6-digit code from the email.";
      m.focus = "code"; siAll();
      if (m.o.onStart) m.o.onStart("email");
    }, function (e) {
      em.busy = false; em.error = otpError(e, "send");
      if (+(e && e.status) > 0) em.cool[email.toLowerCase()] = Date.now() + SEND_WAIT;   // the server saw it: its per-address wait applies
      siAll();
    });
  }
  function siVerify(m) {
    var code = String(em.code || "").replace(/\D/g, "");
    if (em.busy) return;
    if (code.length < 6) { em.error = SI.noCode; m.focus = "code"; siAll(); return; }
    em.busy = true; em.error = ""; siAll();
    verifyCode(em.email, code).then(function () {
      if (!user) signingIn = true;                        // the session is saved; onAuth picks it up in a moment
      em.busy = false; em.step = 1; em.email = ""; em.code = ""; em.draft = ""; em.open = IN_APP; em.error = "";
      em.announce = "Signed in.";
      siAll();
      if (m.o.onDone) m.o.onDone();
    }, function (e) {
      em.busy = false; em.error = otpError(e, "verify"); m.focus = "code"; siAll();
    });
  }
  function mountSignIn(container, o) {
    var m = { id: ++siSeq, o: o || {}, root: el("div", "bm-signin ph-no-capture"), focus: null };
    m.root.setAttribute("data-context", m.o.context || "panel");
    m.body = el("div", "bm-si-body"); m.status = el("p", "sr-only"); m.status.setAttribute("role", "status");
    m.root.appendChild(m.body); m.root.appendChild(m.status);
    container.appendChild(m.root);
    m.root.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-si]");
      if (!b || b.tagName !== "BUTTON" || b.disabled) return;
      e.preventDefault();                                 // a card's component sits inside the calculator form
      var act = b.getAttribute("data-si");
      if (b.getAttribute("aria-disabled") === "true") return;
      if (act === "google") { if (m.o.onStart) m.o.onStart("google"); googleSignIn(); }
      if (act === "open") { em.open = !em.open || IN_APP; if (em.step === 2) em.open = true; m.focus = em.open ? "email" : "open"; siAll(); }
      if (act === "send") siSend(m, em.draft);
      if (act === "verify") siVerify(m);
      if (act === "resend") { m.focus = "code"; siSend(m, em.email); }
      if (act === "change") { em.step = 1; em.draft = em.email; em.code = ""; em.error = ""; m.focus = "email"; siAll(); }
      if (act === "copy") copyLink(b);
    });
    m.root.addEventListener("input", function (e) {
      var t = e.target;
      if (t.name === "email") em.draft = t.value;
      else if (t.name === "code") { var d = t.value.replace(/\D/g, "").slice(0, 10); if (d !== t.value) t.value = d; em.code = d; }
      else return;
      if (em.error) { em.error = ""; mounts.forEach(function (x) { var p = x.body.querySelector(".bm-si-err"); if (p) p.textContent = ""; var i = x.body.querySelector(".bm-si-input"); if (i) i.removeAttribute("aria-invalid"); }); }
      siTimers();
    });
    m.root.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || !e.target.name) return;
      e.preventDefault();                                 // never submits the page's own form
      if (e.target.name === "email") siSend(m, em.draft);
      if (e.target.name === "code") siVerify(m);
    });
    mounts.push(m);
    legalReady();
    siRender(m);
    return { el: m.root, destroy: function () { mounts = mounts.filter(function (x) { return x !== m; }); if (m.root.parentNode) m.root.parentNode.removeChild(m.root); siTimers(); } };
  }

  // ---------- top right: "sign in" when signed out, their initial when signed in ----------
  // Redrawn only when the signed-in account actually changes, so an auth event never resets the open menu.
  var acct = null, authKnown = !get(TOKEN_KEY), acctShown = null, acctSignIn = null;   // with a stored session, wait to hear if it's still valid
  function renderAccount() {
    if (!authKnown) return;
    if (!acct) {
      acct = el("div", "bm-acct ph-no-capture");
      acct.innerHTML = '<button type="button" class="bm-acct-btn" aria-expanded="false" aria-controls="bm-acct-menu"></button><div class="bm-acct-menu" id="bm-acct-menu" hidden></div>';
      document.body.appendChild(acct);
      var btn = acct.querySelector(".bm-acct-btn"), menu = acct.querySelector(".bm-acct-menu");
      acct.open = function (on) { menu.hidden = !on; btn.setAttribute("aria-expanded", on ? "true" : "false"); };
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (menu.hidden && !user && !IN_APP) client().catch(function () {});   // warm up so the Google button is instant
        acct.open(menu.hidden);
      });
      // a click outside closes it (by the event's path: a control inside may have been redrawn by then)
      document.addEventListener("click", function (e) { if (acct && (e.composedPath ? e.composedPath() : [e.target]).indexOf(acct) < 0 && !acct.contains(e.target)) acct.open(false); });
      // Escape closes it and gives focus back to the button, only when it was open
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && acct && !menu.hidden) { acct.open(false); btn.focus(); } });
      // focus moving to something else on the page closes it; switching apps (blur, a hidden tab) never does,
      // so the code screen is still there after fetching the code from Mail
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
    if (acctSignIn) { acctSignIn.destroy(); acctSignIn = null; }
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
      menu.innerHTML = "";
      acctSignIn = mountSignIn(menu, { context: "menu", note: HABITS ? "Sign in to use Habits." : "Sign in to see and save results to your profile." });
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
  var BW_MAX_AGE_DAYS = 30;   // D34 default
  function bwDays(iso) { return (Date.parse(localToday()) - Date.parse(iso)) / 864e5; }   // both UTC midnight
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
      if (!(bwDays(e.logged_on) <= BW_MAX_AGE_DAYS)) return;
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
    return Promise.race([upload().catch(function () {}), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {
      var n = mine();
      return n ? confirmSignOut(n) : null;
    });
  });
  function confirmSignOut(n) {
    var msg = (n === 1 ? "1 result hasn\u2019t" : n + " results haven\u2019t") + " reached your profile yet. Signing out removes " + (n === 1 ? "it" : "them") + " from this device.";
    var M = window.BMMembers;
    if (!M || !M.sheet) return window.confirm(msg) ? null : { cancel: true };
    return new Promise(function (res) {
      var out = false;
      var sh = M.sheet('<p class="mb-body">' + esc(msg) + '</p><button type="button" class="mb-btn" data-act="stay">Stay signed in</button>' +
        '<p class="mb-center"><button type="button" class="mb-link mb-danger" data-act="out-anyway">Sign out anyway</button></p>',
        { title: "Sign out?", cls: "bm-outsheet", onClose: function () { res(out ? null : { cancel: true }); } });
      sh.el.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button[data-act]"); if (!b) return;
        out = b.dataset.act === "out-anyway"; sh.close();
      });
    });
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
          // the session first: only once it is gone from this browser is anything else of the account cleared
          del(TOKEN_KEY); del(TOKEN_KEY + "-code-verifier");
          if (get(TOKEN_KEY)) return { ok: false };      // the session is still in this browser: still signed in, and said so; nothing cleared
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
    copyLink: copyLink,
    toast: toast,
    signOut: signOutSafely,                              // {skipHooks} only after deleting the account; resolves {ok} or {cancelled}
    signOutSafely: signOutSafely,
    beforeSignOut: beforeSignOut,
    clearUserLocal: clearUserLocal,
    clearHabitsLocal: clearHabitsLocal,
    unblockQueue: unblockQueue,                          // retry saves held back by the cap or for consent (see its comment)
    blocked: blockedCounts,                              // { limit, consent }: this account's held-back saves on this device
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
    calculator: calculator
  };
  emit("bm:auth-ready", {});
})();
