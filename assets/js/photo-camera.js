// The in-page camera for progress photos (loaded only when "Take photo" is tapped). Video only, never the microphone.
//   top: Close and the angle. Then a row of labelled tools: Timer (Off / 3s / 5s / 10s, default 10s, remembered),
//   Guides (on/off), Move (the lines) and Outline (the silhouette). Then the shutter ("Take photo") and Flip.
//   Every control is at least 48x48 and shows a word under or beside its icon (T3: on a real iPhone the unlabelled
//   glyphs were too small to read); toggles show their state with aria-pressed, a pale fill and a check, never colour
//   alone. Nothing sits over the middle of the preview, where the person stands.
//   - Guides: thin eye-level, knee-level and centre lines (framing guides, not detected body points). Eye and knee
//     lines can be moved ("Move"), remembered per angle. Escape while moving them ends moving.
//   - Outline (the silhouette): the person from your most recent saved photo of the SAME angle, as a white outline at
//     ~20% opacity on a transparent background, made on this device (photo-silhouette.js), then kept so it's only made
//     once.
//   - Countdown with Cancel; one capture; Retake / Use photo; then more angles or Save.
//   - Guides, silhouette, countdown and buttons are only on screen: the saved photo is the clean camera image (3:4).
//   - The camera stops when you leave, close, or the page goes to the background; a countdown is cancelled then.
//   - A true modal: focus moves in (the shutter, or Close when there's no camera), Tab stays inside, the page behind is
//     inert (except the toast and any dialog, so messages are still announced and a sheet opened from here works), and
//     focus goes back on close. Every change of state puts focus on a control inside (the countdown: Cancel; review:
//     Use photo; after a photo: the shutter once the camera runs again), never on the page. Escape and Tab are heard
//     wherever focus is while the camera is open.
//   - Moving the lines also has Up and Down buttons per line, below the preview, so the lines can be moved without
//     dragging (WCAG 2.5.7).
(function () {
  var NAME = { front: "Front", side: "Side", back: "Back" }, ORDER = ["front", "side", "back"];
  var TIMERS = [0, 3, 5, 10], TKEY = "bm.photo.timer", GKEY = "bm.photo.guides", GDEF = { eye: 0.12, knee: 0.74 };
  var el = null, o = null, st = null;
  var prevFocus = null, inerted = [], wantShutter = false, parked = null;
  var LINE = { eye: "eye", knee: "knee" };                 // the lines' names in labels ("Move eye line up")
  // pixel icons, drawn on a whole-pixel grid (one art pixel = 2px), one family for every camera control
  var ART = {
    close: ["#.......#", ".#.....#.", "..#...#..", "...#.#...", "....#....", "...#.#...", "..#...#..", ".#.....#.", "#.......#"],
    flip: [".......#....", ".......##...", "###########.", ".......##...", ".......#....", "....#.......", "...##.......", ".###########", "...##.......", "....#......."],
    timer: ["...#####...", ".....#.....", "..#######..", ".##.....##.", "##...#...##", "#....#....#", "#....###..#", "#.........#", "##.......##", ".##.....##.", "..#######.."],
    guides: ["###########", "#....#....#", "#....#....#", "###########", "#....#....#", "#....#....#", "#....#....#", "#....#....#", "###########", "#....#....#", "###########"],
    lines: [".....#.....", "....###....", "...#####...", ".....#.....", "###########", "...........", "###########", ".....#.....", "...#####...", "....###....", ".....#....."],
    outline: ["....###....", "...#...#...", "...#...#...", "....###....", ".#########.", "#.........#", "#.#.....#.#", "#.#.....#.#", "###.....###", "..#..#..#..", "..#..#..#..", "..###.###.."],
    up: ["....#....", "...###...", "..#####..", ".#######.", "#########"],
    down: ["#########", ".#######.", "..#####..", "...###...", "....#...."],
    grip: ["...#...", "..###..", ".#####.", ".......", ".#####.", "..###..", "...#..."]
  };
  function icon(k) {
    var a = ART[k], d = "";
    a.forEach(function (row, y) { for (var x = 0; x < row.length; x++) if (row[x] === "#") d += "M" + x + " " + y + "h1v1h-1z"; });
    return '<svg class="cam-i" aria-hidden="true" focusable="false" width="' + a[0].length * 2 + '" height="' + a.length * 2 + '" viewBox="0 0 ' + a[0].length + " " + a.length + '" shape-rendering="crispEdges"><path fill="currentColor" d="' + d + '"/></svg>';
  }
  // a labelled tool: the icon over its word; a toggle also carries aria-pressed
  function tool(a, ic, label, pressed, extra) {
    return '<button type="button" class="cam-t" data-a="' + a + '"' + (pressed == null ? "" : ' aria-pressed="' + pressed + '"') + (extra || "") + ">" + icon(ic) + '<span class="cam-l">' + label + "</span></button>";
  }

  function get(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function guides(angle) { var g = get(GKEY, {}); return Object.assign({}, GDEF, g[angle] || {}); }
  function saveGuides(angle, v) { var g = get(GKEY, {}); g[angle] = v; put(GKEY, g); }

  function open(opts) {
    o = opts;
    var t = get(TKEY, 10);
    st = { angle: opts.angle || "front", facing: "user", stream: null, timer: TIMERS.indexOf(t) >= 0 ? t : 10, count: 0, tick: null, review: null, shots: [],
      guides: get("bm.photo.showGuides", true), sil: false, silState: "", silCanvas: null, silFor: null, moving: false, ask: false, saving: false, msg: "", savedMsg: "" };
    el = document.createElement("div");
    el.className = "cam ph-no-capture";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Camera");
    prevFocus = document.activeElement;
    document.body.appendChild(el); document.documentElement.classList.add("cam-on");
    makeInert();
    el.addEventListener("click", onClick);
    el.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);           // on document: Escape and Tab work wherever focus is
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", stop);
    window.addEventListener("resize", drawSil);
    document.addEventListener("focusin", onFocusIn);
    render(); start();
    // focus moves in: Close for now; the shutter once the camera is running (if focus is still on Close)
    var c = el.querySelector('[data-a="close"]'); if (c) c.focus({ preventScroll: true });
    wantShutter = true;
    if (st.stream || st.msg) render();
  }

  // ---------- modal: the page behind is inert while the camera is open ----------
  // Every direct child of body except the camera, the toast (BMAuth.toast's .bm-toast) and any <dialog> (a closed one
  // can't take focus anyway, and one opened later from here, such as a sheet, must work); only the elements set here
  // are restored, so something inert for another reason stays inert.
  function makeInert() {
    inerted = [];
    [].slice.call(document.body.children).forEach(function (n) {
      if (n === el || n.hasAttribute("inert") || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(n.tagName)) return;
      if (n.classList.contains("bm-toast") || n.tagName === "DIALOG") return;
      n.setAttribute("inert", ""); inerted.push(n);
    });
  }
  function clearInert() { inerted.forEach(function (n) { n.removeAttribute("inert"); }); inerted = []; }
  function focusables() {
    return [].slice.call(el.querySelectorAll("button, [href], input, select, textarea, [tabindex]")).filter(function (n) {
      return !n.disabled && n.tabIndex >= 0 && n.getClientRects().length && !n.closest("[aria-hidden=true]");
    });
  }
  function trapTab(e) {
    var f = focusables(), a = document.activeElement;
    if (!f.length) { e.preventDefault(); return; }
    var i = f.indexOf(a);
    if (e.shiftKey ? i <= 0 : (i < 0 || i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
  }
  // focus that lands outside (a click on the page behind can't, it's inert) is brought back; the toast is left alone
  function onFocusIn(e) {
    if (!el || el.contains(e.target) || (e.target.closest && e.target.closest(".bm-toast, dialog[open]"))) return;
    var f = focusables(); if (f.length) f[0].focus({ preventScroll: true });
  }

  // ---------- the camera stream ----------
  function start() {
    stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { st.msg = "nocam"; render(); return; }
    st.msg = "";
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: st.facing, width: { ideal: 1440 }, height: { ideal: 1920 } } }).then(function (s) {
      if (!el) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      st.stream = s;
      render();
    }, function (e) {
      st.msg = e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "denied" : e && (e.name === "NotFoundError" || e.name === "OverconstrainedError") ? "nocam" : "error";
      render();
    });
  }
  function stop() {
    cancelCount();
    if (st && st.stream) { st.stream.getTracks().forEach(function (t) { t.stop(); }); st.stream = null; }
  }
  function onVis() { if (!el) return; if (document.hidden) { stop(); render(); } else if (!st.review) { wantShutter = true; start(); } }
  function close(force) {
    if (!force && st.shots.length && !st.ask) { st.ask = true; render(); return; }
    stop();
    document.removeEventListener("visibilitychange", onVis); window.removeEventListener("pagehide", stop); window.removeEventListener("resize", drawSil);
    st.shots.forEach(function (s) { URL.revokeObjectURL(s.url); });
    if (st.review) { URL.revokeObjectURL(st.review.url); st.review = null; }
    document.removeEventListener("focusin", onFocusIn); document.removeEventListener("keydown", onKey);
    clearInert();                                          // first, so the control focused next can take focus
    if (el) el.remove(); el = null; document.documentElement.classList.remove("cam-on");
    wantShutter = false; parked = null;
    var back = prevFocus && prevFocus.isConnected && prevFocus !== document.body ? prevFocus : document.querySelector('[data-act="add"]');
    prevFocus = null;
    if (back && back.focus) back.focus({ preventScroll: true });
  }

  // ---------- timer and capture ----------
  function shutter() {
    if (!st.stream || st.count) return;
    if (!st.timer) return capture();
    st.count = st.timer; render();
    st.tick = setInterval(function () {
      st.count--;
      if (st.count <= 0) { cancelCount(); capture(); return; }
      var c = el && el.querySelector(".cam-n"); if (c) c.textContent = st.count;
    }, 1000);
  }
  function cancelCount() { if (st && st.tick) { clearInterval(st.tick); st.tick = null; } if (st) st.count = 0; }
  // the clean frame: the 3:4 area shown on screen, from the video itself (not mirrored, nothing drawn on it)
  function capture() {
    var v = el && el.querySelector("video"); if (!v || !v.videoWidth) { render(); return; }
    var vw = v.videoWidth, vh = v.videoHeight, sw = vw, sh = vh, sx = 0, sy = 0;
    if (vw / vh > 3 / 4) { sw = vh * 3 / 4; sx = (vw - sw) / 2; } else { sh = vw * 4 / 3; sy = (vh - sh) / 2; }
    var oh = Math.min(1920, Math.round(sh)), ow = Math.round(oh * 3 / 4), c = document.createElement("canvas");
    c.width = ow; c.height = oh; c.getContext("2d").drawImage(v, sx, sy, sw, sh, 0, 0, ow, oh);
    c.toBlob(function (b) {
      if (!b || !el) return;
      st.review = { blob: b, url: URL.createObjectURL(b) }; stop(); render();
    }, "image/jpeg", 0.92);
  }
  function usePhoto() {
    var r = st.review; st.review = null;
    st.shots.forEach(function (s) { if (s.angle === st.angle) URL.revokeObjectURL(s.url); });    // a new shot of an angle replaces the old one
    st.shots = st.shots.filter(function (s) { return s.angle !== st.angle; }).concat([{ angle: st.angle, blob: r.blob, url: r.url }]);
    if (!o.fixed) { var next = ORDER.filter(function (a) { return !st.shots.some(function (s) { return s.angle === a; }); })[0]; if (next) setAngle(next); }
    wantShutter = true; start(); render();                // focus waits on Save (or Close), then the shutter once running
  }
  function retake() { URL.revokeObjectURL(st.review.url); st.review = null; wantShutter = true; start(); render(); }
  function saveAll() {
    if (st.saving || !st.shots.length) return;
    st.saving = true; st.savedMsg = ""; render();
    o.save(st.shots.map(function (s) { return { angle: s.angle, blob: s.blob }; })).then(function (res) {
      var bad = res.filter(function (r) { return !r.ok; }).map(function (r) { return r.angle; });
      st.saving = false;
      if (!bad.length) { close(true); st.shots = []; if (window.BMAuth && BMAuth.toast) BMAuth.toast("Photos saved."); return; }
      if (!el) return;                                   // closed meanwhile (the account left the beta: the page shows why)
      st.shots = st.shots.filter(function (s) { if (bad.indexOf(s.angle) >= 0) return true; URL.revokeObjectURL(s.url); return false; });
      // what went wrong, from the page's own error copy (photos.js), per angle
      st.savedMsg = res.filter(function (r) { return !r.ok; }).map(function (r) { return NAME[r.angle] + ": " + (r.msg || ""); }).join(" ");
      render();
    });
  }

  // ---------- silhouette ----------
  function setAngle(a) { st.angle = a; st.silCanvas = null; st.silFor = null; if (st.sil) loadSil(); }
  function loadSil() {
    var angle = st.angle; st.silState = "loading"; render();
    o.previous(angle).then(function (prev) {
      if (st.angle !== angle || !st.sil) return;
      if (!prev) { st.silState = "none"; render(); return; }
      var job = prev.maskUrl ? prev.maskUrl.then(BMSilhouette.fromMaskUrl) : BMSilhouette.fromPhoto(prev.url).then(function (cv) {
        BMSilhouette.toBlob(cv).then(function (b) { return o.saveMask(prev.photo, b); }).catch(function () {});   // keep it for next time
        return cv;
      });
      return job.then(function (cv) {
        if (st.angle !== angle) return;
        st.silCanvas = cv; st.silFor = prev.photo; st.silState = "on"; render();
      });
    }).catch(function (e) { if (st.angle !== angle) return; st.silState = e && e.noPerson ? "noperson" : "failed"; render(); });
  }
  // draw the outline into the 3:4 preview the way the photo itself is shown (cover + its saved adjustment)
  function drawSil() {
    var cv = el && el.querySelector(".cam-sil"); if (!cv) return;
    var r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    var ctx = cv.getContext("2d"); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!st.sil || st.silState !== "on" || !st.silCanvas) return;
    var m = st.silCanvas, W = cv.width, H = cv.height, k = Math.max(W / m.width, H / m.height), a = (st.silFor && st.silFor.adjust) || {};
    ctx.save(); ctx.translate(W / 2 + (+a.x || 0) * W, H / 2 + (+a.y || 0) * H); ctx.rotate((+a.r || 0) * Math.PI / 180); ctx.scale(+a.s || 1, +a.s || 1);
    ctx.drawImage(m, -m.width * k / 2, -m.height * k / 2, m.width * k, m.height * k); ctx.restore();
  }

  // ---------- guides: moving the eye and knee lines ----------
  var dragLine = null;
  function onDown(e) {
    var h = e.target.closest && e.target.closest(".cam-hd"); if (!h) return;
    dragLine = h.dataset.line; h.setPointerCapture(e.pointerId); e.preventDefault();
    h.addEventListener("pointermove", onMove); h.addEventListener("pointerup", onUp, { once: true }); h.addEventListener("pointercancel", onUp, { once: true });
  }
  function onMove(e) {
    var stage = el.querySelector(".cam-stage").getBoundingClientRect(), y = Math.max(0.03, Math.min(0.97, (e.clientY - stage.top) / stage.height));
    var g = guides(st.angle); g[dragLine] = +y.toFixed(3);
    if (g.eye > g.knee - 0.1) { if (dragLine === "eye") g.eye = g.knee - 0.1; else g.knee = g.eye + 0.1; }
    saveGuides(st.angle, g); placeLines();
  }
  function onUp(e) { dragLine = null; e.target.removeEventListener("pointermove", onMove); }
  // one step of a line (the arrow keys and the Up/Down buttons): 1% of the frame, kept on screen
  function nudge(line, d) {
    var g = guides(st.angle); g[line] = +Math.max(0.03, Math.min(0.97, g[line] + d)).toFixed(3);
    saveGuides(st.angle, g); placeLines();
  }
  function placeLines() { var g = guides(st.angle); el.querySelectorAll("[data-line]").forEach(function (n) { n.style.top = (g[n.dataset.line] * 100) + "%"; }); }
  function onKey(e) {
    if (!el || e.defaultPrevented) return;
    // a dialog opened over the camera (it is in the top layer) handles its own keys
    if (e.target.closest && !el.contains(e.target) && e.target.closest("dialog[open]")) return;
    var h = e.target.classList && e.target.classList.contains("cam-hd") ? e.target : null;
    if (h && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault(); nudge(h.dataset.line, e.key === "ArrowUp" ? -0.01 : 0.01); return;
    }
    if (e.key === "Tab") { trapTab(e); return; }
    if (e.key === "Escape") { e.preventDefault(); if (st.count) { cancelCount(); render(); } else if (st.moving) { st.moving = false; render(); } else close(); }
  }

  // ---------- events ----------
  function onClick(e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    switch (b.dataset.a) {
      case "close": return close();
      case "discard": return close(true);
      case "keep": st.ask = false; render(); return;
      case "angle": if (!o.fixed) { var i = ORDER.indexOf(st.angle); setAngle(ORDER[(i + 1) % 3]); render(); } return;
      case "timer": st.timer = TIMERS[(TIMERS.indexOf(st.timer) + 1) % TIMERS.length]; put(TKEY, st.timer); render(); return;
      case "shutter": return shutter();
      case "cancel": cancelCount(); render(); return;
      case "flip": st.facing = st.facing === "user" ? "environment" : "user"; start(); render(); return;
      case "guides": st.guides = !st.guides; put("bm.photo.showGuides", st.guides); if (!st.guides) st.moving = false; render(); return;
      case "g-move": if (!st.guides) put("bm.photo.showGuides", true); st.guides = true; st.moving = !st.moving; render(); return;
      case "g-done": st.moving = false; render(); return;
      case "line-up": case "line-down": if (LINE[b.dataset.ln]) nudge(b.dataset.ln, b.dataset.a === "line-up" ? -0.01 : 0.01); return;
      case "g-reset": saveGuides(st.angle, Object.assign({}, GDEF)); render(); return;
      case "sil": st.sil = !st.sil; if (st.sil && !st.silCanvas) loadSil(); else render(); return;
      case "retake": return retake();
      case "use": return usePhoto();
      case "save": return saveAll();
      // close first (it gives focus back to the page), then open the upload sheet, which takes focus into itself
      case "upload": close(true); o.upload(); return;
      case "retry": start(); return;
    }
  }

  function render() {
    if (!el) return;
    var g = guides(st.angle), mirror = st.facing === "user";
    var silTxt = { loading: "Making the outline…", none: "Available after your first " + NAME[st.angle].toLowerCase() + " photo.", failed: "Outline unavailable", noperson: "Outline unavailable: no person found in your last " + NAME[st.angle].toLowerCase() + " photo." }[st.silState] || "";
    var msgs = {
      denied: "Camera access is off. Allow the camera for this site in your browser settings, or upload photos instead.",
      nocam: "No camera was found on this device. You can upload photos instead.",
      error: "The camera couldn’t start. Try again, or upload photos instead."
    };
    // the top: Close, and the angle (its word and which angle, plus whether it replaces today's)
    var top = '<button type="button" class="cam-t cam-close" data-a="close" aria-label="Close camera">' + icon("close") + '<span class="cam-l">Close</span></button>' +
      '<button type="button" class="cam-angle" data-a="angle"' + (o.fixed ? " disabled" : "") + '><span class="cam-k">Angle</span> <span class="cam-av">' + NAME[st.angle] + "</span>" +
      (o.exists(st.angle) ? ' <small>replaces today’s</small>' : "") + "</button>";
    var ov = "";
    if (st.guides && !st.review) {
      ov += '<div class="cam-guides' + (st.moving ? " moving" : "") + '" aria-hidden="' + !st.moving + '"><div class="cam-v"><span>Center</span></div>' +
        ["eye", "knee"].map(function (k) {
          var nm = k === "eye" ? "Eyes" : "Knees";
          // moving: a labelled handle at the right edge (outside the middle of the preview); drag it, or arrow keys
          return '<div class="cam-h" data-line="' + k + '" style="top:' + (g[k] * 100) + '%"><span>' + nm + "</span>" +
            (st.moving ? '<button type="button" class="cam-hd" data-line="' + k + '" aria-label="' + nm + ' line: drag, or use the arrow keys">' + icon("grip") + '<span class="cam-l">' + nm + "</span></button>" : "") + "</div>";
        }).join("") + "</div>";
    }
    // the countdown: the number in the middle, Cancel at the bottom edge of the preview (not over the person)
    if (st.count) ov += '<div class="cam-count"><span class="cam-n" aria-live="assertive">' + st.count + '</span><button type="button" class="cam-cancel" data-a="cancel">Cancel</button></div>';
    if (st.review) ov += '<img class="cam-shot" src="' + esc(st.review.url) + '" alt="The photo you just took">';
    if (st.msg) ov += '<div class="cam-msg"><p role="alert">' + esc(msgs[st.msg]) + '</p><div class="cam-msgb">' + (st.msg === "error" ? '<button type="button" class="cam-btn" data-a="retry">Try again</button>' : "") + '<button type="button" class="cam-btn" data-a="upload">Upload photos</button></div></div>';
    if (st.ask) ov += '<div class="cam-msg"><p role="alert">Discard ' + st.shots.length + (st.shots.length === 1 ? " photo" : " photos") + ' you haven’t saved?</p><div class="cam-msgb"><button type="button" class="cam-btn" data-a="keep">Keep</button><button type="button" class="cam-btn ghost" data-a="discard">Discard</button></div></div>';
    var rest = "";
    if (st.sil && silTxt) rest += '<p class="cam-note" role="status">' + esc(silTxt) + "</p>";
    if (st.review) {
      rest += '<div class="cam-bottom review"><button type="button" class="cam-btn ghost" data-a="retake">Retake</button><button type="button" class="cam-btn" data-a="use">Use photo</button></div>';
    } else if (st.moving) {
      // moving the lines: Up and Down for each line (the single-pointer way, WCAG 2.5.7), then Reset and Done; the
      // handles on the lines say what to drag
      rest += '<div class="cam-move"><div class="cam-mv">' + ["eye", "knee"].map(function (k) {
        var nm = k === "eye" ? "Eyes" : "Knees";
        return '<div class="cam-mg" role="group" aria-labelledby="cam-mg-' + k + '"><span class="cam-k" id="cam-mg-' + k + '">' + nm + "</span><div>" +
          '<button type="button" class="cam-t cam-line-b" data-a="line-up" data-ln="' + k + '" aria-label="Move ' + LINE[k] + ' line up">' + icon("up") + '<span class="cam-l">Up</span></button>' +
          '<button type="button" class="cam-t cam-line-b" data-a="line-down" data-ln="' + k + '" aria-label="Move ' + LINE[k] + ' line down">' + icon("down") + '<span class="cam-l">Down</span></button></div></div>';
      }).join("") + '</div><div class="cam-msgb"><button type="button" class="cam-btn ghost" data-a="g-reset">Reset</button><button type="button" class="cam-btn" data-a="g-done">Done</button></div></div>';
    } else {
      // the tools (each a word under its icon), then the shutter and Flip; on a wide screen they share one row
      var tv = st.timer ? st.timer + "s" : "off";
      rest += '<div class="cam-bottom"><div class="cam-tools">' +
        '<button type="button" class="cam-t cam-timer" data-a="timer">' + icon("timer") + '<span class="cam-l">Timer</span> <span class="cam-tv">' + tv + "</span></button>" +
        tool("guides", "guides", "Guides", st.guides) +
        tool("g-move", "lines", "Move", null, ' aria-label="Move lines"') +
        tool("sil", "outline", "Outline", st.sil) + "</div>" +
        '<button type="button" class="cam-shutter" data-a="shutter" aria-label="Take photo (' + NAME[st.angle].toLowerCase() + (st.timer ? ", " + st.timer + "s timer" : "") + ')"' + (st.stream && !st.count ? "" : " disabled") + '><span class="cam-dot"></span><span class="cam-l">Take photo</span></button>' +
        '<button type="button" class="cam-t cam-flip" data-a="flip" aria-label="Flip camera">' + icon("flip") + '<span class="cam-l">Flip</span></button></div>';
    }
    if (st.shots.length && !st.review) {
      rest += '<div class="cam-tray"><ul>' + ORDER.map(function (a) {
        var s = st.shots.filter(function (x) { return x.angle === a; })[0];
        return "<li" + (s ? ' class="on"' : "") + ">" + (s ? '<img src="' + esc(s.url) + '" alt="">' : "<span></span>") + "<small>" + NAME[a] + (s && o.exists(a) ? " (replaces)" : "") + "</small></li>";
      }).join("") + "</ul>" + (st.savedMsg ? '<p class="cam-note" role="alert">' + esc(st.savedMsg) + "</p>" : "") +
        '<button type="button" class="cam-btn" data-a="save"' + (st.saving ? " disabled" : "") + ">" + (st.saving ? "Saving…" : "Save " + st.shots.length + (st.shots.length === 1 ? " photo" : " photos")) + "</button></div>";
    }
    // the video element stays put (no flicker); only the layers around it are redrawn
    if (!el.querySelector(".cam-stage")) {
      el.innerHTML = '<div class="cam-top"></div><div class="cam-stage"><video playsinline muted autoplay></video><canvas class="cam-sil" aria-hidden="true"></canvas><div class="cam-ov"></div></div><div class="cam-rest"></div>';
    }
    var fa = document.activeElement && el.contains(document.activeElement) ? document.activeElement : null;
    var focusA = fa ? fa.dataset.a : null, focusLn = fa ? fa.dataset.ln : null;
    el.querySelector(".cam-top").innerHTML = top;
    el.querySelector(".cam-ov").innerHTML = ov;
    el.querySelector(".cam-rest").innerHTML = rest;
    var v = el.querySelector("video"), cv = el.querySelector(".cam-sil");
    v.classList.toggle("mirror", mirror); cv.classList.toggle("mirror", mirror); v.hidden = !!st.review;
    if (st.stream && v.srcObject !== st.stream) { v.srcObject = st.stream; v.play().catch(function () {}); }
    if (!st.stream && v.srcObject) v.srcObject = null;
    if (focusA) { var f = el.querySelector('[data-a="' + focusA + '"]' + (focusLn ? '[data-ln="' + focusLn + '"]' : "")); if (f && !f.disabled) f.focus(); }
    // the control that had focus is gone or disabled (the shutter during the countdown, review, after Use photo), or
    // focus was on the page: put it on the control the flow continues with, never on the page
    var now = document.activeElement;
    if ((fa || !now || now === document.body) && !(now && el.contains(now))) {
      var to = fallback(); if (to) { to.focus({ preventScroll: true }); parked = to.dataset.a || null; }
    }
    // when the camera (re)starts, focus goes from where it waited (Close, or Save after a photo) to the shutter,
    // unless the person has moved it
    if (wantShutter && (st.stream || st.msg)) {
      wantShutter = false;
      var sh = el.querySelector(".cam-shutter"), a = document.activeElement;
      if (st.stream && sh && !sh.disabled && (!a || a === document.body || a.dataset.a === "close" || (parked && a.dataset.a === parked))) sh.focus({ preventScroll: true });
    }
    drawSil();
  }

  // where focus goes when the focused control is gone: the question, the countdown's Cancel, Use photo, Done (moving the
  // lines), a message's first button, the shutter, Save, else Close
  function fallback() {
    var sels = st.ask ? ['[data-a="keep"]'] : st.count ? ['[data-a="cancel"]'] : st.review ? ['[data-a="use"]', '[data-a="retake"]'] : st.moving ? ['[data-a="g-done"]'] : [];
    if (st.msg) sels.push(".cam-msg button");
    sels.push(".cam-shutter", '[data-a="save"]', '[data-a="close"]');
    for (var i = 0; i < sels.length; i++) { var n = el.querySelector(sels[i]); if (n && !n.disabled) return n; }
    return null;
  }

  window.BMCamera = { open: open, close: function () { if (el) close(true); }, _state: function () { return st; } };
})();
