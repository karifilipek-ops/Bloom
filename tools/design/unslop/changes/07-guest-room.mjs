// Profile, signed out: a sign-in box on an empty page, and a second Sign in button under it. The room is the best thing the site has drawn and only members ever see it.
const JS = "assets/js/profile.js", CSS = "assets/css/profile.css";
export default {
  id: "07", title: "Let visitors into the room",
  variants: { only: [
    { file: JS, find: `  function dropRoom() { if (room) { room.destroy(); room = null; } }`, put: `  function dropRoom() { if (room) { room.destroy(); room = null; } }
  // Signed out: the same room, with the first character in it, over the sign-in box. It walks about and answers a tap, as a member's does.
  var guest = null;
  function dropGuest() { if (guest) { guest.destroy(); guest = null; } }
  function guestRoom() {
    var box = root.querySelector(":scope > .pf-signin"); if (!box) return;
    if (!guest) { guest = window.BMRoom.mount(window.BMCharacters.normalize({})); guest.el.classList.add("pf-guest"); }
    if (guest.el.nextElementSibling !== box) root.insertBefore(guest.el, box);
  }` },
    { file: JS, find: `    if (!A || !A.enabled) { M.unshell(); return P.notAvailable(root); }`, put: `    if (A && (!A.enabled || A.user())) dropGuest();
    if (!A || !A.enabled) { M.unshell(); return P.notAvailable(root); }` },
    { file: JS, find: `return P.signInPanel(root, A, "Sign in to see your profile"); }`, put: `P.signInPanel(root, A, "Sign in to make it yours"); return guestRoom(); }` },
    { file: CSS, append: `/* signed out (profile.js, guestRoom): the room, then the sign-in box in the site's own panel, and no second Sign in button in the footer */
.pf-room.pf-guest { margin: 0 auto -6px; }
.pf-guest + .pf-signin { width: 100%; max-width: 460px; margin: 0 auto; border: 1px solid var(--panel-edge); border-radius: 18px; background: var(--panel); box-shadow: 0 5px 0 var(--panel-lip); box-sizing: border-box; }
body:has(.pf-guest + .pf-signin) .bm-acct-foot { display: none; }` },
  ] },
};
