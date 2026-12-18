// Progress photos (/progress-photos/). TEST SITE ONLY: needs the staging database's progress_photo_sessions,
// progress_photos and the private "progress-photos" Storage bucket (007_photos_measurements.sql).
//   - one dated session holds optional Front / Side / Back photos; nothing else is required to save photos
//   - a large portrait viewer, an angle selector, the date with the trend weight from the existing weight tracker
//     (or that day's scale weight) and any measurements from that exact date, and a timeline of saved sessions
//   - Compare: two dates, the same angle, in one frame with a draggable divider
//   - photos are private (owner-only rows and files, short-lived signed links), kept as taken; position, size and
//     rotation adjustments are saved as numbers and applied when shown
// The camera (photo-camera.js) and the silhouette maker (photo-silhouette.js) load only when used.
(function () {
  var root = document.getElementById("photos");
  var P = window.BMProfile, B = window.BMBody, esc = P.esc, A = null;
  var BUCKET = "progress-photos", ANGLES = [["front", "Front"], ["side", "Side"], ["back", "Back"]], NAME = { front: "Front", side: "Side", back: "Back" };
  var S = { state: "loading", sessions: [], photos: [], ms: [], weights: [], wi: null, sel: null, angle: "front", mode: "view",
    cmp: { a: null, b: null, x: 50, active: "b" }, sheet: null, adjust: null, lastUser: null };
  var urls = {};                                    // path -> { url, exp }: short-lived signed links, this page only

  // ---------- helpers ----------
  function today() { return P.todayISO(); }
  function day(d) { return P.day(B.parseDay(d)); }
  function rand() { return Math.random().toString(36).slice(2, 10); }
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

  // ---------- loading ----------
  function load() {
    // every row, page by page, through the shared pager (assets/js/fetch-all.js, loaded before this file)
    var all = window.BMFetchAll;
    if (typeof all !== "function") return Promise.reject(new Error("fetch-all.js not loaded"));
    return client().then(function (c) {
      return Promise.all([
        all(function () { return c.from("progress_photo_sessions").select("id, taken_on"); }, ["taken_on", "id"]),
        all(function () { return c.from("progress_photos").select("id, session_id, angle, path, thumb_path, mask_path, width, height, adjust, source, captured_at, created_at"); }, ["id"]),
        B.loadMeasurements(A), B.loadWeights(A)
      ]);
    }).then(function (res) {
      S.sessions = res[0]; S.photos = res[1]; S.ms = res[2]; S.weights = res[3];
      sortSessions(); S.wi = B.weightIndex(S.weights, today());
      var last = S.sessions[S.sessions.length - 1];
      if (!S.sel || !sessionById(S.sel)) S.sel = last ? last.id : null;
      if (S.sel && !photo(S.sel, S.angle)) { var any = photosOf(S.sel)[0]; if (any) S.angle = any.angle; }
      S.state = "ready";
      return signed(S.photos.map(function (p) { return p.thumb_path; }));
    });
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
  function note() { return '<p class="pf-note pp-foot">Only you can see these. <a href="/profile/">Back to your profile</a></p>'; }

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
    if (!force && S.sheet === "upload" && (S.sd.items || []).some(function (i) { return i.state === "uploading"; })) return;     // finish first
    if (!force && S.sheet === "upload" && (S.sd.items || []).some(function (i) { return i.state === "ready" || i.state === "failed"; }) && !S.sd.ask) { S.sd.ask = true; renderSheet(); return; }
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
  function uploadHTML() {
    var d = S.sd, items = d.items || [];
    var h = sheetHead(d.replace ? "Replace " + NAME[d.replace.angle].toLowerCase() + " photo" : "Upload photos");
    if (d.ask) h += '<div class="ms-ask" role="alert"><p>Close without saving these photos?</p><div class="ms-askb"><button type="button" class="btn pf-btn" data-act="up-keep">Keep</button><button type="button" class="ms-link" data-act="up-discard">Close</button></div></div>';
    h += '<label class="btn pp-sec pp-pick">' + (items.length ? "Choose different photos" : "Choose photos") + '<input type="file" accept="image/*"' + (d.replace ? "" : " multiple") + ' class="sr-only" data-files></label>';
    if (!items.length) return h + '<p class="ms-note">JPEG, PNG or HEIC from your camera roll. ' + (d.replace ? "" : "Pick up to 3: front, side and back.") + "</p>";
    h += '<ul class="pp-up">' + items.map(function (it, i) {
      var conflict = !d.replace && it.date && it.angle && existingFor(it.date, it.angle);
      return '<li class="pp-ui ' + it.state + '"><img src="' + esc(it.preview) + '" alt=""><div class="pp-uif">' +
        (d.replace ? '<p class="ms-note">' + esc(NAME[d.replace.angle] + " · " + day(d.replace.date)) + "</p>" :
          '<div class="pp-seg pp-seg-s" role="group" aria-label="Angle for photo ' + (i + 1) + '">' + ANGLES.map(function (a) { return '<button type="button" data-act="up-angle" data-i="' + i + '" data-v="' + a[0] + '" aria-pressed="' + (it.angle === a[0]) + '">' + a[1] + "</button>"; }).join("") + "</div>" +
          '<label class="ms-f"><span>' + (it.exif ? "Date taken (from the photo)" : "When was this taken?") + '</span><input type="date" data-i="' + i + '" name="up-date" value="' + esc(it.date || "") + '" max="' + today() + '" min="2000-01-01" required></label>') +
        (conflict ? '<label class="pp-rep"><input type="checkbox" data-i="' + i + '" name="up-rep"' + (it.rep ? " checked" : "") + "> Replace the " + NAME[it.angle].toLowerCase() + " photo already saved for " + esc(day(it.date)) + "</label>" : "") +
        '<p class="pp-ust" role="status">' + esc(it.state === "uploading" ? "Uploading…" : it.state === "saved" ? "Saved" : it.state === "failed" ? "Didn’t upload. " + (it.err || "") : it.err || "") + "</p>" +
        (it.state === "failed" ? '<button type="button" class="ms-link" data-act="up-retry" data-i="' + i + '">Retry</button>' : "") + "</div></li>";
    }).join("") + "</ul>";
    var busy = items.some(function (x) { return x.state === "uploading"; }), left = items.filter(function (x) { return x.state !== "saved"; }).length;
    h += (d.err ? '<p class="pf-err" role="alert">' + esc(d.err) + "</p>" : "") +
      (left ? '<button type="button" class="btn pf-log" data-act="up-save"' + (busy ? " disabled" : "") + ">" + (busy ? "Saving&hellip;" : "Save photos") + "</button>" : '<button type="button" class="btn pf-log" data-act="sclose">Done</button>');
    return h;
  }
  function existingFor(date, angle) { var s = sessionByDate(date); return s ? photo(s.id, angle) : null; }
  function onSheetChange(e) {
    var t = e.target, d = S.sd;
    if (t.dataset.files != null) return pickFiles(t.files);
    if (t.name === "up-date") { d.items[+t.dataset.i].date = t.value; d.items[+t.dataset.i].err = ""; renderSheet(); }
    if (t.name === "up-rep") { d.items[+t.dataset.i].rep = t.checked; }
    if (t.name === "pp-date") { d.date = t.value; }
  }
  function pickFiles(files) {
    var d = S.sd, list = [].slice.call(files || [], 0, d.replace ? 1 : 3);
    d.items = []; d.err = ""; d.ask = false;
    var taken = {};
    Promise.all(list.map(function (f, i) {
      return exifDate(f).then(function (ex) {
        var angle = d.replace ? d.replace.angle : ANGLES.map(function (a) { return a[0]; }).filter(function (a) { return !taken[a]; })[0] || "front";
        taken[angle] = 1;
        return { file: f, preview: URL.createObjectURL(f), angle: angle, date: d.replace ? d.replace.date : ex ? ex.date : "", exif: ex, captured: ex ? ex.at : null, state: "ready", rep: !!d.replace };
      });
    })).then(function (items) { d.items = items; renderSheet(); });
  }
  function saveUploads() {
    var d = S.sd, bad = null;
    d.items.forEach(function (it) {
      if (it.state === "saved") return;
      it.err = "";
      if (!it.date || it.date > today() || it.date < "2000-01-01") { it.err = "Pick the date this was taken."; bad = bad || it; }
      else if (!d.replace && existingFor(it.date, it.angle) && !it.rep) { it.err = "Tick Replace, or pick another angle or date."; bad = bad || it; }
    });
    var keys = d.items.filter(function (x) { return x.state !== "saved"; }).map(function (x) { return x.date + "|" + x.angle; });
    if (keys.some(function (k, i) { return keys.indexOf(k) !== i; })) { d.err = "Two photos have the same date and angle."; renderSheet(); return; }
    d.err = "";
    if (bad) { renderSheet(); return; }
    var queue = d.items.filter(function (x) { return x.state !== "saved"; });
    function next() {
      var it = queue.shift(); if (!it) { renderSheet(); render(); return; }
      it.state = "uploading"; renderSheet();
      savePhoto(it.file, it.angle, it.date, "upload", it.captured).then(function () { it.state = "saved"; }, function (e) { it.state = "failed"; it.err = e && e.userMsg || "Check your connection and retry."; })
        .then(next);
    }
    next();
  }

  // read the date the photo was taken from its EXIF data (JPEG); null when there's none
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
      var i0 = ifd(t + u32(t + 4)), dt = null;
      if (i0[0x8769]) { var ex = ifd(t + i0[0x8769].val); dt = str(ex[0x9003]) || str(ex[0x9004]); }
      dt = dt || str(i0[0x0132]);
      var m = dt && /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})/.exec(dt);
      if (!m || +m[1] < 2000) return null;
      return { date: m[1] + "-" + m[2] + "-" + m[3], at: m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5] + ":00" };
    }
  }

  // ---------- saving a photo (from a file or the camera) ----------
  // resize to sensible limits (2000 px long side, thumbnail 360 px), keep the whole image (no crop), JPEG
  function encode(blob) {
    var dec = window.createImageBitmap ? createImageBitmap(blob, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(blob); }) :
      new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = URL.createObjectURL(blob); });
    return dec.then(function (bmp) {
      var w = bmp.width, h = bmp.height;
      function out(max, q) {
        var k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error("encode")); }, "image/jpeg", q); });
      }
      return Promise.all([out(2000, 0.9), out(360, 0.8)]).then(function (r) { return { full: r[0], thumb: r[1], w: Math.round(w * Math.min(1, 2000 / Math.max(w, h))), h: Math.round(h * Math.min(1, 2000 / Math.max(w, h))) }; });
    }, function () { var e = new Error("decode"); e.userMsg = "This file couldn’t be opened as a photo."; throw e; });
  }
  function ensureSession(c, date) {
    var s = sessionByDate(date);
    if (s) return Promise.resolve(s);
    return c.from("progress_photo_sessions").insert({ user_id: A.user().id, taken_on: date }).select("id, taken_on").then(function (r) {
      if (r.error) {
        return c.from("progress_photo_sessions").select("id, taken_on").eq("taken_on", date).then(function (q) {
          if (q.error || !q.data || !q.data[0]) throw r.error; return q.data[0];
        });
      }
      return r.data[0];
    }).then(function (row) { if (!sessionById(row.id)) { S.sessions.push(row); sortSessions(); } return row; });
  }
  function savePhoto(blob, angle, date, source, capturedAt) {
    var uid = A.user().id, made = [], cRef;
    return Promise.all([encode(blob), client()]).then(function (r) {
      var enc = r[0], c = cRef = r[1];
      return ensureSession(c, date).then(function (sess) {
        var base = uid + "/" + sess.id + "_" + angle + "_" + rand(), path = base + ".jpg", tpath = base + "_t.jpg";
        return bucket(c).upload(path, enc.full, { contentType: "image/jpeg", upsert: false }).then(function (u) {
          if (u.error) throw u.error; made.push(path);
          return bucket(c).upload(tpath, enc.thumb, { contentType: "image/jpeg", upsert: false });
        }).then(function (u) {
          if (u.error) throw u.error; made.push(tpath);
          var old = photo(sess.id, angle);
          var row = { path: path, thumb_path: tpath, mask_path: null, width: enc.w, height: enc.h, adjust: {}, source: source, captured_at: capturedAt || null };
          var q = old ? c.from("progress_photos").update(row).eq("id", old.id) : c.from("progress_photos").insert(Object.assign({ user_id: uid, session_id: sess.id, angle: angle }, row));
          return q.select("id, session_id, angle, path, thumb_path, mask_path, width, height, adjust, source, captured_at, created_at").then(function (res) {
            if (res.error) throw res.error;
            var saved = res.data[0];
            S.photos = S.photos.filter(function (p) { return !(p.session_id === sess.id && p.angle === angle); }).concat([saved]);
            if (old) bucket(c).remove([old.path, old.thumb_path].concat(old.mask_path ? [old.mask_path] : [])).catch(function () {});   // the replaced files
            S.sel = sess.id; S.angle = angle;
            urls[path] = urls[tpath] = null;
            return signed([path, tpath]);
          });
        });
      });
    }).catch(function (e) {
      window.BMReport && window.BMReport("photo_upload", { stage: "upload", status: e && e.status, code: e && e.code });
      if (made.length && cRef) bucket(cRef).remove(made).catch(function () {});        // nothing half-saved
      throw e;
    });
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
  function saveDate() {
    var d = S.sd, sess = sessionById(S.sel), nd = d.date || sess.taken_on;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nd) || nd > today() || nd < "2000-01-01") { d.err = "Pick a date up to today."; renderSheet(); return; }
    if (nd === sess.taken_on) return closeSheet(true);
    if (sessionByDate(nd)) { d.err = "You already have photos for " + day(nd) + ". Pick another date."; renderSheet(); return; }
    d.busy = true; renderSheet();
    client().then(function (c) { return c.from("progress_photo_sessions").update({ taken_on: nd }).eq("id", sess.id).select("id, taken_on"); }).then(function (r) {
      if (r.error) throw r.error;
      sess.taken_on = nd; sortSessions(); closeSheet(true); render(); A.toast("Date changed.");
    }).catch(function () { d.busy = false; d.err = "Couldn’t change the date. Try again."; renderSheet(); });
  }
  function doDelete() {
    var d = S.sd, sess = sessionById(S.sel), list = d.what === "session" ? photosOf(sess.id) : [photo(sess.id, S.angle)];
    var last = d.what === "session" || photosOf(sess.id).length === 1;
    d.busy = true; d.err = ""; renderSheet();
    client().then(function (c) {
      var q = last ? c.from("progress_photo_sessions").delete().eq("id", sess.id) : c.from("progress_photos").delete().eq("id", list[0].id);
      return q.then(function (r) {
        if (r.error) throw r.error;
        var files = []; list.forEach(function (p) { files.push(p.path, p.thumb_path); if (p.mask_path) files.push(p.mask_path); });
        return bucket(c).remove(files).catch(function () {});           // the account wipe catches anything left
      });
    }).then(function () {
      var ids = list.map(function (p) { return p.id; });
      S.photos = S.photos.filter(function (p) { return ids.indexOf(p.id) < 0; });
      if (last) { S.sessions = S.sessions.filter(function (s) { return s.id !== sess.id; }); var l = S.sessions[S.sessions.length - 1]; S.sel = l ? l.id : null; }
      closeSheet(true); render(); A.toast("Deleted.");
    }).catch(function (e) { window.BMReport && window.BMReport("photo_delete", { stage: "delete", status: e && e.status }); d.busy = false; d.err = "Couldn’t delete just now. Nothing was removed. Try again."; renderSheet(); });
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
  var camLoad = null;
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
              return c.from("progress_photos").update({ mask_path: path }).eq("id", p.id).then(function (r) { if (r.error) throw r.error; p.mask_path = path; });
            });
          });
        },
        exists: function (angle) { var s = sessionByDate(today()); return !!(s && photo(s.id, angle)); },
        save: function (captures) {                                       // [{ angle, blob }] -> saved one by one, in order
          var res = [];
          return captures.reduce(function (pr, c) {
            return pr.then(function () { return savePhoto(c.blob, c.angle, today(), "camera", new Date().toISOString()).then(function () { res.push({ angle: c.angle, ok: true }); }, function () { res.push({ angle: c.angle, ok: false }); }); });
          }, Promise.resolve()).then(function () { render(); return res; });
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
      case "add-angle": { var s = sessionById(S.sel); openSheet("upload", { replace: { angle: S.angle, date: s.taken_on } }); return; }
      case "menu": openSheet("menu"); return;
      case "sclose": closeSheet(); return;
      case "camera": openCamera(); return;
      case "upload": openSheet("upload", {}); return;
      case "up-angle": S.sd.items[+b.dataset.i].angle = b.dataset.v; S.sd.items[+b.dataset.i].rep = false; renderSheet(); return;
      case "up-save": saveUploads(); return;
      case "up-retry": S.sd.items[+b.dataset.i].state = "ready"; saveUploads(); return;
      case "up-keep": S.sd.ask = false; renderSheet(); return;
      case "up-discard": closeSheet(true); return;
      case "m-date": openSheet("date", { date: sessionById(S.sel).taken_on }); return;
      case "date-save": saveDate(); return;
      case "m-adjust": startAdjust(); return;
      case "adj-save": saveAdjust(); return;
      case "adj-reset": S.adjust.x = S.adjust.y = S.adjust.r = 0; S.adjust.s = 1; applyAdjust(); renderSheet(); return;
      case "m-download": download(); return;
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

  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== S.lastUser) { urls = {}; S.state = "loading"; render(); load().then(render, fail); }
    if (!uid) { urls = {}; S.sessions = []; S.photos = []; S.state = "loading"; }            // account-scoped data never outlives the account
    S.lastUser = uid;
    if (!uid || S.state !== "loading") render();
  }
  P.whenAuth(function (auth) {
    A = auth; render();
    if (A && A.enabled && A.staging) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
  window.BMPhotos = { state: function () { return S; } };       // for tests
})();
