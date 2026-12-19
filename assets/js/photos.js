// Progress photos (/progress-photos/). TEST SITE ONLY: needs the staging database's progress_photo_sessions,
// progress_photos and the private "progress-photos" Storage bucket (supabase/migrations/20261220000400_progress_photos_measurements.sql).
//   - one dated session holds optional Front / Side / Back photos; nothing else is required to save photos
//   - a large portrait viewer, an angle selector, the date with the trend weight from the existing weight tracker
//     (or that day's scale weight) and any measurements from that exact date, and a timeline of saved sessions
//   - Compare: two dates, the same angle, in one frame with a draggable divider
//   - photos are private (owner-only rows and files, short-lived signed links), kept as taken; position, size and
//     rotation adjustments are saved as numbers and applied when shown
//   - a photo is saved in one step: its two files go to Storage first, then save_progress_photo writes the date and
//     the photo row in one transaction (a date never exists without a photo)
// The camera (photo-camera.js) and the silhouette maker (photo-silhouette.js) load only when used.
(function () {
  // ---------- what a failed save says (F2, with the F5 limit copy); window.BMPhotos.userMessage for unit tests ----------
  var COPY = {
    offline: "You’re offline. Check your connection and retry.",
    tooLarge: "This photo is too large to save.",
    sessionLimit: function (n) { return "You’ve reached the limit of " + Number(n || 1100).toLocaleString("en-US") + " photo dates. Delete some older dates to add new ones."; },
    storageFull: "Your photo storage is full. Delete some photos to add new ones.",
    futureDate: "Pick a date up to today.",
    exists: function (angle, date) { return "A " + angle + " photo for " + date + " is already saved (maybe from another device). Tick Replace to swap it."; },
    account: "Your account can’t save photos right now. Try again later.",
    timeout: "This is taking too long. Check your connection and retry.",
    fail: "Couldn’t save this photo. Try again.",
    pickTooLarge: "This file is too large to use (over 40 MB).",
    heic: "This browser can’t open HEIC photos. On iPhone, choose the photo from Photos in Safari (it’s converted automatically), or save it as a JPEG first.",
    notPhoto: "This file couldn’t be opened as a photo. Use a JPEG or PNG.",
    prepare: "This photo couldn’t be prepared on this device. Close other apps and try again, or use a smaller photo.",
    tooMany: function (n) { return "You picked " + n + " photos. Only the first 3 were added: one front, one side and one back per date."; },
    pickNote: "JPEG or PNG from your camera roll. On iPhone, HEIC photos are converted automatically.",
    checking: "Checking whether it saved…",
    stop: "Stop uploading? The photo being saved now will be cancelled.",
    zipDone: function (n) { return n === 1 ? "Your zip with 1 photo is ready." : "Your zip with " + n + " photos is ready."; },
    zipFail: "Couldn’t prepare your photos. Check your connection and try again."
  };
  function shortDay(iso) {
    var p = String(iso || "").split("-");
    return p.length === 3 ? new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : String(iso || "");
  }
  function atLimit(u) {
    var l = u && u.limits; if (!l) return false;
    return (l.files != null && +u.files >= +l.files) || (l.bytes != null && +u.bytes >= +l.bytes);
  }
  // err: a thrown or returned error (supabase-js, Storage, or this file's own); ctx: { angle, date, storage (the
  // failure came from a Storage upload), member (from member_me: false = not in the beta), usage (photo_usage), limits }.
  // Returns the copy to show, or { action: "consent" } (open the photo consent sheet, then retry) or
  // { action: "invite" } (show the invite screen). Checked in this order; nothing shows raw server text.
  function userMessage(err, ctx) {
    err = err || {}; ctx = ctx || {};
    if (err.userMsg) return err.userMsg;                                   // this file's own (decode, prepare)
    var E = window.BMErrors, k = E ? E.kind(err) : "network", msg = String(err.message || "");
    var st = Number(err.status) || Number(err.statusCode) || 0;
    if (k === "offline") return COPY.offline;
    if (k === "consent") return { action: "consent" };
    if (err.hint === "photo_exists") return COPY.exists(String(ctx.angle || "").toLowerCase(), shortDay(ctx.date));
    if (st === 413 || /too large|exceeded the maximum/i.test(msg)) return COPY.tooLarge;
    if (err.hint === "photo_session_limit") return COPY.sessionLimit(ctx.usage && ctx.usage.limits && ctx.usage.limits.sessions);
    if (err.hint === "photo_storage_limit") return COPY.storageFull;
    if (err.hint === "photo_future_date") return COPY.futureDate;
    if (k === "auth" || /row-level security/i.test(msg)) {
      if (ctx.member === false) return { action: "invite" };
      if (ctx.storage && atLimit(ctx.usage)) return COPY.storageFull;      // a full account is refused by the same policy
      return COPY.account;
    }
    if (err.timeout) return COPY.timeout;
    return COPY.fail;
  }
  window.BMPhotos = Object.assign(window.BMPhotos || {}, { userMessage: userMessage, COPY: COPY });

  var root = document.getElementById("photos");
  if (!root) return;
  var P = window.BMProfile, B = window.BMBody, esc = P.esc, A = null;
  var BUCKET = "progress-photos", ANGLES = [["front", "Front"], ["side", "Side"], ["back", "Back"]], NAME = { front: "Front", side: "Side", back: "Back" };
  var ORDER = ["front", "side", "back"];
  var COLS = "id, session_id, angle, path, thumb_path, mask_path, width, height, adjust, source, captured_at, created_at";
  var MAX_PICK = 40 * 1024 * 1024, MAX_JPEG = 3.8 * 1024 * 1024;   // a picked file we try to open; a stored photo (bucket cap 4 MB)
  var S = { state: "loading", sessions: [], photos: [], ms: [], weights: [], wi: null, sel: null, angle: "front", mode: "view",
    cmp: { a: null, b: null, x: 50, active: "b" }, sheet: null, adjust: null, lastUser: null };
  var urls = {};                                    // path -> { url, exp }: short-lived signed links, this page only
  var inflight = [];                                // save attempts in progress (see attempt())

  // ---------- helpers ----------
  function today() { return P.todayISO(); }
  function day(d) { return P.day(B.parseDay(d)); }
  function rand() { return Math.random().toString(36).slice(2, 10); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = [].map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // A request on the way to saving a photo that has to answer within the attempt timeout, so a stalled phone network
  // never leaves a photo 'Saving…' or 'Checking whether it saved…' for good. run(signal) gets its own abort signal
  // (never the shared client's); past the time it's aborted and this rejects with e.timeout.
  function within(ms, run) {
    var ctrl = new AbortController(), timer = null;
    var late = new Promise(function (res, rej) { timer = setTimeout(function () { ctrl.abort(); var e = new Error("timeout"); e.timeout = true; rej(e); }, ms); });
    return Promise.race([Promise.resolve().then(function () { return run(ctrl.signal); }), late])
      .then(function (v) { clearTimeout(timer); return v; }, function (e) { clearTimeout(timer); throw e; });
  }
  function noop() {}
  function failed(r) { return window.BMErrors ? window.BMErrors.withStatus(r) : Object.assign(r.error, { status: r.status }); }
  function sessionById(id) { return S.sessions.filter(function (s) { return s.id === id; })[0] || null; }
  function sessionByDate(d) { return S.sessions.filter(function (s) { return s.taken_on === d; })[0] || null; }
  function photo(sid, angle) { return S.photos.filter(function (p) { return p.session_id === sid && p.angle === angle; })[0] || null; }
  function photosOf(sid) { return S.photos.filter(function (p) { return p.session_id === sid; }); }
  function sortSessions() { S.sessions.sort(function (a, b) { return a.taken_on < b.taken_on ? -1 : a.taken_on > b.taken_on ? 1 : 0; }); }
  function client() { return A.client(); }
  function bucket(c) { return c.storage.from(BUCKET); }

  // signed links for private files (cached until shortly before they expire)
  function signed(paths) {
    var now = Date.now(), need = paths.filter(function (p) { return p && !(urls[p] && urls[p].exp > now + 60000); });
    if (!need.length) return Promise.resolve();
    return client().then(function (c) { return bucket(c).createSignedUrls(need, 3600); }).then(function (r) {
      if (r.error) throw r.error;
      (r.data || []).forEach(function (x) { if (x.signedUrl) urls[x.path] = { url: x.signedUrl, exp: now + 3600 * 1000 }; });
    });
  }
  function url(p) { return p && urls[p] ? urls[p].url : ""; }

  // ---------- files to remove, kept until Storage confirms (the F8 retry queue) ----------
  // The page removes only (a) the paths save_progress_photo returned as replaced ('old'), the paths
  // delete_progress_photos returned, and (b) its own planned paths of an attempt whose save call was never sent, or a
  // mask whose row update failed. A remove is tried up to 3 times (again after 1 s, then 3 s), in the background: the
  // page never waits for it. What Storage still hasn't confirmed waits in localStorage and goes on the next load, with
  // the same retries. Paths still being retried when the page is closed are queued then. The server sweep catches the rest.
  var RETRY_WAITS = [1000, 3000], retrying = [];
  function pendingKey(uid) { return "bm.photos.pendingRemove." + uid; }
  function pending(uid) { try { var l = JSON.parse(localStorage.getItem(pendingKey(uid)) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  function setPending(uid, list) {
    try { if (list.length) localStorage.setItem(pendingKey(uid), JSON.stringify(list)); else localStorage.removeItem(pendingKey(uid)); } catch (e) {}
  }
  function addPending(uid, paths) { var l = pending(uid); setPending(uid, l.concat(paths.filter(function (p, i) { return l.indexOf(p) < 0 && paths.indexOf(p) === i; }))); }
  // one remove call, tried up to 3 times; resolves true once Storage answered without an error (a path it
  // didn't list was already gone, or isn't this account's to remove), false after the last failure
  function removeWithRetry(c, paths) {
    function attemptRemove(i) {
      return bucket(c).remove(paths).then(function (r) { if (r && r.error) throw r.error; return true; }).catch(function () {
        if (i >= RETRY_WAITS.length) return false;
        return sleep(RETRY_WAITS[i]).then(function () { return attemptRemove(i + 1); });
      });
    }
    return attemptRemove(0);
  }
  function removeFiles(c, uid, paths) {
    paths = (paths || []).filter(function (p, i, all) { return typeof p === "string" && p.indexOf(uid + "/") === 0 && all.indexOf(p) === i; });
    if (!paths.length) return Promise.resolve();
    var job = { uid: uid, paths: paths };
    retrying.push(job);
    return removeWithRetry(c, paths).then(function (gone) {
      retrying = retrying.filter(function (j) { return j !== job; });
      if (!gone) addPending(uid, paths);
    });
  }
  // the queue from earlier visits, in batches of 100; a batch leaves the queue only once Storage confirmed it, and
  // paths queued meanwhile (by this page or another tab) stay for the next load
  function flushRemoves(c, uid) {
    var list = pending(uid), batches = [];
    for (var i = 0; i < list.length; i += 100) batches.push(list.slice(i, i + 100));
    return batches.reduce(function (pr, b) {
      return pr.then(function () {
        return removeWithRetry(c, b).then(function (gone) {
          if (gone) setPending(uid, pending(uid).filter(function (p) { return b.indexOf(p) < 0; }));
        });
      });
    }, Promise.resolve());
  }
  window.addEventListener("pagehide", function () {
    retrying.forEach(function (j) { addPending(j.uid, j.paths); });
  });

  // ---------- loading ----------
  function load() {
    // every row, page by page, through the shared pager (assets/js/fetch-all.js, loaded before this file)
    var all = window.BMFetchAll;
    if (typeof all !== "function") return Promise.reject(new Error("fetch-all.js not loaded"));
    var cRef = null;
    return client().then(function (c) {
      cRef = c;
      return Promise.all([
        all(function () { return c.from("progress_photo_sessions").select("id, taken_on, created_at"); }, ["taken_on", "id"]),
        all(function () { return c.from("progress_photos").select(COLS); }, ["id"]),
        B.loadMeasurements(A), B.loadWeights(A)
      ]);
    }).then(function (res) {
      // a date with no photo is never shown; one left over from before saves were atomic is removed once it's an hour old
      var has = {}; res[1].forEach(function (p) { has[p.session_id] = 1; });
      var empty = res[0].filter(function (s) { return !has[s.id]; });
      S.sessions = res[0].filter(function (s) { return has[s.id]; }); S.photos = res[1]; S.ms = res[2]; S.weights = res[3];
      dropEmpty(cRef, empty);
      sortSessions(); S.wi = B.weightIndex(S.weights, today());
      var last = S.sessions[S.sessions.length - 1];
      if (!S.sel || !sessionById(S.sel)) S.sel = last ? last.id : null;
      if (S.sel && !photo(S.sel, S.angle)) { var any = photosOf(S.sel)[0]; if (any) S.angle = any.angle; }
      S.state = "ready";
      var uid = A.user() && A.user().id;
      if (uid) flushRemoves(cRef, uid).then(function () { return reconcile(cRef, uid); }).catch(noop);
      return signed(S.photos.map(function (p) { return p.thumb_path; }));
    });
  }
  function dropEmpty(c, empty) {
    var hour = Date.now() - 3600000;
    var ids = empty.filter(function (s) { var t = Date.parse(s.created_at || ""); return !(t > hour); }).map(function (s) { return s.id; });
    if (ids.length) c.from("progress_photo_sessions").delete().in("id", ids).then(noop, noop);
  }
  // the latest rows for one date (after another device saved it, or to check whether a save went through)
  // signal (optional): a within() read's own abort signal
  function readDate(c, date, signal) {
    var sq = c.from("progress_photo_sessions").select("id, taken_on").eq("taken_on", date);
    return (signal ? sq.abortSignal(signal) : sq).then(function (r) {
      if (r.error) throw failed(r);
      var s = r.data && r.data[0]; if (!s) return { session: null, photos: [] };
      var pq = c.from("progress_photos").select(COLS).eq("session_id", s.id);
      return (signal ? pq.abortSignal(signal) : pq).then(function (q) {
        if (q.error) throw failed(q);
        return { session: s, photos: q.data || [] };
      });
    });
  }
  function mergeDate(got) {
    if (!got.session) return;
    if (!sessionById(got.session.id)) { S.sessions = S.sessions.filter(function (s) { return s.taken_on !== got.session.taken_on; }).concat([got.session]); sortSessions(); }
    S.photos = S.photos.filter(function (p) { return p.session_id !== got.session.id; }).concat(got.photos);
  }
  // Client reconcile (F5), at most once a day per account on this device and never while a save is in flight: files
  // in the account's folder that no photo row names and that are over an hour old (a save whose call never committed)
  // are removed. Storage lists names relative to the folder, in pages until an empty one.
  function reconcile(c, uid) {
    var key = "bm.photos.reconciled." + uid, last = 0;
    try { last = +localStorage.getItem(key) || 0; } catch (e) {}
    if (Date.now() - last < 86400000 || busy()) return Promise.resolve();
    var names = [];
    function page(offset) {
      return bucket(c).list(uid, { limit: 1000, offset: offset, sortBy: { column: "name", order: "asc" } }).then(function (r) {
        if (r.error) throw r.error;
        var got = r.data || [];
        got.forEach(function (o) { if (o && o.id) names.push(o); });
        return got.length ? page(offset + got.length) : null;
      });
    }
    return page(0).then(function () {
      if (busy()) return;
      var used = {}, hour = Date.now() - 3600000;
      S.photos.forEach(function (p) { [p.path, p.thumb_path, p.mask_path].forEach(function (x) { if (x) used[x] = 1; }); });
      var loose = names.filter(function (o) { var full = uid + "/" + o.name, t = Date.parse(o.created_at || ""); return !used[full] && t && t < hour; })
        .map(function (o) { return uid + "/" + o.name; });
      var batches = [];
      for (var i = 0; i < loose.length; i += 100) batches.push(loose.slice(i, i + 100));
      return batches.reduce(function (pr, b) { return pr.then(function () { return removeFiles(c, uid, b); }); }, Promise.resolve()).then(function () {
        try { localStorage.setItem(key, String(Date.now())); } catch (e) {}
      });
    }).catch(noop);
  }
  function busy() {
    return inflight.length > 0 || !!(S.sd && (S.sd.items || []).some(function (i) { return i.state === "uploading" || i.state === "checking"; }));
  }

  // ---------- rendering ----------
  function angleSeg(cur, act) {
    return '<div class="pp-seg" role="group" aria-label="Angle">' + ANGLES.map(function (a) {
      return '<button type="button" data-act="' + act + '" data-v="' + a[0] + '" aria-pressed="' + (a[0] === cur) + '">' + a[1] + "</button>";
    }).join("") + "</div>";
  }
  function weightLine(d) {
    var w = S.wi && S.wi.at(d);
    if (!w) return '<span class="pp-w">No weight for this date</span>';
    return '<span class="pp-w">' + (w.kind === "trend" ? "Trend weight " : "Scale weight ") + "<b>" + esc(B.fmt(w.value) + " " + w.unit) + "</b></span>";
  }
  function msLine(d) {
    var rows = S.ms.filter(function (r) { return r.measured_on === d && B.BY[r.kind]; });
    if (!rows.length) return "";
    var unit = rows[0].unit;
    return '<p class="pp-ms">' + rows.map(function (r) { return esc(B.BY[r.kind].label + " " + B.fmt(B.toUnit(+r.value, r.unit, unit)) + " " + unit); }).join(" · ") + "</p>";
  }
  function adjustStyle(p) {
    var a = (p && p.adjust) || {}, x = +a.x || 0, y = +a.y || 0, s = +a.s || 1, r = +a.r || 0;
    return "transform:translate(" + (x * 100).toFixed(2) + "%," + (y * 100).toFixed(2) + "%) rotate(" + r.toFixed(1) + "deg) scale(" + s.toFixed(3) + ")";
  }
  function img(p, full, cls) {
    var src = full ? (url(p.path) || url(p.thumb_path)) : url(p.thumb_path);
    return '<img class="' + (cls || "pp-img") + '" src="' + esc(src) + '" alt="" style="' + adjustStyle(p) + '" draggable="false" data-path="' + esc(full ? p.path : p.thumb_path) + '">';
  }
  function frame(sess, angle) {
    var p = sess && photo(sess.id, angle);
    if (!p) return '<div class="pp-frame pp-missing"><p>No ' + NAME[angle].toLowerCase() + " photo" + (sess ? " on " + esc(day(sess.taken_on)) : "") + ".</p>" +
      (sess ? '<button type="button" class="btn pf-btn pp-sec" data-act="add-angle">Add ' + NAME[angle].toLowerCase() + " photo</button>" : "") + "</div>";
    return '<div class="pp-frame">' + img(p, true) + "</div>";
  }
  function timeline(selId, act) {
    if (!S.sessions.length) return "";
    var i = Math.max(0, S.sessions.map(function (s) { return s.id; }).indexOf(selId));
    return '<div class="pp-tl"><ul class="pp-thumbs" aria-label="Photo dates">' + S.sessions.map(function (s) {
      var p = photo(s.id, S.angle) || photosOf(s.id)[0], same = p && p.angle === S.angle;
      return '<li><button type="button" class="pp-th' + (same ? "" : " other") + '" data-act="' + act + '" data-id="' + s.id + '" aria-pressed="' + (s.id === selId) + '" aria-label="' + esc(day(s.taken_on) + (same ? "" : ", no " + NAME[S.angle].toLowerCase() + " photo")) + '">' +
        (p && url(p.thumb_path) ? '<img src="' + esc(url(p.thumb_path)) + '" alt="" draggable="false">' : "<span></span>") + "<small>" + esc(day(s.taken_on)) + "</small></button></li>";
    }).join("") + "</ul>" +
      (S.sessions.length > 1 ? '<label class="pp-scrub"><span class="sr-only">Scrub through dates</span><input type="range" min="0" max="' + (S.sessions.length - 1) + '" step="1" value="' + i + '" data-scrub="' + act + '" aria-valuetext="' + esc(day(S.sessions[i].taken_on)) + '"></label>' : "") + "</div>";
  }

  function viewEmpty() {
    return head() + '<section class="pf-box pf-center pp-empty"><p>No progress photos yet.</p><p class="ms-note">Take or upload a front, side or back photo. Any one is enough to start; you can add the others later.</p>' +
      '<button type="button" class="btn pf-log" data-act="add">Add photos</button></section>' + note();
  }
  function head() { return '<header class="pp-head"><p class="ms-eyebrow">Your body</p><h1 class="pp-h1">Progress photos</h1></header>'; }
  function note() {
    return '<p class="pf-note pp-foot">Only you can see these. <a href="/profile/">Back to your profile</a></p>' + (S.photos.length ?
      '<div class="pp-foot pp-zipbox"><button type="button" class="ms-link pp-zip" id="pp-zip" data-act="zip"' + (ZIP.busy ? ' aria-disabled="true"' : "") + ">Download all photos</button>" +
      '<p class="pf-note pp-zipst" role="status">' + esc(ZIP.msg) + "</p>" + (ZIP.err ? '<p class="pf-err" role="alert">' + esc(ZIP.err) + "</p>" : "") + "</div>" : "");
  }

  function viewViewer() {
    var sess = sessionById(S.sel), p = sess && photo(sess.id, S.angle);
    var h = head() + '<section class="pp-viewer">' + angleSeg(S.angle, "angle") + frame(sess, S.angle);
    h += '<div class="pp-read"><div><p class="pp-date">' + esc(sess ? P.day(B.parseDay(sess.taken_on), true) : "") + "</p>" + (sess ? weightLine(sess.taken_on) : "") + "</div>" +
      (sess ? '<button type="button" class="pp-more" data-act="menu" aria-haspopup="true" aria-expanded="' + (S.sheet === "menu") + '" aria-label="More for this photo">&middot;&middot;&middot;</button>' : "") + "</div>" + (sess ? msLine(sess.taken_on) : "");
    h += timeline(S.sel, "pick") + "</section>";
    h += '<div class="pp-actions"><button type="button" class="btn pf-log" data-act="add">Add photos</button>' +
      (S.sessions.length > 1 ? '<button type="button" class="btn pp-sec" data-act="compare">Compare</button>' : "") + "</div>";
    return h + note();
  }

  // ---------- compare ----------
  function cmpDefaults() {
    var withAngle = S.sessions.filter(function (s) { return photo(s.id, S.angle); });
    var list = withAngle.length >= 2 ? withAngle : S.sessions;
    S.cmp.a = list[0] ? list[0].id : null; S.cmp.b = list[list.length - 1] ? list[list.length - 1].id : null; S.cmp.x = 50; S.cmp.active = "b";
  }
  function cmpLabel(sess, which) {
    if (!sess) return "";
    var w = S.wi && S.wi.at(sess.taken_on);
    return '<div class="pp-cl ' + which + '"><b>' + esc(day(sess.taken_on)) + "</b><span>" + (w ? esc((w.kind === "trend" ? "Trend " : "Scale ") + B.fmt(w.value) + " " + w.unit) : "No weight") + "</span></div>";
  }
  function viewCompare() {
    var a = sessionById(S.cmp.a), b = sessionById(S.cmp.b);
    if (a && b && a.taken_on > b.taken_on) { var t = a; a = b; b = t; }   // earlier on the left
    var pa = a && photo(a.id, S.angle), pb = b && photo(b.id, S.angle), x = S.cmp.x;
    var h = '<header class="pp-head pp-chead"><button type="button" class="ms-back" data-act="view">&lsaquo; Photos</button><h1 class="pp-h1">Compare</h1></header>';
    h += '<section class="pp-viewer">' + angleSeg(S.angle, "cangle");
    h += '<div class="pp-clabels">' + cmpLabel(a, "l") + cmpLabel(b, "r") + "</div>";
    h += '<div class="pp-frame pp-wipe" style="--x:' + x + '%">' +
      (pb ? '<div class="pp-layer">' + img(pb, true) + "</div>" : '<div class="pp-layer pp-none"><p>No ' + NAME[S.angle].toLowerCase() + " photo on " + esc(b ? day(b.taken_on) : "this date") + "</p></div>") +
      (pa ? '<div class="pp-layer pp-top">' + img(pa, true) + "</div>" : '<div class="pp-layer pp-top pp-none"><p>No ' + NAME[S.angle].toLowerCase() + " photo on " + esc(a ? day(a.taken_on) : "this date") + "</p></div>") +
      '<div class="pp-div" role="slider" tabindex="0" aria-label="Divider between ' + esc(a ? day(a.taken_on) : "") + " and " + esc(b ? day(b.taken_on) : "") + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(x) + '" aria-valuetext="' + Math.round(x) + '% earlier photo"><span class="pp-handle" aria-hidden="true">&lsaquo;&rsaquo;</span></div></div>';
    h += '<div class="pp-pin"><span id="pp-pin-l">Timeline changes</span><div class="pp-seg" role="group" aria-labelledby="pp-pin-l">' +
      '<button type="button" data-act="cslot" data-v="a" aria-pressed="' + (S.cmp.active === "a") + '">' + esc(a ? day(a.taken_on) : "Earlier") + "</button>" +
      '<button type="button" data-act="cslot" data-v="b" aria-pressed="' + (S.cmp.active === "b") + '">' + esc(b ? day(b.taken_on) : "Later") + "</button></div></div>";
    h += timeline(S.cmp.active === "a" ? S.cmp.a : S.cmp.b, "cpick") + "</section>";
    return h + note();
  }


  // ---------- sheets (add, upload, menu, date, delete, adjust) ----------
  var sheet = null;
  function openSheet(kind, data) {
    if (S.sheet === "upload" && kind !== "upload") dropItems(S.sd);
    S.sheet = kind; S.sd = data || {};
    if (!sheet) {
      sheet = document.createElement("dialog"); sheet.className = "pf-sheet ms-sheet pp-sheet ph-no-capture"; document.body.appendChild(sheet);
      sheet.addEventListener("cancel", function (e) { e.preventDefault(); closeSheet(); });
      sheet.addEventListener("click", function (e) {
        if (e.target === sheet) return closeSheet();
        var b = e.target.closest && e.target.closest("button"); if (b) act(b.dataset.act, b);
      });
      sheet.addEventListener("change", onSheetChange);
      sheet.addEventListener("input", function (e) { if (e.target.dataset.adj) onAdjustInput(e.target); });
    }
    renderSheet();
    // Adjust stays out of the way (not modal) so the photo behind it can be dragged
    if (kind === "adjust") { if (sheet.open) sheet.close(); sheet.show(); }
    else if (!sheet.open) sheet.showModal();
    else if (!sheet.matches(":modal")) { sheet.close(); sheet.showModal(); }
  }
  function closeSheet(force) {
    if (!sheet) return;
    // the sheet can always be closed: while a photo is uploading it asks first, and Stop cancels it (see stopUploads)
    if (!force && S.sheet === "upload" && uploadBusy(S.sd)) { S.sd.stop = true; S.sd.ask = false; renderSheet(); return; }
    if (!force && S.sheet === "upload" && (S.sd.items || []).some(function (i) { return i.state === "ready" || i.state === "failed"; }) && !S.sd.ask) { S.sd.ask = true; renderSheet(); return; }
    if (S.sheet === "upload") dropItems(S.sd);
    if (S.sheet === "adjust") { S.adjust = null; render(); }
    S.sheet = null; sheet.close();
  }
  function sheetHead(t) { return '<div class="pf-sheet-h ms-h"><h2 id="pp-sheet-t">' + esc(t) + '</h2><button type="button" class="pf-x" data-act="sclose" aria-label="Close">&times;</button></div>'; }

  function renderSheet() {
    var d = S.sd, h = "";
    if (S.sheet === "add") {
      h = sheetHead("Add photos") + '<p class="ms-note">Front, side and back are all optional. Add any of them now, and the rest later.</p>' +
        '<div class="pp-addopts"><button type="button" class="btn pf-log" data-act="camera">Take photo</button><button type="button" class="btn pp-sec" data-act="upload">Upload photos</button></div>';
    }
    if (S.sheet === "upload") h = uploadHTML();
    if (S.sheet === "menu") {
      var sess = sessionById(S.sel), p = sess && photo(sess.id, S.angle);
      h = sheetHead(day(sess.taken_on) + (p ? " · " + NAME[S.angle] : "")) + '<ul class="pp-menu">' +
        '<li><button type="button" data-act="m-date">Edit date</button></li>' +
        (p ? '<li><button type="button" data-act="m-adjust">Adjust position, size and rotation</button></li><li><button type="button" data-act="m-download">Download</button></li>' +
          '<li><button type="button" data-act="m-replace">Replace ' + NAME[S.angle].toLowerCase() + " photo</button></li>" +
          '<li><button type="button" data-act="m-del-photo">Delete ' + NAME[S.angle].toLowerCase() + " photo</button></li>" : "") +
        '<li><button type="button" data-act="m-del-session">Delete all photos from this date</button></li></ul>' + (d.err ? '<p class="pf-err" role="alert">' + esc(d.err) + "</p>" : "");
    }
    if (S.sheet === "date") {
      var s2 = sessionById(S.sel);
      h = sheetHead("Edit date") + '<form class="pp-dateform" novalidate><label class="ms-f"><span>Date taken</span><input type="date" name="pp-date" value="' + esc(s2.taken_on) + '" max="' + today() + '" min="2000-01-01"></label>' +
        '<p class="ms-note">The date the photos were taken, not when they were uploaded.</p>' + (d.err ? '<p class="pf-err" role="alert">' + esc(d.err) + "</p>" : "") +
        '<button type="button" class="btn pf-log" data-act="date-save"' + (d.busy ? " disabled" : "") + ">Save date</button></form>";
    }
    if (S.sheet === "delete") {
      h = sheetHead(d.what === "session" ? "Delete these photos?" : "Delete this photo?") + '<p class="ms-note">' +
        esc(d.what === "session" ? "All photos from " + day(sessionById(S.sel).taken_on) + " will be deleted. This can’t be undone." : "The " + NAME[S.angle].toLowerCase() + " photo from " + day(sessionById(S.sel).taken_on) + " will be deleted. This can’t be undone.") + "</p>" +
        (d.err ? '<p class="pf-err" role="alert">' + esc(d.err) + "</p>" : "") +
        '<div class="pp-addopts"><button type="button" class="btn pf-log" data-act="del-yes"' + (d.busy ? " disabled" : "") + ">" + (d.busy ? "Deleting&hellip;" : "Delete") + '</button><button type="button" class="btn pp-sec" data-act="sclose">Keep</button></div>';
    }
    if (S.sheet === "adjust") {
      var a = S.adjust;
      h = sheetHead("Adjust") + '<p class="ms-note">Drag the photo to move it. Your original photo isn’t changed.</p>' +
        '<label class="pp-sl"><span>Size</span><input type="range" min="0.8" max="1.6" step="0.01" value="' + a.s + '" data-adj="s"></label>' +
        '<label class="pp-sl"><span>Rotate</span><input type="range" min="-10" max="10" step="0.5" value="' + a.r + '" data-adj="r"></label>' +
        (d.err ? '<p class="pf-err" role="alert">' + esc(d.err) + "</p>" : "") +
        '<div class="pp-addopts"><button type="button" class="btn pf-log" data-act="adj-save"' + (d.busy ? " disabled" : "") + '>Save</button><button type="button" class="btn pp-sec" data-act="adj-reset">Reset</button></div>';
    }
    sheet.setAttribute("aria-labelledby", "pp-sheet-t");
    sheet.classList.toggle("pp-adjsheet", S.sheet === "adjust");
    sheet.innerHTML = h;
  }

  // ---------- upload ----------
  // d.replace: a fixed angle and date (the menu's Replace sheet, or d.adding for 'Add <angle> photo' on a date without it)
  function uploadHTML() {
    var d = S.sd, items = d.items || [];
    var h = sheetHead(d.adding ? "Add " + NAME[d.replace.angle].toLowerCase() + " photo" : d.replace ? "Replace " + NAME[d.replace.angle].toLowerCase() + " photo" : "Upload photos");
    if (d.adding) h += '<p class="ms-note">For ' + esc(day(d.replace.date)) + ".</p>";
    if (d.stop) h += '<div class="ms-ask" role="alert"><p>' + esc(COPY.stop) + '</p><div class="ms-askb"><button type="button" class="btn pf-btn" data-act="up-stop">Stop</button><button type="button" class="ms-link" data-act="up-go">Keep uploading</button></div></div>';
    else if (d.ask) h += '<div class="ms-ask" role="alert"><p>Close without saving these photos?</p><div class="ms-askb"><button type="button" class="btn pf-btn" data-act="up-keep">Keep</button><button type="button" class="ms-link" data-act="up-discard">Close</button></div></div>';
    if (!uploadBusy(d)) h += '<label class="btn pp-sec pp-pick">' + (items.length ? "Choose different photos" : "Choose photos") + '<input type="file" accept="image/*"' + (d.replace ? "" : " multiple") + ' class="sr-only" data-files></label>';
    if (d.note) h += '<p class="ms-note" role="status">' + esc(d.note) + "</p>";
    if (!items.length) return h + '<p class="ms-note">' + esc(COPY.pickNote) + (d.replace ? "" : " Pick up to 3: front, side and back.") + "</p>";
    h += '<ul class="pp-up">' + items.map(function (it, i) {
      var open = it.state === "ready" || it.state === "failed" || it.state === "unsupported";
      var conflict = (!d.replace || d.adding) && it.state !== "saved" && it.state !== "unsupported" && it.date && it.angle && existingFor(it.date, it.angle);
      var pic = it.preview ? '<img src="' + esc(it.preview) + '" alt="">' : '<span class="pp-noprev" aria-hidden="true"></span>';
      var fields = it.state === "unsupported" || it.state === "reading" ? "" : d.replace ? '<p class="ms-note">' + esc(NAME[d.replace.angle] + " · " + day(d.replace.date)) + "</p>" :
        '<div class="pp-seg pp-seg-s" role="group" aria-label="Angle for photo ' + (i + 1) + '">' + ANGLES.map(function (a) { return '<button type="button" data-act="up-angle" data-i="' + i + '" data-v="' + a[0] + '" aria-pressed="' + (it.angle === a[0]) + '">' + a[1] + "</button>"; }).join("") + "</div>" +
        '<label class="ms-f"><span>' + (it.exif ? "Date taken (from the photo)" : "When was this taken?") + '</span><input type="date" data-i="' + i + '" name="up-date" value="' + esc(it.date || "") + '" max="' + today() + '" min="2000-01-01" required></label>';
      var status = it.state === "uploading" ? "Uploading…" : it.state === "checking" ? COPY.checking : it.state === "saved" ? "Saved" : it.state === "failed" ? "Didn’t upload. " + (it.err || "") : it.err || "";
      return '<li class="pp-ui ' + it.state + '">' + pic + '<div class="pp-uif">' + fields +
        (conflict ? '<label class="pp-rep"><input type="checkbox" data-i="' + i + '" name="up-rep"' + (it.rep ? " checked" : "") + "> Replace the " + NAME[it.angle].toLowerCase() + " photo already saved for " + esc(day(it.date)) + "</label>" : "") +
        '<p class="pp-ust" role="status">' + esc(status) + "</p>" +
        (it.state === "failed" ? '<button type="button" class="ms-link" data-act="up-retry" data-i="' + i + '">Retry</button>' : "") +
        (open && !d.running ? '<button type="button" class="ms-link pp-rm" data-act="up-remove" data-i="' + i + '" aria-label="Remove photo ' + (i + 1) + '">Remove</button>' : "") + "</div></li>";
    }).join("") + "</ul>";
    var run = uploadBusy(d), left = items.filter(function (x) { return x.state !== "saved" && x.state !== "unsupported"; }).length;
    h += (d.err ? '<p class="pf-err" role="alert">' + esc(d.err) + "</p>" : "") +
      (left ? '<button type="button" class="btn pf-log" data-act="up-save"' + (run || items.some(function (x) { return x.state === "reading"; }) ? " disabled" : "") + ">" + (run ? "Saving&hellip;" : d.adding ? "Save photo" : "Save photos") + "</button>" : '<button type="button" class="btn pf-log" data-act="sclose">Done</button>');
    return h;
  }
  function uploadBusy(d) { return !!(d && (d.running || (d.items || []).some(function (i) { return i.state === "uploading" || i.state === "checking"; }))); }
  function existingFor(date, angle) { var s = sessionByDate(date); return s ? photo(s.id, angle) : null; }
  function onSheetChange(e) {
    var t = e.target, d = S.sd;
    if (t.dataset.files != null) return pickFiles(t.files);
    if (t.name === "up-date") { d.items[+t.dataset.i].date = t.value; d.items[+t.dataset.i].err = ""; renderSheet(); }
    if (t.name === "up-rep") { d.items[+t.dataset.i].rep = t.checked; }
    if (t.name === "pp-date") { d.date = t.value; }
  }
  // free what an upload sheet holds (encoded copies, any object URL) when it closes or its photos are swapped
  function dropItems(d) { ((d && d.items) || []).forEach(dropItem); }
  function dropItem(it) { if (it.url) { URL.revokeObjectURL(it.url); it.url = null; } it.enc = null; }

  // Picking: each photo gets its angle from its place in the pick (front, side, back), then the photos are opened one
  // at a time, so a file this browser can't open (HEIC outside Safari, not an image) says so now, not at Save.
  function pickFiles(files) {
    var d = S.sd, all = [].slice.call(files || []), list = all.slice(0, d.replace ? 1 : 3);
    dropItems(d);
    d.items = list.map(function (f, i) {
      return { file: f, angle: d.replace ? d.replace.angle : ORDER[i], date: d.replace ? d.replace.date : "", exif: null, captured: null,
        state: "reading", rep: !!(d.replace && !d.adding), prior: [], source: "upload" };
    });
    d.note = !d.replace && all.length > 3 ? COPY.tooMany(all.length) : "";
    d.err = ""; d.ask = false;
    var batch = d.items;
    renderSheet();
    batch.reduce(function (pr, it) {
      return pr.then(function () { if (S.sd !== d || d.items !== batch) return; return inspect(it).then(function () { if (S.sd === d && d.items === batch && S.sheet === "upload") renderSheet(); }); });
    }, Promise.resolve());
  }
  function isHeic(f) { return /hei[cf]/i.test(f.type || "") || /\.hei[cf]$/i.test(f.name || ""); }
  function inspect(it) {
    var f = it.file;
    if (f.size > MAX_PICK) { it.state = "unsupported"; it.err = COPY.pickTooLarge; return Promise.resolve(); }
    return decode(f).then(function (bmp) {
      it.preview = preview(bmp); release(bmp);
      return exifDate(f).then(function (ex) {
        it.exif = ex; it.captured = ex ? ex.at : null;
        if (!it.date && ex) it.date = ex.date;
        it.state = "ready";
      });
    }, function () { it.state = "unsupported"; it.err = isHeic(f) ? COPY.heic : COPY.notPhoto; });
  }
  function removeItem(i) {
    var d = S.sd, it = d.items[i]; if (!it || it.state === "uploading" || it.state === "checking" || it.state === "saved") return;
    dropItem(it); d.items.splice(i, 1);
    if (!d.items.length) d.note = "";
    renderSheet();
  }

  function saveUploads() {
    var d = S.sd, bad = null;
    if (d.running) return;
    d.items.forEach(function (it) {
      if (it.state === "saved" || it.state === "unsupported") return;
      it.err = ""; it.consentAsked = false;
      if (!it.date || it.date > today() || it.date < "2000-01-01") { it.err = "Pick the date this was taken."; bad = bad || it; }
      else if (!d.replace && existingFor(it.date, it.angle) && !it.rep) { it.err = "Tick Replace, or pick another angle or date."; bad = bad || it; }
    });
    var open = d.items.filter(function (x) { return x.state === "ready" || x.state === "failed"; });
    var keys = open.map(function (x) { return x.date + "|" + x.angle; });
    if (keys.some(function (k, i) { return keys.indexOf(k) !== i; })) { d.err = "Two photos have the same date and angle."; renderSheet(); return; }
    d.err = "";
    if (bad || !open.length) { renderSheet(); return; }
    d.queue = open.slice(); d.running = true; d.stopped = false; renderSheet();
    preflight(d.queue).then(function (block) {
      if (d.stopped) return;
      if (block) { d.queue.forEach(function (it) { it.state = "failed"; it.err = block; }); d.queue = []; d.running = false; refreshUpload(d); return; }
      nextUpload(d);
    });
  }
  function refreshUpload(d) { if (S.sd === d && S.sheet === "upload") renderSheet(); }
  function nextUpload(d) {
    if (d.stopped) return;
    var it = d.queue.shift();
    if (!it) { d.running = false; refreshUpload(d); render(); return; }
    it.state = "uploading"; it.err = ""; refreshUpload(d);
    savePhoto(it, function () { refreshUpload(d); }).then(function () {
      it.state = "saved"; it.file = null; dropItem(it);
      if (d.stopped) { render(); return; }
      nextUpload(d);
    }, function (e) {
      if (d.stopped) return;
      explain(e, it).then(function (out) {
        if (out.action === "consent") {
          // asked once per Save or Retry: refused again after agreeing, it stops here instead of uploading again and again
          if (it.consentAsked) { it.state = "failed"; it.err = COPY.fail; return nextUpload(d); }
          it.consentAsked = true;
          return askConsent().then(function (yes) {
            if (yes) { it.state = "ready"; d.queue.unshift(it); } else { it.state = "failed"; it.err = ""; }
            nextUpload(d);
          });
        }
        if (out.action === "invite") { d.stopped = true; d.running = false; it.state = "failed"; return showInvite(); }
        it.state = "failed"; it.err = out.msg;
        nextUpload(d);
      });
    });
  }
  // Stop (or closing the sheet while it uploads): nothing more is sent, and the photo being saved is cancelled the
  // same way the timeout cancels it (attempt(): before its save call, its files are removed; after it, they're kept)
  function stopUploads() {
    var d = S.sd; d.stopped = true; d.running = false; d.queue = [];
    (d.items || []).forEach(function (it) { if (it.t) cancel(it.t, "stop"); });
  }
  // Before the first upload of a batch: would it go past a limit? (the limits themselves are enforced by the database)
  // A preflight that doesn't answer in time stops the batch with the timeout copy (Retry asks again).
  function preflight(items) {
    return within(timeoutMs(), function (sig) { return client().then(function (c) { return c.rpc("photo_usage").abortSignal(sig); }); }).then(function (r) {
      if (!r || r.error || !r.data || !r.data.limits) return null;
      var u = r.data, l = u.limits, n = items.length, dates = {};
      items.forEach(function (it) { if (!sessionByDate(it.date)) dates[it.date] = 1; });
      var bytes = items.reduce(function (s, it) { return s + Math.min((it.file || it.blob || {}).size || 0, MAX_JPEG) + 60000; }, 0);
      S.usage = u;
      if (+u.sessions + Object.keys(dates).length > +l.sessions) return COPY.sessionLimit(l.sessions);
      if (+u.files + 2 * n > +l.files || +u.bytes + bytes > +l.bytes) return COPY.storageFull;
      return null;
    }, function (e) { return e && e.timeout ? COPY.timeout : null; });
  }
  // what a failure means, asking the database what it needs to know (still a member? storage full?)
  function explain(e, it) {
    var E = window.BMErrors, k = E ? E.kind(e) : "network", ctx = { angle: it.angle, date: it.date, storage: !!(e && e.storage), usage: S.usage };
    var pre = Promise.resolve();
    var ms = timeoutMs();                    // each question answers in time, or the copy goes without it
    if (e && e.hint === "photo_exists") pre = within(ms, function (sig) { return client().then(function (c) { return readDate(c, it.date, sig); }); }).then(mergeDate).catch(noop);
    else if (k === "auth" || /row-level security/i.test(String((e && e.message) || ""))) {
      pre = within(ms, function () { return window.BMMembers ? window.BMMembers.memberAllowed(A, true) : { member: true }; }).then(function (m) {
        if (!m.error) ctx.member = !!m.member;
        if (m.member && ctx.storage) {      // the preflight can be stale: ask again
          return within(ms, function (sig) { return client().then(function (c) { return c.rpc("photo_usage").abortSignal(sig); }); }).then(function (r) { if (r && !r.error && r.data) ctx.usage = S.usage = r.data; }, noop);
        }
      }, noop);
    }
    return pre.then(function () { var m = userMessage(e, ctx); return typeof m === "string" ? { msg: m } : m; });
  }
  // the photo consent sheet (F10: BMAuth.photoConsent, when auth.js has it); resolves true once agreed
  function askConsent() {
    var ask = A && A.photoConsent;
    if (typeof ask !== "function") return Promise.resolve(false);
    return Promise.resolve().then(function () { return ask.call(A); }).then(function (y) { return y === true; }, function () { return false; });
  }
  function showInvite() {
    if (sheet && sheet.open) closeSheet(true);
    if (window.BMCamera && window.BMCamera.close) window.BMCamera.close(true);
    S.state = "invite"; render();
  }

  // read the date the photo was taken from its EXIF data (JPEG); null when there's none.
  // at: the instant, as UTC. With OffsetTimeOriginal (0x9011) it's exact; without one the time is the device's own
  // local time, like the camera that took it. date stays the calendar date the photo shows (the default date taken).
  function exifDate(file) {
    if (!/jpe?g$/i.test(file.type || file.name)) return Promise.resolve(null);
    return file.slice(0, 256 * 1024).arrayBuffer().then(function (buf) {
      var v = new DataView(buf); if (v.getUint16(0) !== 0xFFD8) return null;
      var o = 2;
      while (o + 4 < v.byteLength) {
        var mk = v.getUint16(o), len = v.getUint16(o + 2);
        if (mk === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiff(v, o + 10);
        if ((mk & 0xFF00) !== 0xFF00) return null;
        o += 2 + len;
      }
      return null;
    }).catch(function () { return null; });
    function tiff(v, t) {
      var le = v.getUint16(t) === 0x4949, u16 = function (p) { return v.getUint16(p, le); }, u32 = function (p) { return v.getUint32(p, le); };
      function ifd(p) { var n = u16(p), out = {}; for (var i = 0; i < n; i++) { var e = p + 2 + i * 12; out[u16(e)] = { type: u16(e + 2), count: u32(e + 4), val: u32(e + 8), at: e + 8 }; } return out; }
      function str(en) { if (!en) return null; var s = "", p = en.count > 4 ? t + en.val : en.at; for (var i = 0; i < en.count - 1; i++) s += String.fromCharCode(v.getUint8(p + i)); return s; }
      var i0 = ifd(t + u32(t + 4)), dt = null, off = null;
      if (i0[0x8769]) { var ex = ifd(t + i0[0x8769].val); dt = str(ex[0x9003]); off = dt ? str(ex[0x9011]) : null; dt = dt || str(ex[0x9004]); }
      dt = dt || str(i0[0x0132]);
      var m = dt && /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(dt);
      if (!m || +m[1] < 2000) return null;
      var date = m[1] + "-" + m[2] + "-" + m[3], sec = m[6] || "00", at;
      if (off && /^[+-]\d{2}:\d{2}$/.test(off)) at = date + "T" + m[4] + ":" + m[5] + ":" + sec + off;
      else at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +sec).toISOString();
      return { date: date, at: at };
    }
  }

  // ---------- opening and re-encoding a photo ----------
  // Stored bytes are always canvas output, never the original file: drawing to a canvas and encoding a new JPEG drops
  // EXIF (location, camera make and model), XMP and IPTC, and bakes the orientation into the pixels.
  function decode(blob) {
    var viaImage = function () {
      return new Promise(function (res, rej) {
        var u = URL.createObjectURL(blob), im = new Image();
        im.onload = function () { URL.revokeObjectURL(u); res(im); };
        im.onerror = function () { URL.revokeObjectURL(u); rej(new Error("decode")); };
        im.src = u;
      });
    };
    if (!window.createImageBitmap) return viaImage();
    return createImageBitmap(blob, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(blob); }).catch(viaImage);
  }
  function release(x) { if (x && x.close) x.close(); }                  // an ImageBitmap's memory goes now, not at GC
  function dims(x) { return { w: x.naturalWidth || x.width, h: x.naturalHeight || x.height }; }
  function canvas(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
  function free(c) { if (c) c.width = c.height = 0; }                   // iOS keeps canvas memory until it's sized to 0
  function preview(bmp) {                                               // a small copy for the sheet (84 x 112 on screen)
    var s = dims(bmp), k = Math.min(1, Math.max(168 / s.w, 224 / s.h)), c = canvas(Math.round(s.w * k), Math.round(s.h * k));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    var u = c.toDataURL("image/jpeg", 0.8); free(c); return u;
  }
  function jpeg(c, q) {
    return new Promise(function (res, rej) {
      c.toBlob(function (b) { if (b) return res(b); var e = new Error("prepare"); e.userMsg = COPY.prepare; rej(e); }, "image/jpeg", q);
    });
  }
  // the full photo (2000 px long side, under the 4 MB file cap) and a 360 px thumbnail, whole image (no crop), JPEG
  function encode(blob) {
    return decode(blob).catch(function () { var e = new Error("decode"); e.userMsg = COPY.notPhoto; throw e; }).then(function (bmp) {
      var s = dims(bmp), k = Math.min(1, 2000 / Math.max(s.w, s.h)), full = canvas(Math.round(s.w * k), Math.round(s.h * k));
      full.getContext("2d").drawImage(bmp, 0, 0, full.width, full.height);
      release(bmp);
      var tk = Math.min(1, 360 / Math.max(full.width, full.height)), th = canvas(Math.round(full.width * tk), Math.round(full.height * tk));
      th.getContext("2d").drawImage(full, 0, 0, th.width, th.height);
      var out = { w: full.width, h: full.height };
      return jpeg(th, 0.8).then(function (b) {
        free(th); out.thumb = b;
        return jpeg(full, 0.9).then(function (b) { return b.size <= MAX_JPEG ? b : jpeg(full, 0.75); }).then(function (b) { return b.size <= MAX_JPEG ? b : jpeg(full, 0.6); });
      }).then(function (b) { free(full); out.full = b; return out; }, function (e) { free(th); free(full); throw e; });
    });
  }

  // ---------- saving a photo (from a file or the camera) ----------
  // it: { file | blob, angle, date, source, captured, rep (replace the saved photo), prior (paths of its earlier
  // attempts that may have committed late), state }. onState: called when it.state changes on the way.
  // Resolves once saved; rejects with the error to explain.
  function savePhoto(it, onState) {
    var uid = A.user().id;
    it.prior = it.prior || [];
    return client().then(function (c) {
      // Retry: if an earlier attempt of this photo committed after all, it's saved; nothing is uploaded again
      var first = it.prior.length ? within(timeoutMs(), function (sig) { return readDate(c, it.date, sig); }).then(function (got) {
        var p = got.photos.filter(function (x) { return x.angle === it.angle; })[0];
        return p && it.prior.indexOf(p.path) >= 0 ? { session: got.session, photo: p } : null;
      }) : Promise.resolve(null);
      return first.then(function (late) {
        if (late) return saved(c, uid, late);
        return (it.enc ? Promise.resolve(it.enc) : encode(it.file || it.blob)).then(function (enc) { it.enc = enc; return attempt(c, uid, it, enc, onState || noop); });
      });
    });
  }
  function timeoutMs() { return +window.BM_PHOTO_TIMEOUT || 90000; }
  function cancel(t, why) { if (t.cancelled) return; t.cancelled = true; t.why = why; t.ctrl.abort(); }
  function cancelledError(t) { var e = new Error(t.why === "stop" ? "stopped" : "timeout"); e.timeout = t.why !== "stop"; e.stopped = t.why === "stop"; return e; }
  // One try: both paths are fixed before the first upload; the uploads and the save call share one AbortController
  // (this attempt's only, never the shared client's), and a timer cancels all of it.
  //   (a) cancelled or failed before the save call was sent: remove every planned path, whether or not its upload
  //       answered (Storage may have stored a file whose answer was lost); if that fails they're queued for later.
  //   (b) after the save call was sent, without a clear answer (timeout, abort, network): it may still commit, so the
  //       files are never deleted here. Re-read once; saved if the row has this attempt's path, otherwise Retry with
  //       this path in it.prior. Unreferenced files are removed by the reconcile (or the server sweep).
  // Invariant: this page removes only paths the save call returned as 'old' (already unreferenced under its row lock)
  // and its own planned paths when the save call was never sent.
  function attempt(c, uid, it, enc, onState) {
    var base = uid + "/" + uuid() + "_" + it.angle;
    var t = { cancelled: false, why: "", planned: [base + ".jpg", base + "_t.jpg"], rpcSent: false, ctrl: new AbortController() };
    it.t = t; inflight.push(t);
    var timer = setTimeout(function () { cancel(t, "timeout"); }, timeoutMs());
    function done() { clearTimeout(timer); inflight = inflight.filter(function (x) { return x !== t; }); if (it.t === t) it.t = null; }
    var args = { p_taken_on: it.date, p_angle: it.angle, p_path: t.planned[0], p_thumb_path: t.planned[1], p_width: enc.w, p_height: enc.h,
      p_source: it.source, p_captured_at: it.captured || null, p_replace: !!it.rep, p_prior_paths: it.prior.slice() };
    return put(t, t.planned[0], enc.full).then(function () {
      if (t.cancelled) throw cancelledError(t);
      return put(t, t.planned[1], enc.thumb);
    }).then(function () {
      if (t.cancelled) throw cancelledError(t);
      t.rpcSent = true;                                  // synchronously, right before the call: never sent once cancelled
      return c.rpc("save_progress_photo", args).abortSignal(t.ctrl.signal);
    }).then(function (r) {
      if (r.error) { var e = failed(r); e.rpc = true; throw e; }
      done();
      return saved(c, uid, r.data);
    }).catch(function (e) {
      done();
      if (!t.rpcSent) { removeFiles(c, uid, t.planned); throw t.cancelled ? cancelledError(t) : e; }
      if (e && e.rpc && rolledBack(e) && !t.cancelled) { removeFiles(c, uid, t.planned); throw e; }   // the database refused: nothing references them
      if (e && e.savedLocally) throw e;
      it.state = "checking"; onState();
      return sleep(1500).then(function () { return within(timeoutMs(), function (sig) { return readDate(c, it.date, sig); }); }).then(function (got) {
        var p = got.photos.filter(function (x) { return x.angle === it.angle; })[0];
        if (p && p.path === t.planned[0]) return saved(c, uid, { session: got.session, photo: p });
        throw null;
      }).catch(function (x) {
        if (x && x.savedLocally) throw x;
        it.prior.push(t.planned[0]);
        throw t.cancelled ? cancelledError(t) : e;
      });
    });
  }
  // an answer from the database itself (a PostgREST error with a code, or a 4xx): the transaction rolled back
  function rolledBack(e) { var st = Number(e.status) || 0; return st > 0 && (!!e.code || st < 500); }
  // the Storage upload, straight to the Storage API with this attempt's own abort signal
  function put(t, path, blob) {
    return A.accessToken().then(function (tok) {
      if (!tok) { var e = new Error("not signed in"); e.status = 401; throw e; }
      return fetch(A.supabaseUrl + "/storage/v1/object/" + BUCKET + "/" + path.split("/").map(encodeURIComponent).join("/"), {
        method: "POST", signal: t.ctrl.signal, body: blob,
        headers: { Authorization: "Bearer " + tok, apikey: A.publishableKey, "content-type": blob.type || "image/jpeg", "x-upsert": "false", "cache-control": "max-age=300" }
      });
    }).then(function (resp) {
      if (resp.ok) return;
      return resp.json().catch(function () { return {}; }).then(function (b) {
        var e = new Error(String((b && (b.message || b.error)) || "upload failed")); e.status = Number(b && b.statusCode) || resp.status; e.storage = true; throw e;
      });
    });
  }
  // a saved photo: into the page's state; the files of the photo it replaced are removed
  function saved(c, uid, res) {
    try {
      var sess = res.session, ph = res.photo;
      if (!sessionById(sess.id)) { S.sessions = S.sessions.filter(function (s) { return s.taken_on !== sess.taken_on; }).concat([{ id: sess.id, taken_on: sess.taken_on }]); sortSessions(); }
      S.photos = S.photos.filter(function (p) { return !(p.session_id === sess.id && p.angle === ph.angle); }).concat([ph]);
      S.sel = sess.id; S.angle = ph.angle;
      urls[ph.path] = urls[ph.thumb_path] = null;
    } catch (x) { x.savedLocally = true; throw x; }
    if (res.old && res.old.length) removeFiles(c, uid, res.old);
    return signed([res.photo.path, res.photo.thumb_path]).catch(noop);
  }

  // ---------- menu actions ----------
  function download() {
    var sess = sessionById(S.sel), p = photo(sess.id, S.angle);
    signed([p.path]).then(function () { return fetch(url(p.path)); }).then(function (r) { if (!r.ok) throw new Error("fetch"); return r.blob(); }).then(function (b) {
      var a = document.createElement("a"), u = URL.createObjectURL(b);
      a.href = u; a.download = "progress-" + sess.taken_on + "-" + S.angle + ".jpg"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000); closeSheet(true);
    }).catch(function () { S.sd.err = "Couldn’t download it. Try again."; renderSheet(); });
  }
  // 'Download all photos' (F8, D26): every full photo (never the thumbnails or outline masks), oldest date first, in
  // one zip (assets/js/zip-store.js: stored, not compressed, as JPEGs already are). Files are fetched one at a time
  // through fresh signed links, 100 paths per signing call; each one goes into a Blob as soon as it's added, so the
  // photos aren't held twice in memory. Progress is in a role=status line; a failure says so and the button works again.
  var ZIP = { busy: false, msg: "", err: "" };
  function zipLine(msg, err) {
    ZIP.msg = msg; ZIP.err = err || "";
    var box = root.querySelector(".pp-zipbox"); if (!box) return;
    box.querySelector(".pp-zipst").textContent = msg;
    var e = box.querySelector(".pf-err");
    if (ZIP.err && !e) { e = document.createElement("p"); e.className = "pf-err"; e.setAttribute("role", "alert"); box.appendChild(e); }
    if (e) { if (ZIP.err) e.textContent = ZIP.err; else e.remove(); }
    var b = box.querySelector("[data-act=zip]"); if (ZIP.busy) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
  }
  function exportAll() {
    if (ZIP.busy) return;
    var items = [];
    S.sessions.forEach(function (sess) {
      ANGLES.forEach(function (a) { var p = photo(sess.id, a[0]); if (p && p.path) items.push({ path: p.path, name: "progress-" + sess.taken_on + "-" + a[0] + ".jpg", day: sess.taken_on }); });
    });
    if (!items.length) return;
    if (!window.BMZip || typeof Blob !== "function") { zipLine("", COPY.zipFail); return; }
    ZIP.busy = true; zipLine("Preparing 1 of " + items.length + "\u2026");
    var parts = [], z = window.BMZip.writer(function (u8) { parts.push(new Blob([u8])); });
    var links = {};
    function sign(from) {
      var batch = items.slice(from, from + 100).map(function (it) { return it.path; });
      return client().then(function (c) { return bucket(c).createSignedUrls(batch, 600); }).then(function (r) {
        if (r.error) throw r.error;
        (r.data || []).forEach(function (x) { if (x.signedUrl) links[x.path] = x.signedUrl; });
      });
    }
    var signedAt = {};
    function sign2(from) { return sign(from).then(function () { var t = Date.now(); items.slice(from, from + 100).forEach(function (x) { signedAt[x.path] = t; }); }); }
    // one full photo: its link is signed again when it's missing or more than 8 minutes old (links last 10), and a
    // failed or stalled download (60 s) is tried once more on a fresh link before the export gives up
    function getFile(i, again) {
      var it = items[i];
      var stale = !links[it.path] || !(Date.now() - (signedAt[it.path] || 0) < 480000);
      return (stale ? sign2(i) : Promise.resolve()).then(function () {
        if (!links[it.path]) throw new Error("no link");
        var ctrl = typeof AbortController === "function" ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 60000) : 0;
        return fetch(links[it.path], ctrl ? { signal: ctrl.signal } : {}).then(function (r) {
          if (!r.ok) throw new Error("fetch " + r.status);
          return r.arrayBuffer();
        }).then(function (b) { clearTimeout(timer); return b; }, function (e) { clearTimeout(timer); throw e; });
      }).catch(function (e) {
        if (again) throw e;
        links[it.path] = null;
        return getFile(i, true);
      });
    }
    function one(i) {
      if (i >= items.length) return Promise.resolve();
      var it = items[i];
      zipLine("Preparing " + (i + 1) + " of " + items.length + "\u2026");
      return (i % 100 === 0 ? sign2(i) : Promise.resolve()).then(function () { return getFile(i, false); }).then(function (buf) {
        var d = it.day.split("-");
        z.add(it.name, new Uint8Array(buf), new Date(+d[0], +d[1] - 1, +d[2], 12, 0, 0));
        links[it.path] = null;
        return one(i + 1);
      });
    }
    one(0).then(function () {
      z.finish();
      var blob = new Blob(parts, { type: "application/zip" }), u = URL.createObjectURL(blob), a = document.createElement("a");
      parts = [];
      a.href = u; a.download = "bodymath-progress-photos-" + today() + ".zip"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
      ZIP.busy = false; zipLine(COPY.zipDone(items.length));
    }).catch(function () {
      parts = []; ZIP.busy = false; zipLine("", COPY.zipFail);
    });
  }
  function saveDate() {
    var d = S.sd, sess = sessionById(S.sel), nd = d.date || sess.taken_on;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nd) || nd > today() || nd < "2000-01-01") { d.err = "Pick a date up to today."; renderSheet(); return; }
    if (nd === sess.taken_on) return closeSheet(true);
    if (sessionByDate(nd)) { d.err = "You already have photos for " + day(nd) + ". Pick another date."; renderSheet(); return; }
    d.busy = true; renderSheet();
    client().then(function (c) { return c.from("progress_photo_sessions").update({ taken_on: nd }).eq("id", sess.id).select("id, taken_on"); }).then(function (r) {
      if (r.error) throw failed(r);
      sess.taken_on = nd; sortSessions(); closeSheet(true); render(); A.toast("Date changed.");
    }).catch(function (e) { d.busy = false; d.err = e && e.hint === "photo_future_date" ? COPY.futureDate : "Couldn’t change the date. Try again."; renderSheet(); });
  }
  // through delete_progress_photos: it returns every file path of the rows it deleted, and exactly those are removed
  // (even when this page's copy of the rows was out of date)
  function doDelete() {
    var d = S.sd, sess = sessionById(S.sel), uid = A.user().id, whole = d.what === "session";
    d.busy = true; d.err = ""; renderSheet();
    client().then(function (c) {
      return c.rpc("delete_progress_photos", whole ? { p_session: sess.id } : { p_session: sess.id, p_angle: S.angle }).then(function (r) {
        if (r.error) throw failed(r);
        removeFiles(c, uid, r.data || []);             // the account wipe and the sweep catch anything left
      });
    }).then(function () {
      S.photos = S.photos.filter(function (p) { return !(p.session_id === sess.id && (whole || p.angle === S.angle)); });
      if (whole || !photosOf(sess.id).length) { S.sessions = S.sessions.filter(function (s) { return s.id !== sess.id; }); var l = S.sessions[S.sessions.length - 1]; S.sel = l ? l.id : null; }
      closeSheet(true); render(); A.toast("Deleted.");
    }).catch(function () { d.busy = false; d.err = "Couldn’t delete just now. Nothing was removed. Try again."; renderSheet(); });
  }

  // ---------- adjust (position by dragging the photo, size and rotation sliders) ----------
  function startAdjust() {
    var p = photo(S.sel, S.angle), a = p.adjust || {};
    S.adjust = { id: p.id, x: +a.x || 0, y: +a.y || 0, s: +a.s || 1, r: +a.r || 0 };
    render(); openSheet("adjust");
  }
  function applyAdjust() {
    var el = root.querySelector(".pp-viewer .pp-frame .pp-img"); if (!el || !S.adjust) return;
    el.style.transform = adjustStyle({ adjust: S.adjust }).replace("transform:", "");
  }
  function onAdjustInput(t) { S.adjust[t.dataset.adj] = +t.value; applyAdjust(); }
  function saveAdjust() {
    var a = S.adjust, val = { x: +a.x.toFixed(4), y: +a.y.toFixed(4), s: +a.s.toFixed(3), r: +a.r.toFixed(1) };
    S.sd.busy = true; renderSheet();
    client().then(function (c) { return c.from("progress_photos").update({ adjust: val }).eq("id", a.id).select("id, adjust"); }).then(function (r) {
      if (r.error) throw r.error;
      S.photos.forEach(function (p) { if (p.id === a.id) p.adjust = val; });
      closeSheet(true); render(); A.toast("Saved. Your original photo is unchanged.");
    }).catch(function () { S.sd.busy = false; S.sd.err = "Couldn’t save. Try again."; renderSheet(); });
  }


  // ---------- camera ----------
  var camLoad = null, camPrior = typeof WeakMap === "function" ? new WeakMap() : null;   // a shot -> paths of its earlier attempts
  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function openCamera(fixedAngle) {
    camLoad = camLoad || loadScript("/assets/js/photo-silhouette.js").then(function () { return loadScript("/assets/js/photo-camera.js"); });
    camLoad.then(function () {
      if (sheet && sheet.open) closeSheet(true);
      window.BMCamera.open({
        angle: fixedAngle || firstMissingToday(),
        fixed: !!fixedAngle,
        // the most recent saved photo of an angle (for the silhouette)
        previous: function (angle) {
          var list = S.sessions.slice().reverse();
          for (var i = 0; i < list.length; i++) { var p = photo(list[i].id, angle); if (p) return signed([p.path]).then(function () { return { photo: p, url: url(p.path), maskUrl: p.mask_path ? signed([p.mask_path]).then(function () { return url(p.mask_path); }) : null }; }); }
          return Promise.resolve(null);
        },
        saveMask: function (p, blob) {                                    // keep the outline so it's made only once
          var path = A.user().id + "/" + p.session_id + "_" + p.angle + "_" + rand() + "_m.png";
          return client().then(function (c) {
            return bucket(c).upload(path, blob, { contentType: "image/png", upsert: false }).then(function (u) {
              if (u.error) throw u.error;
              // the database refused the row update: nothing names the mask just uploaded, so it's removed (with the
              // retries). Without a clear answer the update may have committed; an unnamed mask then goes with the reconcile.
              return c.from("progress_photos").update({ mask_path: path }).eq("id", p.id).then(function (r) {
                if (r.error) { var e = failed(r); if (rolledBack(e)) removeFiles(c, A.user().id, [path]); throw e; }
                p.mask_path = path;
              });
            });
          });
        },
        exists: function (angle) { var s = sessionByDate(today()); return !!(s && photo(s.id, angle)); },
        // [{ angle, blob }] -> saved one by one, in order, through the same save and error copy as uploads. A shot
        // replaces today's photo of its angle only when the camera showed it would ('replaces today's').
        save: function (captures) {
          var res = [], date = today();
          var items = captures.map(function (c) {
            var prior = camPrior && camPrior.get(c.blob);
            if (!prior) { prior = []; if (camPrior) camPrior.set(c.blob, prior); }
            var s = sessionByDate(date);
            return { blob: c.blob, angle: c.angle, date: date, source: "camera", captured: new Date().toISOString(), rep: !!(s && photo(s.id, c.angle)), prior: prior };
          });
          var stop = false;
          return preflight(items).then(function (block) {
            return items.reduce(function (pr, it) {
              return pr.then(function () {
                if (stop) return;
                if (block) { res.push({ angle: it.angle, ok: false, msg: block }); return; }
                var one = function (again) {
                  return savePhoto(it).then(function () { it.enc = null; res.push({ angle: it.angle, ok: true }); }, function (e) {
                    return explain(e, it).then(function (out) {
                      if (out.action === "consent" && !again) return askConsent().then(function (yes) { if (yes) return one(true); res.push({ angle: it.angle, ok: false, msg: COPY.fail }); });
                      if (out.action === "invite") { stop = true; res.push({ angle: it.angle, ok: false, msg: "" }); return showInvite(); }
                      res.push({ angle: it.angle, ok: false, msg: out.msg || COPY.fail });
                    });
                  });
                };
                return one(false);
              });
            }, Promise.resolve());
          }).then(function () { if (S.state !== "invite") render(); return res; });
        },
        upload: function () { openSheet("upload", fixedAngle ? { replace: { angle: fixedAngle, date: (sessionById(S.sel) || {}).taken_on || today() } } : {}); }
      });
    }, function () { camLoad = null; A.toast("Couldn’t open the camera. Try again."); });
  }
  function firstMissingToday() {
    var s = sessionByDate(today());
    return ["front", "side", "back"].filter(function (a) { return !(s && photo(s.id, a)); })[0] || "front";
  }

  // ---------- events ----------
  function act(a, b) {
    switch (a) {
      case "angle": S.angle = b.dataset.v; render(); return;
      case "cangle": S.angle = b.dataset.v; render(); return;
      case "pick": S.sel = b.dataset.id; render(); keepThumb(); return;
      case "cpick": S.cmp[S.cmp.active] = b.dataset.id; render(); keepThumb(); return;
      case "cslot": S.cmp.active = b.dataset.v; render(); return;
      case "compare": S.mode = "compare"; cmpDefaults(); render(); return;
      case "view": S.mode = "view"; render(); return;
      case "add": openSheet("add"); return;
      // a date without this angle: 'Add <angle> photo', which never replaces anything
      case "add-angle": { var s = sessionById(S.sel); openSheet("upload", { replace: { angle: S.angle, date: s.taken_on }, adding: true }); return; }
      case "menu": openSheet("menu"); return;
      case "sclose": closeSheet(); return;
      case "camera": openCamera(); return;
      case "upload": openSheet("upload", {}); return;
      case "up-angle": S.sd.items[+b.dataset.i].angle = b.dataset.v; S.sd.items[+b.dataset.i].rep = false; renderSheet(); return;
      case "up-save": saveUploads(); return;
      case "up-retry": {
        var it = S.sd.items[+b.dataset.i]; if (!it || it.state !== "failed") return;
        it.consentAsked = false;
        if (S.sd.running) { it.state = "ready"; S.sd.queue.push(it); renderSheet(); return; }
        it.state = "ready"; saveUploads(); return;
      }
      case "up-remove": removeItem(+b.dataset.i); return;
      case "up-keep": S.sd.ask = false; renderSheet(); return;
      case "up-discard": closeSheet(true); return;
      case "up-stop": stopUploads(); closeSheet(true); render(); return;
      case "up-go": S.sd.stop = false; renderSheet(); return;
      case "m-date": openSheet("date", { date: sessionById(S.sel).taken_on }); return;
      case "date-save": saveDate(); return;
      case "m-adjust": startAdjust(); return;
      case "adj-save": saveAdjust(); return;
      case "adj-reset": S.adjust.x = S.adjust.y = S.adjust.r = 0; S.adjust.s = 1; applyAdjust(); renderSheet(); return;
      case "m-download": download(); return;
      case "zip": exportAll(); return;
      case "m-replace": closeSheet(true); openSheet("add-replace"); replaceChoice(); return;
      case "m-del-photo": openSheet("delete", { what: "photo" }); return;
      case "m-del-session": openSheet("delete", { what: "session" }); return;
      case "del-yes": doDelete(); return;
      case "rep-camera": openCamera(S.angle); return;
      case "rep-upload": { var s3 = sessionById(S.sel); openSheet("upload", { replace: { angle: S.angle, date: s3.taken_on } }); return; }
    }
  }
  function replaceChoice() {
    var s = sessionById(S.sel), isToday = s.taken_on === today();
    sheet.innerHTML = sheetHead("Replace " + NAME[S.angle].toLowerCase() + " photo") + '<p class="ms-note">The new photo takes its place for ' + esc(day(s.taken_on)) + ". The old one is deleted when the new one is saved.</p>" +
      '<div class="pp-addopts">' + (isToday ? '<button type="button" class="btn pf-log" data-act="rep-camera">Take photo</button>' : "") + '<button type="button" class="btn ' + (isToday ? "pp-sec" : "pf-log") + '" data-act="rep-upload">Upload photo</button></div>';
  }

  function keepThumb() { var t = root.querySelector('.pp-th[aria-pressed="true"]'); if (t) t.scrollIntoView({ block: "nearest", inline: "center", behavior: "auto" }); }

  root.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("button"); if (b && root.contains(b) && b.dataset.act) act(b.dataset.act, b); });
  root.addEventListener("input", function (e) {
    var t = e.target; if (!t.dataset.scrub) return;
    var s = S.sessions[+t.value]; if (!s) return;
    if (t.dataset.scrub === "pick") S.sel = s.id; else S.cmp[S.cmp.active] = s.id;
    render(); var r = root.querySelector("[data-scrub]"); if (r) r.focus(); keepThumb();
  });

  // the comparison divider: drag (touch, mouse) or keys; dragging never scrolls the page or changes dates
  var drag = null;
  root.addEventListener("pointerdown", function (e) {
    var f = e.target.closest && e.target.closest(".pp-wipe");
    if (f) { drag = f; f.setPointerCapture(e.pointerId); moveDiv(e); e.preventDefault(); return; }
    var im = S.adjust && e.target.closest && e.target.closest(".pp-viewer .pp-frame");
    if (im) { drag = { adj: true, x0: e.clientX, y0: e.clientY, ax: S.adjust.x, ay: S.adjust.y, w: im.clientWidth, h: im.clientHeight }; im.setPointerCapture(e.pointerId); e.preventDefault(); }
  });
  root.addEventListener("pointermove", function (e) {
    if (!drag) return;
    if (drag.adj) { S.adjust.x = drag.ax + (e.clientX - drag.x0) / drag.w; S.adjust.y = drag.ay + (e.clientY - drag.y0) / drag.h; applyAdjust(); return; }
    moveDiv(e);
  });
  root.addEventListener("pointerup", function () { drag = null; });
  root.addEventListener("pointercancel", function () { drag = null; });
  function moveDiv(e) {
    var r = drag.getBoundingClientRect(), x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100));
    setDiv(x);
  }
  function setDiv(x) {
    S.cmp.x = x; var f = root.querySelector(".pp-wipe"); if (!f) return;
    f.style.setProperty("--x", x + "%");
    var d = f.querySelector(".pp-div"); d.setAttribute("aria-valuenow", Math.round(x)); d.setAttribute("aria-valuetext", Math.round(x) + "% earlier photo");
  }
  root.addEventListener("keydown", function (e) {
    if (!e.target.classList || !e.target.classList.contains("pp-div")) return;
    var k = e.key, x = S.cmp.x;
    if (k === "ArrowLeft" || k === "ArrowDown") x -= 5; else if (k === "ArrowRight" || k === "ArrowUp") x += 5; else if (k === "Home") x = 0; else if (k === "End") x = 100; else if (k === "PageDown") x -= 20; else if (k === "PageUp") x += 20; else return;
    e.preventDefault(); setDiv(Math.max(0, Math.min(100, x)));
  });


  function render() {
    if (!A || !A.enabled || !A.staging) { root.innerHTML = '<div class="pf-box pf-center"><p>Progress photos aren&rsquo;t available yet.</p><p><a class="btn pf-btn" href="/">See the calculators &#9656;</a></p></div>'; return; }
    if (!A.known()) return P.loading(root);
    if (!A.user()) return P.signInPanel(root, A, "Sign in to see your progress photos");
    if (S.state === "invite" && window.BMMembers) return window.BMMembers.inviteOnly(root);   // no longer in the members beta
    if (S.state === "loading") return P.loading(root, "Loading your photos");
    if (S.state === "error") { root.innerHTML = '<div class="pf-box pf-center"><p>Couldn&rsquo;t load your photos.</p><p><button type="button" class="btn pf-btn" data-act="reload">Try again</button></p></div>'; return; }
    root.innerHTML = !S.sessions.length ? viewEmpty() : S.mode === "compare" ? viewCompare() : viewViewer();
    // full-size photos: shown as the thumbnail first, swapped for the full image once its private link is ready
    var need = []; root.querySelectorAll("img[data-path]").forEach(function (i) { if (i.getAttribute("src") !== url(i.dataset.path)) need.push(i.dataset.path); });
    if (need.length) signed(need).then(function () {
      root.querySelectorAll("img[data-path]").forEach(function (i) { var u = url(i.dataset.path); if (u && i.getAttribute("src") !== u) i.src = u; });
    }).catch(function () {});
    if (S.adjust) applyAdjust();
  }
  root.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest('[data-act="reload"]'); if (b) { S.state = "loading"; render(); load().then(render, fail); } });
  function fail() { S.state = "error"; render(); }
  // /progress-photos/#pp-zip (the Settings link to 'Download all photos'): once the page is drawn, go to the button
  function toZip() {
    var b = location.hash === "#pp-zip" && document.getElementById("pp-zip");
    if (b) { b.scrollIntoView({ block: "center" }); b.focus({ preventScroll: true }); }
  }

  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== S.lastUser) { urls = {}; S.state = "loading"; render(); load().then(function () { render(); toZip(); }, fail); }
    if (!uid) { urls = {}; S.sessions = []; S.photos = []; S.state = "loading"; }            // account-scoped data never outlives the account
    S.lastUser = uid;
    if (!uid || S.state !== "loading") render();
  }
  P.whenAuth(function (auth) {
    A = auth; render();
    if (A && A.enabled && A.staging) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
  window.BMPhotos.state = function () { return S; };       // for tests
})();
