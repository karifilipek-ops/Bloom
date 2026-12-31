// The customize screen (/profile/character/): pick a character, its colours, and (later) clothing; set the name
// shown on the profile. Saves to the `profiles` row. Behind the ACCOUNTS_LIVE switch like the rest of accounts.
// - Choices update in place (the chosen chip, the character and the antenna-tip chips); only a new character, whose
//   colours and clothing differ, redraws the screen, and then focus stays on that character.
// - The chosen character smiles, in its tile and in the big preview, for as long as it is chosen (from the page's first
//   drawing too); the others are neutral. A face is only drawn: it is never part of the saved character.
// - Each group (Character, each colour, each clothing slot) is a named radio group with one tab stop: arrow keys move
//   and choose (wrapping), Home and End jump, Space and Enter choose.
// - Unsaved edits are kept as a draft in this tab (sessionStorage bm.charDraft.<uid>) and restored on return; leaving
//   by Back, the tabs, Settings or the wordmark asks first (BMMembers.setLeaveGuard).
(function () {
  var root = document.getElementById("profile");
  if (!root) return;
  var P = window.BMProfile, C = window.BMCharacters, esc = P.esc, A = null;
  var spec = null, remembered = {}, prof = null, av = null, state = "loading", saving = false;
  var nameVal = "", restored = false;
  var COPY = { saved: "Profile saved.", dirty: "Unsaved changes", restored: "Unsaved changes restored.", discard: "Discard", failed: "Couldn't save just now. Try again." };

  // ---------- the display name, as stored ----------
  // NFC, then no control characters, zero-width or direction-override marks (the database refuses them too), spaces
  // collapsed, at most 40 characters. Nothing left: no name (null), never an empty string.
  var NAME_BAD = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
  function cleanName(v) {
    v = String(v == null ? "" : v);
    try { v = v.normalize("NFC"); } catch (e) {}
    v = Array.from(v.replace(NAME_BAD, "").replace(/\s+/g, " ").trim()).slice(0, 40).join("").trim();
    return v || null;
  }
  function specKey(s) { var n = C.normalize(s || {}); return JSON.stringify({ id: n.id, options: n.options, items: n.items }); }
  function dirty() {
    if (!prof || !spec) return false;
    return (cleanName(nameVal) || "") !== (prof.display_name || "") || specKey(spec) !== specKey(prof.character);
  }

  // ---------- draft (this tab only) ----------
  function draftKey() { var u = A && A.user && A.user(); return u ? "bm.charDraft." + u.id : null; }
  function readDraft() { var k = draftKey(); if (!k) return null; try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function writeDraft() {
    var k = draftKey(); if (!k) return;
    try { if (dirty()) sessionStorage.setItem(k, JSON.stringify({ name: nameVal, spec: { id: spec.id, options: spec.options, items: spec.items }, savedAt: Date.now() })); else sessionStorage.removeItem(k); } catch (e) {}
  }
  function clearDraft() { var k = draftKey(); if (k) { try { sessionStorage.removeItem(k); } catch (e) {} } }

  // ---------- leaving with unsaved edits ----------
  function onBeforeUnload(e) { if (!dirty()) return; e.preventDefault(); e.returnValue = ""; }   // best effort: the draft is what protects the edits
  var guarded = false;
  function syncDirty() {
    var d = dirty(), M = window.BMMembers;
    var st = root.querySelector(".pf-dirty"); if (st && st.textContent !== (d ? COPY.dirty : "")) st.textContent = d ? COPY.dirty : "";
    if (d === guarded) return;
    guarded = d;
    if (M && M.setLeaveGuard) M.setLeaveGuard(d ? dirty : null, { discard: function () { clearDraft(); window.removeEventListener("beforeunload", onBeforeUnload); } });
    if (d) window.addEventListener("beforeunload", onBeforeUnload); else window.removeEventListener("beforeunload", onBeforeUnload);
  }
  function changed() { writeDraft(); syncDirty(); }

  // ---------- render ----------
  function render() { return P.keepFocus(root, draw); }
  function draw() {
    if (!(window.BMMembers && window.BMMembers.holding && window.BMMembers.holding(root))) P.setBusy(root, false);   // loading() marks it busy again
    if (!A || !A.enabled) return P.notAvailable(root);
    if (!A.known()) return P.loading(root);
    if (!A.user()) return P.signInPanel(root, A, "Sign in to customize your character");
    if (window.BMMembers) window.BMMembers.shell(A, { tab: "profile", back: "/profile/" });
    if (state === "loading") return P.loading(root);
    if (state === "error") {
      root.innerHTML = '<div class="pf-box pf-center">' + P.srH1("Edit character") + '<p>Couldn&rsquo;t load your character.</p><p><button type="button" class="btn pf-btn" data-act="reload">Try again</button></p></div>';
      return;
    }
    var def = C.defs[spec.id];
    var html = '<h1 class="pf-title mb-title">Edit character</h1>' +
      (restored ? '<div class="mb-logged pf-restore" role="status"><span>' + COPY.restored + '</span><button type="button" data-act="discard">' + COPY.discard + "</button></div>" : "") +
      '<div class="pf-stage" id="pf-avatar"></div>' +
      '<div class="pf-label" id="pf-g-char">Character</div><div class="pf-picks" role="radiogroup" aria-labelledby="pf-g-char">';
    C.list.forEach(function (id) {
      html += '<button type="button" class="pf-pick" role="radio" aria-checked="false" tabindex="-1" data-char="' + id + '"><span class="pf-pick-art" data-art="' + id + '"></span><span>' + esc(C.defs[id].name) + "</span></button>";
    });
    html += "</div>";
    Object.keys(def.options).forEach(function (k) {
      var o = def.options[k];
      html += '<div class="pf-label" id="pf-g-' + esc(k) + '">' + esc(o.label) + '</div><div class="pf-chips" role="radiogroup" aria-labelledby="pf-g-' + esc(k) + '">';
      o.choices.forEach(function (ch) {
        html += '<button type="button" class="pf-chip" role="radio" aria-checked="false" tabindex="-1" data-opt="' + k + '" data-val="' + ch.id + '">' +
          (ch.swatch ? '<i style="background:' + ch.swatch + '"></i>' : '<span class="pf-chip-art" data-tip="' + ch.id + '"></span>') + esc(ch.label) + "</button>";
      });
      html += "</div>";
    });
    // clothing: one slot each; items come from assets/js/character-items.js
    var slots = C.SLOTS.filter(function (slot) { return C.itemsFor(spec.id, slot).length; });      // a slot shows once there is something to wear in it
    if (slots.length) html += '<div class="pf-label">Clothing</div><div class="pf-slots">';
    slots.forEach(function (slot) {
      var items = C.itemsFor(spec.id, slot), name = slot.charAt(0).toUpperCase() + slot.slice(1);
      {
        html += '<div class="pf-slot"><b aria-hidden="true">' + name + '</b><div class="pf-chips" role="radiogroup" aria-label="' + name + '">' +
          '<button type="button" class="pf-chip" role="radio" aria-checked="false" tabindex="-1" data-slot="' + slot + '" data-val="">None</button>' +
          items.map(function (it) {
            return '<button type="button" class="pf-chip" role="radio" aria-checked="false" tabindex="-1" data-slot="' + slot + '" data-val="' + esc(it.id) + '">' + esc(it.name || it.id) + "</button>";
          }).join("") + "</div></div>";
      }
    });
    html += (slots.length ? "</div>" : "") +
      '<label class="pf-label" for="pf-name">Display name</label>' +
      '<input class="pf-text" id="pf-name" maxlength="40" autocomplete="nickname" placeholder="' + esc(A.firstName() || "Your name") + '">' +
      '<p class="pf-dirty" role="status"></p>' +
      '<button type="button" class="btn pf-log" data-act="save"' + (saving ? " disabled" : "") + ">" + (saving ? "Saving&hellip;" : "Save profile") + "</button>" +
      '<p class="pf-err" role="alert" hidden></p>';
    root.innerHTML = html;
    root.querySelector("#pf-name").value = nameVal;
    if (av) av.stop();
    av = P.avatar(root.querySelector("#pf-avatar"), spec, window.BMMembers ? 140 : 220, "happy");
    syncChecks();
    root.querySelectorAll("[data-art]").forEach(mountTile);
    mountTips();
    var st = root.querySelector(".pf-dirty"); if (st) st.textContent = dirty() ? COPY.dirty : "";
  }
  // a character on its tile: the chosen one happy, the others neutral
  function mountTile(el) {
    var id = el.dataset.art, face = id === spec.id ? "happy" : "neutral";
    C.mount(el, { id: id, options: (remembered[id] || {}).options }, { k: C.fitScales(C.list, 80, 200)[id], expression: face });   // all three about the same height, still pixel-crisp
    el.setAttribute("data-expression", face);            // for tests
  }
  // antenna tips: show the tip itself on its chip, in the character's current colours
  function mountTips() {
    root.querySelectorAll("[data-tip]").forEach(function (el) {
      var o = {}; Object.keys(spec.options).forEach(function (k) { o[k] = spec.options[k]; }); o.antenna = el.dataset.tip;
      C.mount(el, { id: spec.id, options: o }, { height: 26 });
    });
  }
  // aria-checked from the current choice, and one tab stop per group: the chosen item (or the first)
  function isChosen(b) {
    if (b.dataset.char) return b.dataset.char === spec.id;
    if (b.dataset.opt) return spec.options[b.dataset.opt] === b.dataset.val;
    if (b.dataset.slot != null) return (spec.items[b.dataset.slot] || "") === b.dataset.val;
    return false;
  }
  function syncChecks() {
    root.querySelectorAll("[role=radiogroup]").forEach(function (g) {
      var items = g.querySelectorAll("[role=radio]"), any = false;
      items.forEach(function (b) { var on = isChosen(b); any = any || on; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
      if (!any && items[0]) items[0].tabIndex = 0;
    });
  }

  function choose(b) {
    var was = spec.id;
    if (b.dataset.char) spec = remembered[b.dataset.char] || C.normalize({ id: b.dataset.char });
    else if (b.dataset.opt) spec.options[b.dataset.opt] = b.dataset.val;
    else if (b.dataset.slot != null) { if (b.dataset.val) spec.items[b.dataset.slot] = b.dataset.val; else delete spec.items[b.dataset.slot]; }
    spec = C.normalize(spec);
    remembered[spec.id] = spec;
    if (spec.id !== was) render();                        // another character has other colours and clothing
    else {
      syncChecks(); av.set(spec); mountTips();
      var art = root.querySelector('[data-art="' + spec.id + '"]');
      if (art) mountTile(art);
    }
    changed();
  }

  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button"); if (!b || !A) return;
    if (b.getAttribute("role") === "radio") return choose(b);
    if (b.dataset.act === "reload") { state = "loading"; render(); start2(); }
    if (b.dataset.act === "save") save();
    if (b.dataset.act === "discard") discard();
  });
  root.addEventListener("input", function (e) { if (e.target && e.target.id === "pf-name") { nameVal = e.target.value; changed(); } });
  // the radio-group keys: selection follows focus
  root.addEventListener("keydown", function (e) {
    var b = e.target; if (!b || b.getAttribute("role") !== "radio" || e.altKey || e.ctrlKey || e.metaKey) return;
    var g = b.closest("[role=radiogroup]"); if (!g) return;
    var items = Array.prototype.slice.call(g.querySelectorAll("[role=radio]")), i = items.indexOf(b), j = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % items.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = items.length - 1;
    if (j < 0) return;
    e.preventDefault();
    items[j].focus();
    if (items[j].getAttribute("aria-checked") !== "true") choose(items[j]);
  });

  function discard() {
    clearDraft(); restored = false;
    spec = C.normalize(prof.character || {}); remembered = {}; remembered[spec.id] = spec; nameVal = prof.display_name || "";
    render(); syncDirty();
  }

  function save() {
    var name = cleanName(nameVal);
    saving = true;
    var btn = root.querySelector("[data-act=save]"); btn.disabled = true; btn.innerHTML = "Saving&hellip;";
    av.effort(true);
    var patch = { character: { id: spec.id, options: spec.options, items: spec.items }, display_name: name };
    P.saveProfile(A, patch).then(function () {
      saving = false; prof.display_name = patch.display_name; prof.character = patch.character;
      btn.disabled = false; btn.textContent = "Save profile";
      nameVal = name || ""; var f = root.querySelector("#pf-name"); if (f && f.value !== nameVal) f.value = nameVal;
      clearDraft(); restored = false; var rb = root.querySelector(".pf-restore"); if (rb) rb.remove();
      syncDirty();
      av.effort(false); av.happy();                       // every save, changed or not
      try { sessionStorage.setItem("bm.characterSaved", "1"); } catch (e) {}   // and again on the profile
      A.toast(COPY.saved);
    }).catch(function () {
      saving = false; btn.disabled = false; btn.textContent = "Save profile"; av.effort(false);
      var m = root.querySelector(".pf-err"); m.hidden = false; m.textContent = COPY.failed;
    });
  }

  var lastUser = null;
  function start2() {
    P.loadProfile(A).then(function (p) {
      prof = p; spec = C.normalize(p.character || {}); nameVal = p.display_name || ""; restored = false;
      var d = readDraft();
      if (d && d.spec) {                                  // edits left unsaved in this tab: back as they were
        var was = { n: nameVal, s: spec };
        nameVal = d.name == null ? "" : String(d.name); spec = C.normalize(d.spec);
        if (dirty()) restored = true; else { nameVal = was.n; spec = was.s; clearDraft(); }
      }
      remembered = {}; remembered[spec.id] = spec;
      state = "ready"; render(); syncDirty();
    }).catch(function () { state = "error"; render(); });
  }
  function onAuth() {
    var u = A.user(), uid = u && u.id;
    if (uid && uid !== lastUser) { state = "loading"; prof = null; start2(); }
    if (!uid) { prof = null; syncDirty(); }
    lastUser = uid;
    render();
  }
  P.whenAuth(function (auth) {
    A = auth; render();
    if (A && A.enabled) { document.addEventListener("bm:auth-change", onAuth); onAuth(); }
  });
})();
