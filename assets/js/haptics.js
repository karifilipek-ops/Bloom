/* Bodymath: small taps in the hand, for a control that asks for them (the ruler, dial.js). No sound, ever.
   It adds nothing to the page until a control calls it, and where a phone can't do it, every call here does nothing.

   Android: navigator.vibrate.
   iPhone:  Safari has no vibrate. The only haptic it gives a web page is its own switch (<input type="checkbox" switch>, 17.4 on), and
            since iOS 26.5 only when a real finger works it: a click made by script is silent. So:
            - a button gets a label for a hidden switch, inside it: the finger's own tap flips it. One tick, as the finger lifts.
            - dragging: strip(), below.
   Looked at and not used: ios-vibrator-pro-max (Dec 2026). It moves the whole page into a <label>, replaces document.body and listens to
   every click on the window. Only its idea for a drag is here, kept to one element. */
(function (global) {
  "use strict";
  var FEEL = {
    light: 8, strong: 16,       // ms of buzz: a mark, and a numbered mark
    gap: 40,                    // ms. Marks going by faster than this are a buzz, not ticks: only the numbered ones are felt, and never closer than this
    deaf: 200                   // ms from a finger landing until an iPhone's switch follows it
  };
  var nav = global.navigator, doc = global.document;
  var buzzes = !!(nav && typeof nav.vibrate === "function");
  var switches = !buzzes && !!nav && nav.maxTouchPoints > 0 && !!global.HTMLInputElement && "switch" in global.HTMLInputElement.prototype;
  var felt = -1e9, asked = -1e9, flip = null;

  // Is this one felt? now: ms. It is told of every mark, so it knows how fast they are going by.
  function allow(strong, now) {
    var fast = now - asked < FEEL.gap; asked = now;
    if (now - felt < FEEL.gap || (fast && !strong)) return false;
    felt = now; return true;
  }
  function tick(strong) {
    if (!buzzes && !flip) return;
    if (!allow(strong, global.performance.now())) return;
    if (flip) return flip();
    if (nav.userActivation && !nav.userActivation.hasBeenActive) return;      // it would only be refused, and logged
    try { nav.vibrate(strong ? FEEL.strong : FEEL.light); } catch (e) {}
  }

  function hiddenSwitch() {
    var n = doc.createElement("input"); n.type = "checkbox"; n.setAttribute("switch", ""); n.tabIndex = -1; n.setAttribute("aria-hidden", "true");
    ["click", "input", "change"].forEach(function (t) { n.addEventListener(t, function (e) { e.stopPropagation(); }); });      // the form never hears of it
    return n;
  }
  // iPhone: a tap on this button ticks. quiet(): true when this press shouldn't (it was held down, and has had its tick's worth).
  function button(el, quiet) {
    if (!switches) return;
    var label = doc.createElement("label"), n = hiddenSwitch();
    label.setAttribute("aria-hidden", "true"); label.style.cssText = "all:unset;display:block;position:absolute;inset:0;cursor:inherit;-webkit-tap-highlight-color:transparent"; n.style.display = "none";
    label.addEventListener("click", function (e) { if (e.target === label && quiet()) e.preventDefault(); });
    label.appendChild(n); el.appendChild(label);
  }
  /* iPhone, dragging: an unseen switch lies over the strip that is dragged. Safari ticks each time a finger dragging a switch carries its thumb to
     the other side, and "the other side" is worked out afresh from the switch's writing direction. So turning the direction round while the
     finger is down is one tick. Felt on an iPhone with Safari 26.6 (Dec 2026). Its limits: Safari starts following the finger after 200ms, so
     a quick swipe is silent; every tick is alike; there is none once the finger has left.
     The switch is four strips wide and set so the finger is always right of its middle, or crossing the middle would tick by itself.
     It lies beside el, not in it: a slider may hold no other control. down(e) hears of the finger, and is to capture it for el.
     True when it is there: it may also hold on to a finger that meant to scroll (follow() in dial.js). */
  function strip(el, down) {
    if (!switches) return;
    var box = doc.createElement("span"), n = hiddenSwitch(), left = true, since = 0;
    box.className = "dial-feel"; box.setAttribute("aria-hidden", "true"); box.style.cssText = "position:absolute;overflow:hidden;opacity:0";
    n.style.cssText = "all:revert;position:absolute;margin:0;top:0;left:-230%;width:400%;height:100%;touch-action:inherit;direction:rtl";
    function rest() { flip = null; n.checked = false; left = true; n.style.direction = "rtl"; }
    function turn() {
      if (global.performance.now() - since < FEEL.deaf) return;      // turned before Safari is following, it would tick late, between two marks
      left = !left; n.style.direction = left ? "rtl" : "ltr"; void global.getComputedStyle(n).direction;
    }
    box.addEventListener("pointerdown", function (e) { if (e.isPrimary) { since = global.performance.now(); flip = turn; } down(e); });
    box.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    ["touchend", "touchcancel"].forEach(function (t) { n.addEventListener(t, function () { flip = null; setTimeout(rest, 0); }, { passive: true }); });
    box.appendChild(n); el.after(box); return true;
  }

  var api = { FEEL: FEEL, allow: allow, tick: tick, button: button, strip: strip };
  global.Haptics = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);
