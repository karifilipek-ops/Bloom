// The customize screen (/profile/character/): pick a character, its colours, and (later) clothing; set the name
// shown on the profile. Saves to the `profiles` row. Behind the ACCOUNTS_LIVE switch like the rest of accounts.
(function () {
  var root = document.getElementById("profile");
  if (!root) return;
  var P = window.BMProfile, C = window.BMCharacters, esc = P.esc, A = null;
  var spec = null, remembered = {}, prof = null, av = null, state = "loading", saving = false;

  function render() { return P.keepFocus(root, draw); }
  function draw() {
    if (!(window.BMMembers && window.BMMembers.holding && window.BMMembers.holding(root))) P.setBusy(root, false);   // loading() marks it busy again
    if (!A || !A.enabled) return P.notAvailable(root);
    if (!A.known()) return P.loading(root);
    if (!A.user()) return P.signInPanel(root, A, "Sign in to customize your character");
    if (window.BMMembers) window.BMMembers.shell(A, { tab: "profile", back: "/profile/" });
    if (state === "loading") return P.loading(root);
    if (state === "error") {
      root.innerHTML = '<div class="pf-box pf-center">' + P.srH1("Edit profile") + '<p>Couldn&rsquo;t load your character.</p><p><button type="button" class="btn pf-btn" data-act="reload">Try again</button></p></div>';
      return;
    }
    var def = C.defs[spec.id];
    var html = '<h1 class="pf-title mb-title">Edit profile</h1>' +
      '<div class="pf-stage" id="pf-avatar"></div>' +
      '<label class="pf-label" for="pf-name">Display name</label>' +
      '<input class="pf-text" id="pf-name" maxlength="40" autocomplete="nickname" placeholder="' + esc(A.firstName() || "Your name") + '">' +
      '<div class="pf-label">Character</div><div class="pf-picks" role="radiogroup" aria-label="Character">';
    C.list.forEach(function (id) {
      html += '<button type="button" class="pf-pick" role="radio" aria-checked="' + (id === spec.id) + '" data-char="' + id + '"><span class="pf-pick-art" data-art="' + id + '"></span><span>' + esc(C.defs[id].name) + "</span></button>";
    });
    html += "</div>";
    Object.keys(def.options).forEach(function (k) {
      var o = def.options[k];
      html += '<div class="pf-label">' + esc(o.label) + '</div><div class="pf-chips" role="radiogroup" aria-label="' + esc(o.label) + '">';
      o.choices.forEach(function (ch) {
        html += '<button type="button" class="pf-chip" role="radio" aria-checked="' + (spec.options[k] === ch.id) + '" data-opt="' + k + '" data-val="' + ch.id + '">' +
          (ch.swatch ? '<i style="background:' + ch.swatch + '"></i>' : '<span class="pf-chip-art" data-tip="' + ch.id + '"></span>') + esc(ch.label) + "</button>";
      });
      html += "</div>";
    });
    // clothing: one slot each; items come from assets/js/character-items.js
    html += '<div class="pf-label">Clothing</div><div class="pf-slots">';
    C.SLOTS.forEach(function (slot) {
      var items = C.itemsFor(spec.id, slot), name = slot.charAt(0).toUpperCase() + slot.slice(1);
      if (!items.length) {
        html += '<div class="pf-slot pf-slot-empty"><b>' + name + "</b><span>Coming soon</span></div>";
      } else {
        html += '<div class="pf-slot"><b>' + name + '</b><div class="pf-chips">' +
          '<button type="button" class="pf-chip" role="radio" aria-checked="' + !spec.items[slot] + '" data-slot="' + slot + '" data-val="">None</button>' +
          items.map(function (it) {
            return '<button type="button" class="pf-chip" role="radio" aria-checked="' + (spec.items[slot] === it.id) + '" data-slot="' + slot + '" data-val="' + esc(it.id) + '">' + esc(it.name || it.id) + "</button>";
          }).join("") + "</div></div>";
      }
    });
    html += "</div>" +
      '<button type="button" class="btn pf-log" data-act="save"' + (saving ? " disabled" : "") + ">" + (saving ? "Saving&hellip;" : "Save profile") + "</button>" +
      '<p class="pf-err" role="alert" hidden></p>';
    root.innerHTML = html;
    root.querySelector("#pf-name").value = prof.display_name || "";
    if (av) av.stop();
    av = P.avatar(root.querySelector("#pf-avatar"), spec, window.BMMembers ? 140 : 220);
    var ks = C.fitScales(C.list, 80, 200);               // all three about the same height, still pixel-crisp
    root.querySelectorAll("[data-art]").forEach(function (el) { C.mount(el, { id: el.dataset.art, options: (remembered[el.dataset.art] || {}).options }, { k: ks[el.dataset.art] }); });
    // antenna tips: show the tip itself on its chip
    root.querySelectorAll("[data-tip]").forEach(function (el) {
      var o = {}; Object.keys(spec.options).forEach(function (k) { o[k] = spec.options[k]; }); o.antenna = el.dataset.tip;
      C.mount(el, { id: spec.id, options: o }, { height: 26 });
    });
  }

  function choose(fn) {
    var name = root.querySelector("#pf-name") && root.querySelector("#pf-name").value;
    fn();
    spec = C.normalize(spec);
    remembered[spec.id] = spec;
    render();
    if (name != null) root.querySelector("#pf-name").value = name;
  }

  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b || !A) return;
    if (b.dataset.char) choose(function () { spec = remembered[b.dataset.char] || C.normalize({ id: b.dataset.char }); });
    if (b.dataset.opt) choose(function () { spec.options[b.dataset.opt] = b.dataset.val; });
    if (b.dataset.slot) choose(function () { if (b.dataset.val) spec.items[b.dataset.slot] = b.dataset.val; else delete spec.items[b.dataset.slot]; });
    if (b.dataset.act === "reload") { state = "loading"; render(); start2(); }
    if (b.dataset.act === "save") save();
  });

  function save() {
    var name = root.querySelector("#pf-name").value.replace(/\s+/g, " ").trim().slice(0, 40);
    saving = true;
    var btn = root.querySelector("[data-act=save]"); btn.disabled = true; btn.innerHTML = "Saving&hellip;";
    av.effort(true);
    var patch = { character: { id: spec.id, options: spec.options, items: spec.items }, display_name: name || null };
    P.saveProfile(A, patch).then(function () {
      saving = false; prof.display_name = patch.display_name; prof.character = patch.character;
      btn.disabled = false; btn.textContent = "Save profile";
      av.effort(false); av.happy();                       // every save, changed or not
      try { sessionStorage.setItem("bm.characterSaved", "1"); } catch (e) {}   // and again on the profile
      A.toast("Character saved.");
    }).catch(function () {
      saving = false; btn.disabled = false; btn.textContent = "Save profile"; av.effort(false);
      var m = root.querySelector(".pf-err"); m.hidden = false; m.textContent = "Couldn't save just now. Try again.";
    });
  }

  var lastUser = null;
  function start2() {
    P.loadProfile(A).then(function (p) {
      prof = p; spec = C.normalize(p.character || {}); remembered = {}; remembered[spec.id] = spec;
      state = "ready"; render();
    }).catch(function () { state = "error"; render(); });
  }
  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { state = "loading"; start2(); }
    lastUser = uid;
    render();
  }
  P.whenAuth(function (auth) {
    A = auth; render();
    if (A && A.enabled) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
})();
