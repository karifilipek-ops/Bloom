// Body measurements (/body-measurements/): log waist, chest, arms and more; see the latest of each and the history.
// TEST SITE ONLY for now: it needs the body_measurements table, which only the staging database has
// (supabase/staging/habits/006_xp_rewards.sql). On the live site, or a preview without the staging database, the page
// says it isn't available. Saving a new measurement earns +20 XP once per calendar month (the database decides).
// One value per type per day: saving the same type and date again replaces it.
(function () {
  var root = document.getElementById("measurements");
  var P = window.BMProfile, A = null;
  var esc = P.esc;
  var KINDS = [["waist", "Waist"], ["hips", "Hips"], ["chest", "Chest"], ["shoulders", "Shoulders"], ["neck", "Neck"],
    ["arm", "Arm"], ["forearm", "Forearm"], ["thigh", "Thigh"], ["calf", "Calf"]];
  var NAME = {}; KINDS.forEach(function (k) { NAME[k[0]] = k[1]; });
  var UNIT_KEY = "bm.measureUnit", KIND_KEY = "bm.measureKind";
  var state = "loading", rows = [], lastUser = null, confirmId = null, saving = false, formErr = "";
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function parseDay(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmt(v) { return P.fmtNum(v, Math.round(v * 10) % 10 ? 1 : 0); }
  function toUnit(v, from, to) { return from === to ? v : to === "cm" ? v * 2.54 : v / 2.54; }
  function unit() { return get(UNIT_KEY) === "cm" ? "cm" : "in"; }

  function load() {
    return A.client().then(function (c) {
      return c.from("body_measurements").select("id, kind, measured_on, value, unit").order("measured_on", { ascending: false }).limit(2000);
    }).then(function (r) { if (r.error) throw r.error; rows = r.data || []; state = "ready"; });
  }

  // latest per type, and the change since the one before (shown in the unit chosen here)
  function latest() {
    var by = {};
    rows.slice().sort(function (a, b) { return a.measured_on < b.measured_on ? 1 : -1; }).forEach(function (r) { (by[r.kind] = by[r.kind] || []).push(r); });
    return KINDS.filter(function (k) { return by[k[0]]; }).map(function (k) {
      var list = by[k[0]], u = unit(), now = toUnit(+list[0].value, list[0].unit, u), prev = list[1] ? toUnit(+list[1].value, list[1].unit, u) : null;
      return { kind: k[0], name: k[1], value: now, unit: u, date: list[0].measured_on, change: prev == null ? null : now - prev, since: list[1] && list[1].measured_on };
    });
  }

  function render() {
    if (!A || !A.enabled || !A.staging) {
      root.innerHTML = '<div class="pf-box pf-center"><p>Body measurements aren&rsquo;t available yet.</p><p><a class="btn pf-btn" href="/">See the calculators &#9656;</a></p></div>';
      return;
    }
    if (!A.known()) return P.loading(root);
    if (!A.user()) return P.signInPanel(root, A, "Sign in to log your measurements");
    if (state === "loading") return P.loading(root, "Loading your measurements");
    if (state === "error") {
      root.innerHTML = '<div class="pf-box pf-center"><p>Couldn&rsquo;t load your measurements.</p><p><button type="button" class="btn pf-btn" data-act="reload">Try again</button></p></div>';
      return;
    }
    var u = unit(), kind = NAME[get(KIND_KEY)] ? get(KIND_KEY) : "waist", today = P.todayISO();
    var html = '<header class="ms-head"><p class="ms-eyebrow">Your body</p><h1 class="ms-h1">Body measurements</h1>' +
      '<p class="ms-intro">Measure in the morning, in the same spots each time. The tape snug, not tight.</p></header>';
    html += '<form class="pf-box ms-form" novalidate><div class="pf-box-h"><h2>Log a measurement</h2><span class="ms-xp">+20 XP once a month</span></div>' +
      '<div class="ms-grid"><label class="ms-field"><span>Measurement</span><select name="kind">' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === kind ? " selected" : "") + ">" + k[1] + "</option>"; }).join("") + "</select></label>" +
      '<label class="ms-field"><span>Value</span><input name="value" type="text" inputmode="decimal" autocomplete="off" placeholder="' + (u === "cm" ? "85.5" : "34.5") + '"></label>' +
      '<div class="ms-field"><span id="ms-unit-l">Unit</span><div class="ms-seg" role="group" aria-labelledby="ms-unit-l">' + ["in", "cm"].map(function (x) { return '<button type="button" data-unit="' + x + '" aria-pressed="' + (x === u) + '">' + x + "</button>"; }).join("") + "</div></div>" +
      '<label class="ms-field"><span>Date</span><input name="date" type="date" value="' + today + '" max="' + today + '"></label></div>' +
      (formErr ? '<p class="ms-err" role="alert">' + esc(formErr) + "</p>" : "") +
      '<button type="submit" class="btn pf-log ms-save"' + (saving ? " disabled" : "") + ">" + (saving ? "Saving&hellip;" : "Save measurement") + "</button></form>";
    var lt = latest();
    html += '<section class="pf-box"><div class="pf-box-h"><h2>Latest</h2><span class="pf-count">' + (lt.length ? lt.length + " of " + KINDS.length + " tracked" : "") + "</span></div>" +
      (lt.length ? '<ul class="ms-latest">' + lt.map(function (x) {
        var ch = x.change == null ? "First one" : Math.abs(x.change) < 0.05 ? "No change since " + P.day(parseDay(x.since)) : (x.change > 0 ? "+" : "−") + fmt(Math.abs(x.change)) + " " + x.unit + " since " + P.day(parseDay(x.since));
        return '<li><span class="pf-k">' + esc(x.name) + '</span><b class="ms-v">' + fmt(x.value) + '<small> ' + x.unit + '</small></b><span class="pf-s">' + esc(ch) + '</span><span class="pf-s">' + esc(P.day(parseDay(x.date))) + "</span></li>";
      }).join("") + "</ul>" : '<p class="pf-sub">Nothing logged yet. Your first measurement will show up here.</p>') + "</section>";
    if (rows.length) {
      html += '<section class="pf-box"><div class="pf-box-h"><h2>History</h2><span class="pf-count">' + rows.length + (rows.length === 1 ? " entry" : " entries") + '</span></div><ul class="ms-hist">' +
        rows.map(function (r) {
          var shown = toUnit(+r.value, r.unit, u);
          return '<li><span class="ms-hd">' + esc(P.day(parseDay(r.measured_on))) + '</span><span class="ms-hk">' + esc(NAME[r.kind] || r.kind) + '</span><b>' + fmt(shown) + " " + u + "</b>" +
            (confirmId === r.id ? '<span class="ms-confirm">Delete? <button type="button" class="pf-edit" data-act="del-yes" data-id="' + r.id + '">Yes</button><button type="button" class="pf-edit" data-act="del-no">No</button></span>'
              : '<button type="button" class="pf-edit" data-act="del" data-id="' + r.id + '" aria-label="Delete ' + esc((NAME[r.kind] || r.kind) + ", " + P.day(parseDay(r.measured_on))) + '">Delete</button>') + "</li>";
        }).join("") + "</ul></section>";
    }
    html += '<p class="pf-note ms-foot"><a href="/profile/">Back to your profile</a></p>';
    root.innerHTML = html;
  }

  function save(form) {
    var raw = String(form.value.value || "").trim().replace(",", "."), v = Number(raw), d = form.date.value, k = form.kind.value, u = unit(), today = P.todayISO();
    formErr = "";
    if (!/^\d{1,3}(\.\d)?$/.test(raw) || !(v > 0) || v >= (u === "cm" ? 500 : 200)) formErr = "Enter a number like " + (u === "cm" ? "85.5" : "34.5") + ".";
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today || d < "2000-01-01") formErr = "Pick a date up to today.";
    if (formErr) { render(); var bad = root.querySelector(formErr.indexOf("date") >= 0 ? "[name=date]" : "[name=value]"); if (bad) bad.focus(); return; }
    put(KIND_KEY, k); saving = true; render();
    var row = { user_id: A.user().id, kind: k, measured_on: d, value: Math.round(v * 10) / 10, unit: u };
    A.client().then(function (c) {
      return c.from("body_measurements").upsert(row, { onConflict: "user_id,kind,measured_on" }).select("id, kind, measured_on, value, unit");
    }).then(function (r) {
      if (r.error) throw r.error;
      var saved = (r.data && r.data[0]) || row;
      rows = rows.filter(function (x) { return !(x.kind === saved.kind && x.measured_on === saved.measured_on); }).concat([saved])
        .sort(function (a, b) { return a.measured_on < b.measured_on ? 1 : a.measured_on > b.measured_on ? -1 : 0; });
      saving = false; render();
      A.toast((NAME[k] || "Measurement") + " saved.");
      if (A.xpCheck) A.xpCheck("Measurement recorded");   // "+20 XP · Measurement recorded" when it earned some
    }).catch(function () { saving = false; formErr = "Couldn't save that. Check your connection and try again."; render(); });
  }

  root.addEventListener("submit", function (e) { if (e.target.classList.contains("ms-form")) { e.preventDefault(); save(e.target); } });
  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b) return;
    if (b.dataset.unit) {
      var form = root.querySelector(".ms-form"), keep = form ? { kind: form.kind.value, value: form.value.value, date: form.date.value } : null;
      put(UNIT_KEY, b.dataset.unit); render();
      if (keep) { var f = root.querySelector(".ms-form"); f.kind.value = keep.kind; f.value.value = keep.value; f.date.value = keep.date; }
      root.querySelector('[data-unit="' + b.dataset.unit + '"]').focus();
      return;
    }
    var act = b.dataset.act;
    if (act === "reload") { state = "loading"; render(); load().then(render, function () { state = "error"; render(); }); }
    if (act === "del") { confirmId = b.dataset.id; render(); var y = root.querySelector('[data-act="del-yes"]'); if (y) y.focus(); }
    if (act === "del-no") { confirmId = null; render(); }
    if (act === "del-yes") {
      var id = b.dataset.id; b.disabled = true;
      A.client().then(function (c) { return c.from("body_measurements").delete().eq("id", id); }).then(function (r) {
        if (r.error) throw r.error;
        rows = rows.filter(function (x) { return x.id !== id; }); confirmId = null; render(); A.toast("Deleted.");
      }).catch(function () { b.disabled = false; A.toast("Couldn't delete that. Try again."); });
    }
  });

  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { state = "loading"; render(); load().then(render, function () { state = "error"; render(); }); }
    lastUser = uid;
    if (!uid) { state = "loading"; rows = []; }
    if (!uid || state !== "loading") render();
  }
  P.whenAuth(function (auth) {
    A = auth;
    render();
    if (A && A.enabled && A.staging) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
})();
