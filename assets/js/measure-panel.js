// "Log measurements" (profile): a short form in a sheet (bottom sheet on phones, a compact dialog on wider screens),
// with history, a simple chart and the change next to trend weight, all inside the same sheet. TEST SITE ONLY: it
// needs body_measurements with side/method (staging database). Loaded by profile.js when the button is tapped.
//   - choose measurements once (remembered); only those fields show; blank = no reading, never zero
//   - one date (default today), inches or cm (remembered; switching converts what's typed)
//   - each field shows its last reading as grey text, never prefilled
//   - first time: a small "How to take measurements" note in the sheet; afterwards a "How to measure" link
//   - closing with something typed asks first (inside the sheet, not another popup)
//   - upper arm and thigh: a left and a right reading can both be kept for one day (D37-A)
//   - a save refused for lack of health consent keeps what's typed, asks for consent (BMAuth.healthConsent) and saves
//     it after "I agree"
//   - History: "Download CSV" (every reading)
//   - focus stays on the control you used across re-renders (BMProfile.keepFocus): every control has a stable key
//     (data-act with data-k/data-u/data-id, data-opt + data-val, or an id)
(function () {
  var B = window.BMBody, P = window.BMProfile, esc = P.esc;
  var KEY = "bm.measure.v1";
  var dlg = null, A = null, S = null;
  var IN_APP_DL = "Open this page in Safari or Chrome to download.";   // the approved in-app download line

  function prefs() { try { return JSON.parse(localStorage.getItem(KEY) || "null") || {}; } catch (e) { return {}; } }
  function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(S.pref)); } catch (e) {} }
  function field(kind) { return B.BY[kind]; }
  function today() { return P.todayISO(); }
  function day(d) { return P.day(B.parseDay(d)); }
  function shown(row) { return B.toUnit(+row.value, row.unit, S.pref.unit); }

  function open(auth, opts) {
    A = auth;
    var p = prefs();
    S = { view: "log", loading: true, rows: [], weights: [], wi: null, draft: {}, date: today(), helpOpen: {}, tipsOpen: false, ask: null,
      saving: false, err: "", status: "", dl: "", detail: null, edit: null, confirmDel: null, from: null, to: null,
      pref: { fields: Array.isArray(p.fields) && p.fields.length ? p.fields.filter(function (k) { return B.BY[k]; }) : B.FIELDS.map(function (f) { return f.kind; }),
              side: p.side === "left" ? "left" : "right", unit: p.unit === "cm" ? "cm" : p.unit === "in" ? "in" : null, intro: !!p.intro } };
    if (!dlg) build();
    render();
    dlg.showModal(); fitKeyboard();
    Promise.all([B.loadMeasurements(A), B.loadWeights(A)]).then(function (res) {
      S.rows = res[0]; S.weights = res[1]; S.wi = B.weightIndex(S.weights, today());
      if (!S.pref.unit) { S.pref.unit = S.wi.unit === "kg" ? "cm" : "in"; }
      S.loading = false; render(); focusFirstIfIdle();
      if (opts && opts.view === "history") { S.view = "history"; render(); }
    }, function () { S.loading = false; S.err = "Couldn't load your measurements. Close this and try again."; render(); });
  }

  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "pf-sheet ms-sheet ph-no-capture";
    dlg.setAttribute("aria-labelledby", "ms-title");
    document.body.appendChild(dlg);
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); tryClose(); });          // Esc
    dlg.addEventListener("close", function () { dlg.style.removeProperty("--ms-kb"); backToPage(); });
    if (window.visualViewport) { window.visualViewport.addEventListener("resize", fitKeyboard); window.visualViewport.addEventListener("scroll", fitKeyboard); }
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) return tryClose();                                                // tap outside
      var b = e.target.closest && e.target.closest("button, [data-act]"); if (!b) return;
      act(b.dataset.act, b);
    });
    dlg.addEventListener("input", function (e) {
      var t = e.target;
      if (t.dataset.kind) { S.draft[t.dataset.kind] = t.value; S.status = ""; }
      if (t.name === "ms-date") { S.date = t.value; S.status = ""; refreshLast(); }
      if (t.name === "ms-edit") { S.edit.value = t.value; }
    });
    dlg.addEventListener("change", function (e) {
      var t = e.target;
      if (t.name === "ms-from" || t.name === "ms-to") { S[t.name === "ms-from" ? "from" : "to"] = t.value; render(); }
      if (t.name === "ms-pick") {
        var on = [].map.call(dlg.querySelectorAll("input[name=ms-pick]:checked"), function (x) { return x.value; });
        S.pickErr = on.length ? "" : "Choose at least one.";
        if (on.length) { S.pref.fields = B.FIELDS.map(function (f) { return f.kind; }).filter(function (k) { return on.indexOf(k) >= 0; }); savePrefs(); }
        render();
      }
      if (t.name === "ms-side") { S.pref.side = t.value; savePrefs(); render(); }
    });
    dlg.addEventListener("submit", function (e) {
      e.preventDefault();
      if (e.target.classList.contains("ms-log")) save();
      if (e.target.classList.contains("ms-editform")) saveEdit();
    });
  }
  // After loading: the first field, unless the person has already moved to a control in the sheet (Close, Back) while
  // it loaded, so the load never takes focus away from them.
  function focusFirst() { var i = dlg.querySelector(".ms-log input[data-kind]"); if (i) i.focus({ preventScroll: true }); }
  function focusFirstIfIdle() {
    var a = document.activeElement;
    if (a && a !== dlg && a !== document.body && dlg.contains(a) && !a.hasAttribute("data-focus-fallback")) return;
    focusFirst();
  }
  // iOS shows the on-screen keyboard over the page without resizing it, so a bottom sheet's Save bar can end up under
  // it. While the sheet is open, --ms-kb is the height of the layout viewport's bottom that the visual viewport doesn't
  // show (measure.css lifts the phone sheet by it). Nothing is set without visualViewport, when it covers the whole
  // layout viewport, or while zoomed in (a pinch-zoom shrinks the visual viewport too, with no keyboard).
  function fitKeyboard() {
    var vv = window.visualViewport; if (!dlg) return;
    var kb = vv && dlg.open && Math.abs(vv.scale - 1) < 0.01 ? Math.round(window.innerHeight - (vv.offsetTop + vv.height)) : 0;
    if (kb > 0) dlg.style.setProperty("--ms-kb", kb + "px"); else dlg.style.removeProperty("--ms-kb");
  }
  // The dialog gives focus back to the control that opened it. Opened from a link (?open=measurements) there is none,
  // so focus would drop to the page: it goes to the page's Measurements button, else the page's heading.
  function backToPage() {
    var a = document.activeElement;                       // (some browsers leave it on a control in the closed sheet)
    if (a && a !== document.body && a.isConnected && !dlg.contains(a)) return;
    var el = [].filter.call(document.querySelectorAll('[data-act="measure"]'), function (x) { return x.getClientRects().length; })[0] || document.querySelector("main h1");
    if (!el) return;
    if (el.tagName === "H1" && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }
  function dirty() {
    return Object.keys(S.draft).some(function (k) { return String(S.draft[k] || "").trim() !== ""; }) || !!(S.edit && String(S.edit.value) !== String(S.edit.orig));
  }
  function tryClose() {
    if (S.saving) return;
    if (dirty()) { S.ask = "close"; render(); var k = dlg.querySelector('[data-act="keep"]'); if (k) k.focus(); return; }
    dlg.close();
  }

  function act(a, b) {
    switch (a) {
      case "close": return tryClose();
      case "keep": S.ask = null; render(); return;
      case "discard": S.draft = {}; S.edit = null; S.ask = null; dlg.close(); return;
      case "unit": {
        var to = b.dataset.u; if (to === S.pref.unit) return;
        Object.keys(S.draft).forEach(function (k) {                    // convert what's typed
          var v = parseNum(S.draft[k]); if (v != null) S.draft[k] = String(B.round1(B.toUnit(v, S.pref.unit, to)));
        });
        if (S.edit) { var ev = parseNum(S.edit.value); if (ev != null) S.edit.value = String(B.round1(B.toUnit(ev, S.pref.unit, to))); S.edit.orig = S.edit.value; }
        S.pref.unit = to; savePrefs(); render(); return;
      }
      case "help": S.helpOpen[b.dataset.k] = !S.helpOpen[b.dataset.k]; render(); return;
      case "tips": S.tipsOpen = !S.tipsOpen; render(); return;
      case "intro-ok": S.pref.intro = true; S.tipsOpen = false; savePrefs(); render(); return;
      case "choose": S.view = "choose"; render(); return;
      case "history": S.view = "history"; S.dl = ""; render(); return;
      case "back": S.view = S.view === "detail" ? "history" : "log"; S.edit = null; S.confirmDel = null; render(); return;
      case "detail": S.view = "detail"; S.detail = b.dataset.k; S.from = null; S.to = null; S.edit = null; S.confirmDel = null; render(); return;
      case "edit": { var r = rowById(b.dataset.id); S.edit = { id: r.id, value: String(B.round1(shown(r))) }; S.edit.orig = S.edit.value; S.confirmDel = null; render(); var i = dlg.querySelector("input[name=ms-edit]"); if (i) i.focus(); return; }
      case "edit-cancel": { var ci = S.edit && S.edit.id; S.edit = null; render(); focusRow("edit", ci); return; }
      case "del": S.confirmDel = b.dataset.id; S.edit = null; render(); focusRow("del-yes", b.dataset.id); return;
      case "del-no": { var di = S.confirmDel; S.confirmDel = null; render(); focusRow("del", di); return; }
      case "csv": return downloadCsv();
      case "del-yes": return remove(b.dataset.id);
    }
  }
  // after an edit or delete step, focus that row's control (only while focus is in the sheet)
  function focusRow(a, id) {
    if (!id || !dlg.contains(document.activeElement)) return;
    var n = dlg.querySelector('[data-act="' + a + '"][data-id="' + String(id).replace(/["\\]/g, "") + '"]'); if (n) n.focus({ preventScroll: true });
  }
  function rowById(id) { return S.rows.filter(function (r) { return r.id === id; })[0]; }
  function parseNum(s) { s = String(s == null ? "" : s).trim().replace(",", "."); if (!/^\d{1,3}(\.\d)?$/.test(s)) return null; var v = +s; return v > 0 ? v : null; }
  function limits() { return S.pref.unit === "cm" ? [10, 254] : [4, 100]; }

  // the latest reading taken the same way, before or on a date
  function last(kind, beforeOrOn) {
    var rs = S.rows.filter(function (r) { return B.sameWay(r, kind, S.pref.side) && (!beforeOrOn || r.measured_on <= beforeOrOn); });
    return rs.length ? rs[rs.length - 1] : null;
  }
  // the reading a save on this date would replace: same kind and date, and for upper arm and thigh the same side
  function onDate(kind, date, side) {
    var sided = field(kind) && field(kind).sided;
    return S.rows.filter(function (r) { return r.kind === kind && r.measured_on === date && (!sided || (r.side || null) === (side || null)); })[0] || null;
  }
  // a value and its unit never break apart (\u00a0, a no-break space)
  function lastText(f) {
    var same = onDate(f.kind, S.date, f.sided ? S.pref.side : null);
    if (same && B.sameWay(same, f.kind, S.pref.side)) return "Saved for this date: " + B.fmt(shown(same)) + "\u00a0" + S.pref.unit + ". Saving replaces it.";
    if (same) { var lb = f.label.toLowerCase(); return "This date already has " + (/^[aeiou]/.test(lb) ? "an " : "a ") + lb + " reading " + (same.method ? "taken a different way" : "with no method recorded") + ". Saving replaces it."; }
    var l = last(f.kind);
    return l ? "Last: " + B.fmt(shown(l)) + "\u00a0" + S.pref.unit + " · " + day(l.measured_on) : "No reading yet";
  }
  function refreshLast() {
    S.pref.fields.forEach(function (k) { var el = dlg.querySelector('[data-last="' + k + '"]'); if (el) el.textContent = lastText(field(k)); });
  }
  function fieldName(f) { return f.label + (f.sided ? " (" + S.pref.side + ")" : ""); }

  // ---------- views ----------
  // the title is where focus goes when the control that had it is gone (BMProfile.keepFocus), never the page itself
  function head(title, back) {
    return '<div class="pf-sheet-h ms-h">' + (back ? '<button type="button" class="ms-back" data-act="back" aria-label="Back">&lsaquo; ' + esc(back) + "</button>" : "") +
      '<h2 id="ms-title" tabindex="-1" data-focus-fallback>' + esc(title) + '</h2><button type="button" class="pf-x" data-act="close" aria-label="Close">&times;</button></div>';
  }
  function askBar() {
    return S.ask ? '<div class="ms-ask" role="alert"><p>Discard what you typed?</p><div class="ms-askb"><button type="button" class="btn pf-btn" data-act="keep">Keep editing</button>' +
      '<button type="button" class="ms-link" data-act="discard">Discard</button></div></div>' : "";
  }
  function unitSeg() {
    return '<div class="ms-seg" role="group" aria-label="Unit">' + ["in", "cm"].map(function (u) { return '<button type="button" data-act="unit" data-u="' + u + '" data-unit="' + u + '" aria-pressed="' + (u === S.pref.unit) + '">' + u + "</button>"; }).join("") + "</div>";
  }
  function tipsHTML() { return '<ul class="ms-tips">' + B.TIPS.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>"; }

  function viewLog() {
    var h = head("Measurements") + askBar();
    if (S.loading) return h + '<p class="pf-loading ms-loading">Loading&hellip;</p>';
    if (!S.pref.intro) {
      h += '<section class="ms-intro"><p class="ms-intro-t">How to take measurements</p>' +
        '<button type="button" class="ms-link" data-act="tips" aria-expanded="' + S.tipsOpen + '">' + (S.tipsOpen ? "Hide tips" : "Show tips") + "</button>" +
        (S.tipsOpen ? tipsHTML() : "") + '<button type="button" class="ms-link ms-ok" data-act="intro-ok">Got it</button></section>';
    } else if (S.tipsOpen) h += '<section class="ms-intro">' + tipsHTML() + '<button type="button" class="ms-link" data-act="tips" aria-expanded="true">Hide tips</button></section>';
    h += '<form class="ms-log" novalidate><div class="ms-top"><label class="ms-f"><span>Date</span><input type="date" id="ms-date" name="ms-date" value="' + esc(S.date) + '" max="' + today() + '" min="2000-01-01"></label>' +
      '<div class="ms-f"><span id="ms-unit-l">Unit</span>' + unitSeg() + "</div></div>";
    h += '<ul class="ms-rows">' + S.pref.fields.map(function (k) {
      var f = field(k), id = "ms-in-" + k;
      return '<li class="ms-row"><div class="ms-lab"><label for="' + id + '">' + esc(fieldName(f)) + '</label><span class="ms-how">' + esc(f.how) + "</span>" +
        '<span class="ms-last" data-last="' + k + '">' + esc(lastText(f)) + "</span></div>" +
        '<div class="ms-inwrap"><input id="' + id + '" data-kind="' + k + '" type="text" inputmode="decimal" autocomplete="off" value="' + esc(S.draft[k] || "") + '" aria-describedby="ms-unit-l">' +
        '<span class="ms-u" aria-hidden="true">' + S.pref.unit + '</span><button type="button" class="ms-q" data-act="help" data-k="' + k + '" data-v="' + k + '" aria-expanded="' + !!S.helpOpen[k] + '" aria-label="How to measure ' + esc(f.label) + '">?</button></div>' +
        (S.helpOpen[k] ? '<p class="ms-help">' + esc(f.help) + (f.sided ? " Always the same side: " + S.pref.side + "." : "") + "</p>" : "") + "</li>";
    }).join("") + "</ul>";
    // A19 (the Save-only bar): Save sits in a bar at the end of the form, kept in view at the bottom of the sheet while
    // the rows scroll (sticky), the way the upload sheet's Save bar is. The bar holds only Save, with its error or
    // status line above it when there is one. Being the form's last child, Save comes right after the last field (and
    // its help) in the keyboard order and Enter in a field still saves. History, Choose measurements, How to measure and
    // the privacy note stay in the scrolling area under the form.
    h += '<div class="ms-bar">' + (S.err ? '<p class="pf-err" role="alert">' + esc(S.err) + "</p>" : "") + (S.status ? '<p class="ms-status" role="status">' + esc(S.status) + "</p>" : "") +
      '<button type="submit" class="btn pf-log ms-save"' + (S.saving ? " disabled" : "") + ">" + (S.saving ? "Saving&hellip;" : "Save measurements") + "</button></div></form>";
    h += '<p class="ms-foot"><button type="button" class="ms-link" data-act="history">History</button><button type="button" class="ms-link" data-act="choose">Choose measurements</button>' +
      (S.pref.intro && !S.tipsOpen ? '<button type="button" class="ms-link" data-act="tips">How to measure</button>' : "") + "</p>" +
      '<p class="pf-note ms-private">Private to your account. Never used for analytics or ads.</p>';   // F10
    return h;
  }

  function viewChoose() {
    var h = head("Choose measurements", "Back");
    h += '<p class="ms-note">Only the ones you pick show in the form. Each is always taken the same way.</p><fieldset class="ms-pick"><legend class="sr-only">Measurements</legend>' +
      B.FIELDS.map(function (f) {
        return '<label class="ms-check"><input type="checkbox" name="ms-pick" value="' + f.kind + '" data-opt="pick" data-val="' + f.kind + '"' + (S.pref.fields.indexOf(f.kind) >= 0 ? " checked" : "") + "><span><b>" + esc(f.label) + "</b><small>" + esc(f.how) + "</small></span></label>";
      }).join("") + "</fieldset>" + (S.pickErr ? '<p class="pf-err" role="alert">' + esc(S.pickErr) + "</p>" : "");
    h += '<fieldset class="ms-sides"><legend>Upper arm and thigh: which side</legend>' + ["left", "right"].map(function (s) {
      return '<label class="ms-radio"><input type="radio" name="ms-side" value="' + s + '" data-opt="side" data-val="' + s + '"' + (S.pref.side === s ? " checked" : "") + "> " + (s === "left" ? "Left" : "Right") + "</label>";
    }).join("") + '<p class="ms-note">Keep it the same every time. Readings from the other side are kept but not mixed into your charts.</p></fieldset>';
    return h + '<button type="button" class="btn pf-log" data-act="back">Done</button>';
  }

  function viewHistory() {
    var h = head("History", "Back");
    var kinds = B.FIELDS.filter(function (f) { return S.rows.some(function (r) { return r.kind === f.kind; }); });
    if (!kinds.length) return h + '<p class="ms-note">Nothing saved yet. Your measurements will show up here.</p>';
    return h + '<ul class="ms-list">' + kinds.map(function (f) {
      var l = last(f.kind), n = S.rows.filter(function (r) { return B.sameWay(r, f.kind, S.pref.side); }).length;
      return '<li><button type="button" class="ms-item" data-act="detail" data-k="' + f.kind + '" data-v="' + f.kind + '"><span><b>' + esc(fieldName(f)) + "</b><small>" +
        (l ? esc(B.fmt(shown(l)) + " " + S.pref.unit + " · " + day(l.measured_on) + " · " + n + (n === 1 ? " reading" : " readings")) : "None taken this way yet") + "</small></span><span aria-hidden=\"true\">&rsaquo;</span></button></li>";
    }).join("") + "</ul>" + '<p class="ms-foot"><button type="button" class="ms-link ms-csv" data-act="csv">Download CSV</button></p>' +
      (A && A.inApp ? '<p class="ms-status ms-dlst" role="status">' + esc(S.dl || "") + "</p>" : "");   // in-app browsers only (downloadCsv)
  }

  // ---------- export ----------
  // Every reading, oldest first, as stored: date, measurement, side, method, value, unit. A cell that starts with
  // = + - or @ gets a leading apostrophe so a spreadsheet never runs it as a formula.
  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // a spreadsheet would read these as a formula
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvText(rows) {
    var out = [["date", "measurement", "side", "method", "value", "unit"]].concat(rows.map(function (r) { return [r.measured_on, r.kind, r.side, r.method, r.value, r.unit]; }));
    return out.map(function (line) { return line.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }
  // a file through the share sheet, as profile.js's data export does: "shared", "cancelled" (the person closed the
  // sheet: AbortError) or "unavailable" (no file sharing here, or it failed)
  function shareFile(blob, name, type) {
    var file = null; try { file = new File([blob], name, { type: type }); } catch (e) {}
    if (!file || !navigator.share || (navigator.canShare && !navigator.canShare({ files: [file] }))) return Promise.resolve("unavailable");
    return new Promise(function (res) { res(navigator.share({ files: [file], title: name })); })
      .then(function () { return "shared"; }, function (e) { return e && e.name === "AbortError" ? "cancelled" : "unavailable"; });
  }
  // the in-app download line under Download CSV, changed in place so the role=status line announces it
  function csvLine() { var n = dlg && dlg.querySelector(".ms-dlst"); if (n) n.textContent = S.dl; }
  function downloadCsv() {
    var name = "bodymath-measurements-" + today() + ".csv", blob = new Blob([csvText(S.rows)], { type: "text/csv;charset=utf-8" });
    if (A && A.inApp) {
      // in-app browsers (Instagram, TikTok) ignore a[download] on a blob: share the file, or say where it can be downloaded
      S.dl = ""; csvLine();
      shareFile(blob, name, "text/csv").then(function (r) { if (S && r === "unavailable") { S.dl = IN_APP_DL; csvLine(); } });
      return;
    }
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name; a.hidden = true;
    dlg.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  function chart(list) {
    if (list.length < 2) return "";
    var W = 320, H = 130, px = 10, py = 14, vs = list.map(shown), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if (hi - lo < 0.5) { lo -= 0.25; hi += 0.25; }
    var t0 = B.parseDay(list[0].measured_on).getTime(), t1 = B.parseDay(list[list.length - 1].measured_on).getTime(), dt = Math.max(1, t1 - t0);
    var pts = list.map(function (r, i) { return [px + (W - 2 * px) * (B.parseDay(r.measured_on).getTime() - t0) / dt, py + (H - 2 * py) * (1 - (vs[i] - lo) / (hi - lo))]; });
    var path = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
    return '<figure class="ms-chart"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(list.length + " readings from " + day(list[0].measured_on) + " to " + day(list[list.length - 1].measured_on) + ", between " + B.fmt(lo) + " and " + B.fmt(hi) + " " + S.pref.unit) + '">' +
      '<line x1="0" x2="' + W + '" y1="' + (H - 1) + '" y2="' + (H - 1) + '" class="ms-axis"/><path d="' + path + '" class="ms-line"/>' +
      pts.map(function (p) { return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5" class="ms-dot"/>'; }).join("") + "</svg>" +
      '<figcaption><span>' + esc(day(list[0].measured_on)) + "</span><span>" + esc(B.fmt(lo) + "–" + B.fmt(hi) + " " + S.pref.unit) + "</span><span>" + esc(day(list[list.length - 1].measured_on)) + "</span></figcaption></figure>";
  }

  function summary(f, list) {
    if (!list.length) return "";
    if (list.length < 2) return '<p class="ms-sum">Latest: <b>' + esc(B.fmt(shown(list[0])) + " " + S.pref.unit) + "</b> · " + esc(day(list[0].measured_on)) + "</p>";
    var dates = list.map(function (r) { return r.measured_on; });
    var from = S.from && dates.indexOf(S.from) >= 0 ? S.from : dates[0], to = S.to && dates.indexOf(S.to) >= 0 ? S.to : dates[dates.length - 1];
    if (from > to) { var x = from; from = to; to = x; }
    var a = list.filter(function (r) { return r.measured_on === from; })[0], b = list.filter(function (r) { return r.measured_on === to; })[0];
    var days = B.dayDiff(from, to), parts = ["Over " + B.span(days), f.label + " " + B.signed(shown(b) - shown(a), S.pref.unit)];
    var ta = S.wi && S.wi.trendAt(from), tb = S.wi && S.wi.trendAt(to);
    if (ta != null && tb != null) parts.push("Trend weight " + B.signed(tb - ta, S.wi.unit));
    var opt = function (sel) { return dates.map(function (d) { return '<option value="' + d + '"' + (d === sel ? " selected" : "") + ">" + esc(day(d)) + "</option>"; }).join(""); };
    return '<div class="ms-sumbox"><p class="ms-sum">' + parts.map(esc).join(" · ") + "</p>" +
      '<div class="ms-range"><label class="ms-f"><span>From</span><select id="ms-from" name="ms-from">' + opt(from) + '</select></label><label class="ms-f"><span>To</span><select id="ms-to" name="ms-to">' + opt(to) + "</select></label></div>" +
      '<p class="ms-note">' + esc(day(from) + " to " + day(to) + " (" + days + (days === 1 ? " day" : " days") + ")") + (ta == null || tb == null ? ". Trend weight isn’t available for both dates." : ". Trend weight from your weight tracker, on the same dates.") + "</p></div>";
  }

  function viewDetail() {
    var f = field(S.detail), h = head(fieldName(f), "History");
    var all = S.rows.filter(function (r) { return r.kind === f.kind; }).slice().reverse();
    var list = S.rows.filter(function (r) { return B.sameWay(r, f.kind, S.pref.side); });
    h += '<p class="ms-note">' + esc(f.how) + "</p>" + chart(list) + summary(f, list);
    h += '<ul class="ms-ent">' + all.map(function (r) {
      var other = !B.sameWay(r, f.kind, S.pref.side), lbl = B.wayLabel(r);
      if (S.edit && S.edit.id === r.id) {
        return '<li><form class="ms-editform" novalidate><span class="ms-d">' + esc(day(r.measured_on)) + '</span><label class="sr-only" for="ms-edit">New value</label><input id="ms-edit" name="ms-edit" type="text" inputmode="decimal" value="' + esc(S.edit.value) + '"><span>' + S.pref.unit + "</span>" +
          '<button type="submit" class="btn pf-btn ms-sm">Save</button><button type="button" class="ms-link" data-act="edit-cancel">Cancel</button></form>' + (S.editErr ? '<p class="pf-err" role="alert">' + esc(S.editErr) + "</p>" : "") + "</li>";
      }
      if (S.confirmDel === r.id) {
        return '<li class="ms-confirm"><span>Delete ' + esc(day(r.measured_on)) + "?</span><button type=\"button\" class=\"btn pf-btn ms-sm\" data-act=\"del-yes\" data-id=\"" + r.id + '">Delete</button><button type="button" class="ms-link" data-act="del-no">Keep</button></li>';
      }
      return '<li' + (other ? ' class="ms-other"' : "") + '><span class="ms-d">' + esc(day(r.measured_on)) + "</span><b>" + esc(B.fmt(shown(r)) + " " + S.pref.unit) + "</b>" +
        (lbl ? '<small class="ms-way">' + esc(lbl) + (other ? ", not in the chart" : "") + "</small>" : "<small></small>") +
        '<span class="ms-acts"><button type="button" class="ms-link" data-act="edit" data-id="' + r.id + '">Edit</button><button type="button" class="ms-link" data-act="del" data-id="' + r.id + '">Delete</button></span></li>';
    }).join("") + "</ul>";
    return h;
  }

  function render() {
    if (!dlg) return;
    var html = S.view === "choose" ? viewChoose() : S.view === "history" ? askBar() + viewHistory() : S.view === "detail" ? askBar() + viewDetail() : viewLog();
    P.keepFocus(dlg, function () { var y = dlg.scrollTop; dlg.innerHTML = html; dlg.scrollTop = y; });
  }

  // ---------- saving ----------
  function save(retry) {
    if (S.saving) return;
    S.err = ""; S.status = "";
    var d = S.date, lim = limits(), rows = [], bad = null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today() || d < "2000-01-01") { S.err = "Pick a date up to today."; render(); return; }
    S.pref.fields.forEach(function (k) {
      var raw = String(S.draft[k] || "").trim(); if (!raw) return;
      var v = parseNum(raw), f = field(k);
      if (v == null || v < lim[0] || v > lim[1]) { bad = bad || k; return; }
      rows.push({ user_id: A.user().id, kind: k, measured_on: d, value: v, unit: S.pref.unit, side: f.sided ? S.pref.side : null, method: f.method });
    });
    if (bad) { S.err = field(bad).label + ": enter a number between " + lim[0] + " and " + lim[1] + " " + S.pref.unit + "."; render(); var i = dlg.querySelector('[data-kind="' + bad + '"]'); if (i) i.focus(); return; }
    if (!rows.length) { if (S.status) return; S.err = "Type at least one measurement. Leave the others blank."; render(); focusFirst(); return; }   // (a second tap right after saving does nothing)
    S.saving = true; render();
    A.client().then(function (c) {
      return c.from("body_measurements").upsert(rows, { onConflict: "user_id,kind,side,measured_on" }).select("id, kind, measured_on, value, unit, side, method");   // health data: a consent refusal asks below (C29)
    }).then(function (r) {
      if (r.error) throw r.error;
      (r.data || rows).forEach(function (s) { S.rows = S.rows.filter(function (x) { return !(x.kind === s.kind && x.measured_on === s.measured_on && (x.side || null) === (s.side || null)); }).concat([s]); });
      S.rows.sort(function (a, b) { return a.measured_on < b.measured_on ? -1 : a.measured_on > b.measured_on ? 1 : 0; });
      S.saving = false; S.draft = {};
      S.status = "Saved " + rows.map(function (x) { return field(x.kind).label.toLowerCase(); }).join(", ") + " for " + day(d) + ".";
      render();
      if (A.xpCheck) A.xpCheck("Measurement recorded");
      document.dispatchEvent(new CustomEvent("bm:measurements-saved"));
    }).catch(function (e) {
      S.saving = false;
      // no health consent yet (C29): what's typed stays; ask once, then save the same readings again
      if (window.BMErrors && BMErrors.kind(e) === "consent" && !retry) {
        render();
        return askHealth().then(function (yes) {
          if (yes) return save(true);
          S.status = "Saving measurements to your account needs your OK first."; render();
        });
      }
      // the database's future-date guard (F5: hint measure_future_date, e.g. a device clock ahead of the server)
      S.err = e && e.hint === "measure_future_date" ? "Pick a date up to today." : "Couldn't save just now. Nothing was saved. Try again."; render();
    });
  }
  // the health-consent sheet (BMAuth.healthConsent, X6); resolves true once agreed
  function askHealth() {
    var ask = A && A.healthConsent;
    if (typeof ask !== "function") return Promise.resolve(false);
    return Promise.resolve().then(function () { return ask.call(A, { again: true }); }).then(function (y) { return y === true; }, function () { return false; });
  }
  function saveEdit() {
    var r = rowById(S.edit.id), v = parseNum(S.edit.value), lim = limits();
    S.editErr = "";
    if (v == null || v < lim[0] || v > lim[1]) { S.editErr = "Enter a number between " + lim[0] + " and " + lim[1] + " " + S.pref.unit + "."; render(); return; }
    A.client().then(function (c) { return A.consentRetry(function () { return c.from("body_measurements").update({ value: v, unit: S.pref.unit }).eq("id", r.id).select("id, kind, measured_on, value, unit, side, method"); }); }).then(function (res) {
      if (res.error) throw res.error;
      var s = (res.data && res.data[0]) || Object.assign({}, r, { value: v, unit: S.pref.unit });
      S.rows = S.rows.map(function (x) { return x.id === r.id ? s : x; }); S.edit = null; render(); focusRow("edit", r.id); A.toast("Updated.");
    }).catch(function (e) { S.editErr = e && e.consentDeclined ? "" : "Couldn't save just now. Try again."; render(); });
  }
  function remove(id) {
    A.client().then(function (c) { return c.from("body_measurements").delete().eq("id", id); }).then(function (res) {
      if (res.error) throw res.error;
      S.rows = S.rows.filter(function (x) { return x.id !== id; }); S.confirmDel = null; render(); A.toast("Deleted.");
    }).catch(function () { A.toast("Couldn't delete that. Try again."); });
  }

  window.BMMeasurePanel = { open: open, isOpen: function () { return !!(dlg && dlg.open); } };
})();
