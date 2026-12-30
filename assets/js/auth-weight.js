// The weight parts of assets/js/auth.js that only a signed-in member needs, loaded by auth.js on first use (never by a
// page): the Weight tab's "Add the weigh-ins kept in this browser" upload (BMAuth.importWeighins, W7) and the body
// weight a calculator's empty field starts at (members beta). auth.js keeps the API, the sync checks and the cleaning
// rules (cleanLocal, localRowOk); window.BMAuthWeight(host) builds these once with auth.js's own helpers.
(function () {
  window.BMAuthWeight = function (H) {
    var bw = H.bw;

    // ---------- weigh-ins kept in this browser (Trending Weight Tracker) -> the account ----------
    // Sent only on the Weight tab's Add (importWeighins), cleaned (cleanLocal: one row per date, only rows localRowOk
    // accepts); per date the newest edit wins. Dates are read 200 and rows sent 500 at a time; the browser copy is
    // cleared only after every part saved. A signed-out goal is carried over only if the account has none.
    var W_READ_CHUNK = 200, W_SEND_CHUNK = 500;
    var W_SETTING_KEYS = ["weight_goal", "weight_goal_unit", "goal_mode", "goal_start", "milestone_step", "goal_range_low", "goal_range_high", "preferred_unit"];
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
    function chunks(list, n) { var out = []; for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }
    function inSeries(parts, fn) {                      // one part after another; stops at the first failure
      return parts.reduce(function (p, part) { return p.then(function () { return fn(part); }); }, Promise.resolve());
    }
    // uid: the account; clean: auth.js's cleanLocal() result; settings: the goal kept in this browser, or null.
    // Resolves { sent, skipped } once every part succeeded (then the browser copy is cleared); rejects otherwise.
    function upload(uid, clean, settings) {
      var remote = {}, sbErr = H.sbErr;
      return H.client().then(function (c) {
        return inSeries(chunks(clean.rows.map(function (e) { return e.date; }), W_READ_CHUNK), function (dates) {
          return c.from("weight_log").select("logged_on, updated_at").eq("user_id", uid).in("logged_on", dates).then(function (r) {
            if (r.error) throw sbErr(r);
            (r.data || []).forEach(function (x) { remote[x.logged_on] = x.updated_at; });
          });
        }).then(function () {
          var send = clean.rows.filter(function (e) {
            return !remote[e.date] || H.editedAt(e) > Date.parse(remote[e.date]);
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
          H.del(H.W_LOCAL); H.del(H.W_SET);
          if (n) H.xpCheck("Weight logged");
          var copy = window.BM_WEIGHT_COPY;
          if (n || clean.skipped) H.toast(copy && copy.uploadedSkipped ? copy.uploadedSkipped(n, clean.skipped) : n + " weigh-ins from this device are now in your profile.");
          H.emit("bm:weighins-uploaded", { count: n, skipped: clean.skipped });
          return { sent: n, skipped: clean.skipped };
        });
      });
    }

    // ---------- body weight from the weight tracker (members beta) ----------
    // On a calculator that asks for the person's own body weight, a signed-in member's empty field starts at their
    // latest logged weigh-in (by date; never the trend or the goal), in the units the calculator shows. It is only a
    // starting value: it never replaces anything typed or restored (also while the account is still loading), it's
    // read-only (nothing here writes to the log), and it leaves with the account: signing out or switching accounts
    // clears it while it's still the untouched weigh-in. Weights lifted (1RM's "Weight lifted") are never filled; 1RM's bodyweight
    // (its strength-level step) is.
    var LB_PER_KG = 2.2046226218;                        // as the weight tracker converts (profile-common.js)
    var field = H.bwField;
    function bwUnit() { var g = document.querySelector('.seg[data-name="units"]'); return g && g.dataset.value === "metric" ? "kg" : "lb"; }
    function bwText(e, unit) {
      var w = e.unit === unit ? e.weight : unit === "kg" ? e.weight / LB_PER_KG : e.weight * LB_PER_KG;
      return String(Math.round(w * 10) / 10);
    }
    function bwSet(el, v) {                              // through the page's own listeners, like a restored value
      bw.setting = true;
      try { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
      finally { bw.setting = false; }
    }
    function bwHeld(el) { return !!bw.filled && !bw.touched && el.value === bw.filled.value; }   // still exactly the weigh-in
    var BW_MAX_AGE_DAYS = 30;   // D34 default
    function bwDays(iso) { return (Date.parse(H.localToday()) - Date.parse(iso)) / 864e5; }   // both UTC midnight
    function bwHint(el, iso) {   // W8
      bwUnhint();
      var p = document.createElement("p"), d = el.getAttribute("aria-describedby");
      p.className = "hint bm-bwfrom"; p.id = el.id + "-bwfrom";
      p.textContent = "From your " + new Date(iso + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " weigh-in";
      (el.closest(".stepper") || el.closest(".unit-wrap") || el).after(p);
      el.setAttribute("aria-describedby", (d ? d + " " : "") + p.id); bw.hint = [el, p, d];
    }
    function bwUnhint() { var h = bw.hint; bw.hint = 0; if (h) { h[1].remove(); h[2] ? h[0].setAttribute("aria-describedby", h[2]) : h[0].removeAttribute("aria-describedby"); } }
    // seq: auth.js's bw.seq when it asked; a newer one (another account, a sign-out) drops this answer
    function fill(uid, seq) {
      H.client().then(function (c) {
        return c.from("weight_log").select("weight, unit, logged_on").eq("user_id", uid).order("logged_on", { ascending: false }).limit(1);
      }).then(function (r) {
        var u = H.user();
        if (seq !== bw.seq || !u || u.id !== uid || H.memberState() !== "member") return;   // another account by now
        var e = r && !r.error && r.data && r.data[0], el = field(), results = document.getElementById("results");
        if (!e || !(+e.weight > 0) || (e.unit !== "lb" && e.unit !== "kg") || !el) return;
        if (bw.touched || el.value !== "" || document.activeElement === el || H.resumedCid() || (results && !results.hidden)) return;
        if (!(bwDays(e.logged_on) <= BW_MAX_AGE_DAYS)) return;
        var entry = { weight: +e.weight, unit: e.unit }, v = bwText(entry, bwUnit());
        bwSet(el, v);
        bw.filled = { value: v, entry: entry, uid: uid, day: e.logged_on };
        bwHint(el, e.logged_on);
      }).catch(function () {});
    }
    function leave() {
      bw.seq++;                                          // a weigh-in still on its way is dropped
      var el = field();
      if (el && bwHeld(el)) bwSet(el, "");
      bwUnhint();
      bw.filled = null;
    }
    // lb <-> kg: the untouched weigh-in follows (after the page's own switch). calc.js converts the number in the box
    // as the units change, so whether it was still the weigh-in is read before the page's own handler runs.
    var heldAtSwitch = false;
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest('.seg[data-name="units"] button'), el = field();
      heldAtSwitch = !!(b && el && bwHeld(el));
    }, true);
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest('.seg[data-name="units"] button'), el = field(), held = heldAtSwitch;
      heldAtSwitch = false;
      if (!b || !el || !bw.filled || !(held || bwHeld(el))) return;
      var v = bwText(bw.filled.entry, bwUnit());
      if (v !== el.value) bwSet(el, v);
      bw.filled.value = v;
    });
    // Leaving the page, the browser keeps no copy of the weigh-in (Back can restore form fields, or the whole page,
    // after a sign-out elsewhere). The same page back from memory gets it again only for the same account.
    addEventListener("pagehide", function () {
      var el = field();
      if (el && bwHeld(el)) { el.value = ""; bw.away = true; bwUnhint(); }
    });
    addEventListener("pageshow", function (e) {
      var el = field(), back = bw.away;
      bw.away = false;
      if (!back || !el || !bw.filled) return;
      var uid = null;
      try { uid = JSON.parse(H.get(H.TOKEN_KEY) || "null").user.id; } catch (x) {}
      if (e.persisted && el.value === "" && uid === bw.filled.uid) { el.value = bw.filled.value; bwHint(el, bw.filled.day); }
      else bw.filled = null;
    });
    return { upload: upload, fill: fill, leave: leave, unhint: bwUnhint };
  };
})();
