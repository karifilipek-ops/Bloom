// The email half of the sign-in component (BMAuth.mountSignIn in auth.js): step 1 (the email field and Send code),
// step 2 (the 6-digit code field and Verify), the 60 s wait between two codes, and the OTP error copy.
// auth.js loads this file only when the email form is first needed ('Continue with email' opened, or an in-app
// browser, where the form opens by itself), so pages that never use it don't pay for it. It defines one factory and
// keeps no state of its own: the email state (auth.js's em: step, email, draft, code, wait) stays in auth.js and is
// shared by every surface, so a re-render or a second surface never loses step 2.
// Codes only: never a link (a link opens in Safari, without this tab's pending save or sign-in verifier).
(function () {
  "use strict";
  window.BMSignInEmail = function (k) {
    // k: { em, SI, IN_APP, esc, report, emailCode, verifyCode, mounts(), siAll(), markSigningIn() }
    var em = k.em, SI = k.SI, esc = k.esc;
    var SEND_WAIT = 60000;                                // Supabase's per-address wait between two codes
    var tick = 0;
    var COPY = {
      badCode: "That code didn\u2019t work or has expired. Check it, or send a new one.",
      tooMany: "Too many tries. Wait a minute, then send a new code.",
      noEmail: "Enter your email address.",
      noCode: "Enter the 6-digit code from the email."
    };
    // OTP errors -> copy. Supabase answers disabled sign-ups with 422 signup_disabled / otp_disabled or the message
    // "Signups not allowed for otp". Failures that aren't the person's (429, 5xx, network, the library not loading) are reported.
    function otpError(e, step) {
      var st = +(e && e.status) || 0, code = String(e && (e.code || e.error_code) || ""), msg = String(e && (e.message || e.msg) || "");
      var kind = null;
      try { kind = window.BMErrors && window.BMErrors.kind ? window.BMErrors.kind(e) : null; } catch (x) {}
      if ((st === 422 && (code === "signup_disabled" || code === "otp_disabled")) || /signups? not allowed/i.test(msg)) return SI.paused;
      var rep = function () { k.report({ method: "email", step: step === "verify" ? "otp_verify" : "otp_send", status: st }); };
      if (st === 429 || /rate_limit/.test(code)) { rep(); return COPY.tooMany; }
      if (!st || (e && e.load) || kind === "offline") { rep(); return SI.network; }
      if (st >= 500) { rep(); return SI.other; }
      if (step === "verify") return COPY.badCode;          // otp_expired, an invalid code: the person's, not reported
      return SI.other;
    }
    function coolLeft(email) { var t = em.cool[String(email || "").trim().toLowerCase()]; return t ? Math.max(0, t - Date.now()) : 0; }
    function mmss(ms) { var s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
    // the form inside the component (id: the component's id prefix)
    function form(id) {
      var err = em.error ? ' aria-invalid="true"' : "", h = "";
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
      return h;
    }
    // the send buttons' wait, updated in place every second (no redraw, so typing and focus are never disturbed)
    function timers() {
      var mounts = k.mounts();
      mounts.forEach(function (m) {
        var go = m.body.querySelector('[data-si="send"]'), rs = m.body.querySelector('[data-si="resend"]'), left;
        if (go) { left = coolLeft(em.draft); go.disabled = left > 0; go.innerHTML = em.busy ? "Sending&hellip;" : left ? "Send code (" + mmss(left) + ")" : "Send code"; }
        if (rs) { left = coolLeft(em.email); rs.disabled = left > 0 || em.busy; rs.textContent = left ? "Send a new code (" + mmss(left) + ")" : "Send a new code"; }
      });
      var now = Date.now(), any = mounts.length && Object.keys(em.cool).some(function (x) { return em.cool[x] > now; });
      if (any && !tick) tick = setInterval(timers, 1000);
      if (!any && tick) { clearInterval(tick); tick = 0; }
    }
    function send(m, email) {
      email = String(email || "").trim();
      if (em.busy) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { em.error = COPY.noEmail; m.focus = "email"; k.siAll(); return; }
      if (coolLeft(email) > 0) return;
      em.busy = true; em.error = ""; k.siAll();
      k.emailCode(email).then(function () {
        em.busy = false; em.step = 2; em.email = email; em.code = ""; em.cool[email.toLowerCase()] = Date.now() + SEND_WAIT;
        em.announce = "Code sent. Enter the 6-digit code from the email.";
        m.focus = "code"; k.siAll();
        if (m.o.onStart) m.o.onStart("email");
      }, function (e) {
        em.busy = false; em.error = otpError(e, "send");
        if (+(e && e.status) > 0) em.cool[email.toLowerCase()] = Date.now() + SEND_WAIT;   // the server saw it: its per-address wait applies
        k.siAll();
      });
    }
    function verify(m) {
      var code = String(em.code || "").replace(/\D/g, "");
      if (em.busy) return;
      if (code.length < 6) { em.error = COPY.noCode; m.focus = "code"; k.siAll(); return; }
      em.busy = true; em.error = ""; k.siAll();
      k.verifyCode(em.email, code).then(function () {
        k.markSigningIn();                                // the session is saved; onAuth picks it up in a moment
        em.busy = false; em.step = 1; em.email = ""; em.code = ""; em.draft = ""; em.open = k.IN_APP; em.error = "";
        em.announce = "Signed in.";
        k.siAll();
        if (m.o.onDone) m.o.onDone();
      }, function (e) {
        em.busy = false; em.error = otpError(e, "verify"); m.focus = "code"; k.siAll();
      });
    }
    // a click on one of the form's buttons (already checked: a live, enabled [data-si] button)
    function act(m, a) {
      if (a === "send") send(m, em.draft);
      if (a === "verify") verify(m);
      if (a === "resend") { m.focus = "code"; send(m, em.email); }
      if (a === "change") { em.step = 1; em.draft = em.email; em.code = ""; em.error = ""; m.focus = "email"; k.siAll(); }
    }
    function input(e) {
      var t = e.target;
      if (t.name === "email") em.draft = t.value;
      else if (t.name === "code") { var d = t.value.replace(/\D/g, "").slice(0, 10); if (d !== t.value) t.value = d; em.code = d; }
      else return;
      if (em.error) { em.error = ""; k.mounts().forEach(function (x) { var p = x.body.querySelector(".bm-si-err"); if (p) p.textContent = ""; var i = x.body.querySelector(".bm-si-input"); if (i) i.removeAttribute("aria-invalid"); }); }
      timers();
    }
    function key(m, e) {
      if (e.key !== "Enter" || !e.target.name) return;
      e.preventDefault();                                 // never submits the page's own form
      if (e.target.name === "email") send(m, em.draft);
      if (e.target.name === "code") verify(m);
    }
    return { form: form, timers: timers, act: act, input: input, key: key };
  };
})();
