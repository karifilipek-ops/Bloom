// The sign-in component behind BMAuth.mountSignIn: Google plus a 6-digit email code, the same on every surface (P1).
// auth.js loads this file, with assets/css/signin.css, the first time a surface mounts the component, so pages that
// never show sign-in (the public site while accounts are off) don't download it. BMAuth.mountSignIn places the
// .bm-signin element at once and this draws into it. window.BMSignIn(host) returns { mount(root, o), step() }.
(function () {
  "use strict";
  window.BMSignIn = function (h) {
    var IN_APP = h.IN_APP, APP_NAME = h.APP_NAME, esc = h.esc, el = h.el, report = h.report, legalHTML = h.legalHTML;
    var emailCode = h.emailCode, verifyCode = h.verifyCode, googleSignIn = h.googleSignIn, copyLink = h.copyLink;
    var G_LOGO = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
    var SI = {
      inApp: function () { return "Google sign-in doesn\u2019t work inside " + APP_NAME + "\u2019s browser. Sign in with your email instead: we\u2019ll send you a 6-digit code."; },
      badCode: "That code didn\u2019t work or has expired. Check it, or send a new one.",
      tooMany: "Too many tries. Wait a minute, then send a new code.",
      paused: h.SI.paused,
      network: "Couldn\u2019t reach Bodymath. Check your connection and try again.",
      other: "Sign-in didn\u2019t finish. Try again.",
      noEmail: "Enter your email address.",
      noCode: "Enter the 6-digit code from the email."
    };
    var SEND_WAIT = 60000;                                  // Supabase's per-address wait between two codes
    var em = { step: 1, email: "", draft: "", code: "", open: IN_APP, busy: false, error: "", cool: {}, announce: "" };
    var mounts = [], siSeq = 0, siTick = 0;
    // The legal line's age and links come only from assets/js/legal.js (loaded here when the page doesn't have it).
    function legalReady() {
      if (window.BMLegal || document.querySelector('script[data-bm-legal]')) return;
      var s = document.createElement("script");
      s.src = "/assets/js/legal.js"; s.async = true; s.setAttribute("data-bm-legal", "1");
      s.onload = function () { mounts.forEach(siRender); };
      document.head.appendChild(s);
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
        (m.failed ? '<p class="bm-si-err" data-si-err="google" role="alert">' + esc(m.failed) + "</p>" : "") +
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
    // In a sheet, a change of step (or an error line) never makes it jump: the sheet grows or shrinks to its new height and
    // what is new fades in. inSheet(m) is the open sheet this component sits in, or null.
    function inSheet(m) { return m.root.closest ? m.root.closest("dialog.mb-sheet[open]") : null; }
    function calm() { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }
    function siGrow(m, d, from) {
      if (m.grow) { m.grow.cancel(); m.grow = null; }
      var to = d.offsetHeight, form = m.body.querySelector(".bm-si-form"), view = form ? em.step : 0, same = m.view === view;
      m.view = view;
      if (calm() || !d.animate) return;
      if (Math.abs(to - from) > 1) m.grow = d.animate([{ height: from + "px", overflow: "hidden" }, { height: to + "px", overflow: "hidden" }], { duration: 300, easing: "cubic-bezier(.22, 1, .36, 1)" });
      if (form && !same) form.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
    }
    // With the phone's keyboard up the sheet stands on top of it, no taller than what is left, its field and button in view.
    function siKeys(m) {
      var vv = window.visualViewport, d = inSheet(m); if (!vv || !d) return;
      var keys = vv.scale > 1.01 ? 0 : innerHeight - vv.height - vv.offsetTop, up = keys > 60;   // less is a browser bar, not a keyboard
      d.style.bottom = up ? Math.round(keys) + "px" : ""; d.style.maxHeight = up ? Math.round(vv.height - 14) + "px" : "";
      var f = up && m.body.querySelector(".bm-si-form"); if (!f || !f.contains(document.activeElement)) return;
      var over = f.getBoundingClientRect().bottom - f.getBoundingClientRect().top + f.offsetTop + 14 - d.clientHeight;
      if (over > d.scrollTop) d.scrollTop = over;
    }
    function siRender(m) {
      var sheet = inSheet(m), high = sheet ? sheet.offsetHeight : 0;
      siDraw(m);
      if (sheet) { siGrow(m, sheet, high); siKeys(m); }
    }
    function siDraw(m) {
      var a = document.activeElement, key = null, sel = null;
      if (a && m.body.contains(a)) { key = a.getAttribute("data-si") || a.name || null; try { sel = [a.selectionStart, a.selectionEnd]; } catch (e) {} }
      // through a <template> (the same nodes as innerHTML): in Chrome 153, a div's innerHTML holding the Google SVG ended
      // the page's #sky-ready first-frame hold when the menu's component was drawn before the first frame
      var tpl = document.createElement("template"); tpl.innerHTML = siHTML(m); m.body.textContent = ""; m.body.appendChild(tpl.content);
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
        h.verified();                                       // the session is saved; onAuth picks it up in a moment
        em.busy = false; em.step = 1; em.email = ""; em.code = ""; em.draft = ""; em.open = IN_APP; em.error = "";
        em.announce = "Signed in.";
        siAll();
        if (m.o.onDone) m.o.onDone();
      }, function (e) {
        em.busy = false; em.error = otpError(e, "verify"); m.focus = "code"; siAll();
      });
    }
    function mount(root, o) {                              // root: the .bm-signin element auth.js already placed
      var m = { id: ++siSeq, o: o || {}, root: root, focus: null, failed: "" };   // failed: why Google didn't start
      m.body = el("div", "bm-si-body"); m.status = el("p", "sr-only"); m.status.setAttribute("role", "status");
      m.root.appendChild(m.body); m.root.appendChild(m.status);
      m.root.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("[data-si]");
        if (!b || b.tagName !== "BUTTON" || b.disabled) return;
        e.preventDefault();                                 // a card's component sits inside the calculator form
        var act = b.getAttribute("data-si");
        if (b.getAttribute("aria-disabled") === "true") return;
        if (m.failed || act === "google" && em.error) {     // the next try: what the last one said goes
          m.failed = ""; if (act === "google") em.error = "";
          siAll();
        }
        if (act === "google") {
          if (m.o.onStart) m.o.onStart("google");
          googleSignIn(function (msg) {                     // it didn't start: said under its button (closed since then: a toast)
            if (mounts.indexOf(m) < 0 || !m.root.isConnected) return h.toast(msg);
            m.failed = msg; siRender(m);
          });
        }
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
        if (em.error) { em.error = ""; mounts.forEach(function (x) { var p = x.body.querySelector(".bm-si-form .bm-si-err"); if (p) p.textContent = ""; var i = x.body.querySelector(".bm-si-input"); if (i) i.removeAttribute("aria-invalid"); }); }
        siTimers();
        // 6 digits typed, pasted or AutoFilled: verify straight away, once (siVerify ignores a call while em.busy);
        // the Verify button stays for longer codes and as the fallback.
        if (t.name === "code" && em.code.length === 6 && !em.busy) siVerify(m);
      });
      m.root.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" || !e.target.name) return;
        e.preventDefault();                                 // never submits the page's own form
        if (e.target.name === "email") siSend(m, em.draft);
        if (e.target.name === "code") siVerify(m);
      });
      mounts.push(m);
      legalReady();
      siDraw(m);
      m.view = m.body.querySelector(".bm-si-form") ? em.step : 0;
      var keys = function () { siKeys(m); }, vv = window.visualViewport;
      if (vv && inSheet(m)) { vv.addEventListener("resize", keys); vv.addEventListener("scroll", keys); }
      return { destroy: function () { if (vv) { vv.removeEventListener("resize", keys); vv.removeEventListener("scroll", keys); } mounts = mounts.filter(function (x) { return x !== m; }); if (m.root.parentNode) m.root.parentNode.removeChild(m.root); siTimers(); } };
    }
    // The sign-in sheet after Save while signed out (members beta). The result waits in bm.saveQueue. Closing the sheet
    // drops it only before sign-in started ('Maybe later', X or Escape at the email step); once a code was sent, closing
    // keeps it queued and the card says how to finish; after a verified code the sheet closes itself and the upload runs.
    // x: { title, label, value, icon, goal, signedIn(), redraw(card), mount(host, o) (BMAuth.mountSignIn), drop() }
    function saveSheet(card, row, x) {
      var M = window.BMMembers;
      var body = '<div class="bm-chip"><img src="/assets/icons/' + x.icon + '.svg" alt=""><span>' + esc(x.value) + "</span><small>" + esc(x.label) + "</small></div>" +
        '<p class="mb-body">Calculators are always free. Sign in to keep this ' + (x.goal ? "goal" : "result") + ' on all your devices.</p>' +
        '<div class="bm-si-host"></div>' +
        '<div class="bm-sheetfoot"><a class="mb-link" href="/privacy/">Privacy</a><button type="button" class="mb-link" data-act="later">Maybe later</button></div>';
      var signed = null, verified = false, si = null;
      var sh = M.sheet(body, { title: x.title, returnFocus: function () {   // the card was redrawn: back to its Save button
        if (!card.isConnected) return;
        var b = card.querySelector(".bm-savebtn:not([disabled])");
        if (b) { b.focus({ preventScroll: true }); return; }
        if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");   // no Save button now (saving, signed in): the card itself
        card.focus({ preventScroll: true });
      }, onClose: function () {
        if (si) { si.destroy(); si = null; }
        if (verified || signed === "google") return;       // signed in, or on the way to Google: keep the pending save
        if (em.step === 2 && !x.signedIn()) {              // a code is on its way (from here or the menu): keep it, say how to finish
          card._finish = true; card.dataset.state = "local"; x.redraw(card); return;
        }
        x.drop();
        card.dataset.state = "idle"; x.redraw(card);
      } });
      si = x.mount(sh.el.querySelector(".bm-si-host"), { context: "save",
        onStart: function (how) { signed = how; },
        onDone: function () { verified = true; card._finish = false; card.dataset.state = "saving"; x.redraw(card); sh.close(); } });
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
    // Signing out with saves that didn't reach the account yet: 'Stay signed in' (or closing) cancels the sign-out.
    function confirmSignOut(msg) {
      var M = window.BMMembers;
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
    legalReady();                                          // with this file, so a sheet opens with its legal line already in it
    return { mount: mount, step: function () { return em.step; }, saveSheet: saveSheet, confirmSignOut: confirmSignOut };
  };
})();
