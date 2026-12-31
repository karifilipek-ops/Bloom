// Edit character: a third of the screen is four boxes that say "Coming soon", and the character has scrolled away by the time you reach Shirt.
const JS = "assets/js/character-edit.js", CSS = "assets/css/profile.css";
export default {
  id: "09", title: "See the character while you dress them",
  variants: { only: [
    { file: JS, find: `    html += '<div class="pf-label">Clothing</div><div class="pf-slots">';
    C.SLOTS.forEach(function (slot) {`, put: `    var slots = C.SLOTS.filter(function (slot) { return C.itemsFor(spec.id, slot).length; });      // a slot shows once there is something to wear in it
    if (slots.length) html += '<div class="pf-label">Clothing</div><div class="pf-slots">';
    slots.forEach(function (slot) {` },
    { file: JS, find: `      if (!items.length) {
        html += '<div class="pf-slot pf-slot-empty"><b>' + name + "</b><span>Coming soon</span></div>";
      } else {
`, put: `      {
` },
    { file: JS, find: `    html += "</div>" +
      '<p class="pf-dirty" role="status"></p>' +`, put: `    html += (slots.length ? "</div>" : "") +
      '<label class="pf-label" for="pf-name">Display name</label>' +
      '<input class="pf-text" id="pf-name" maxlength="40" autocomplete="nickname" placeholder="' + esc(A.firstName() || "Your name") + '">' +
      '<p class="pf-dirty" role="status"></p>' +` },
    { file: JS, find: `      '<div class="pf-stage" id="pf-avatar"></div>' +
      '<label class="pf-label" for="pf-name">Display name</label>' +
      '<input class="pf-text" id="pf-name" maxlength="40" autocomplete="nickname" placeholder="' + esc(A.firstName() || "Your name") + '">' +
      '<div class="pf-label" id="pf-g-char">`, put: `      '<div class="pf-stage" id="pf-avatar"></div>' +
      '<div class="pf-label" id="pf-g-char">` },
    { file: CSS, append: `/* Edit character: everything that changes how they look fits one phone screen with them, and the boxes are drawn like every other box on the site */
html.mb-on .profile:has(> .pf-picks) { gap: 14px; }
html.mb-on .profile:has(> .pf-picks) .pf-title.mb-title { margin: 2px 0 -34px; }
html.mb-on .profile:has(> .pf-picks) #pf-avatar.pf-stage { height: 128px; padding-top: 0; }
html body .profile:has(> .pf-picks) .pf-label { margin: 4px 0 -4px; }
.profile:has(> .pf-picks) :is(.pf-pick, .pf-chip, .pf-text) { border: 1px solid #c9cad2; }
.profile:has(> .pf-picks) .pf-pick { border-radius: 12px; padding: 8px 4px 7px; }
.profile:has(> .pf-picks) .pf-chip { border-radius: 12px; gap: 7px; padding: 6px 11px 6px 9px; }
.profile:has(> .pf-picks) .pf-chips { gap: 8px; }
.profile:has(> .pf-picks) .pf-chip i { width: 22px; height: 22px; border-width: 1px; border-color: #9a9cb4; }
.profile:has(> .pf-picks) :is(.pf-pick, .pf-chip)[aria-checked="true"] { border-color: var(--accent-edge); box-shadow: 0 0 0 3px var(--accent); }
.profile:has(> .pf-picks) .pf-log { border: 1px solid var(--accent-edge); }
.profile:has(> .pf-picks) .pf-dirty:empty { display: none; }` },
  ] },
};
