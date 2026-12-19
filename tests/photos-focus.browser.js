// The shared focus keeper, BMProfile.keepFocus (CONTRACTS C25), on its own: what it restores after a re-render and
// when it leaves focus alone. The photo and measurement suites check it in place.
//   BASE=http://localhost:8765 node tests/photos-focus.browser.js
const { chromium } = require("playwright");
const H = require("./photos-harness.js");
const t = H.counter(), ok = t.ok;

(async () => {
  const b = await chromium.launch();
  const { ctx, p } = await H.open(b, { path: "/profile/", desktop: true });
  const r = await p.evaluate(() => {
    const P = window.BMProfile, out = {};
    const box = document.createElement("div"); document.body.appendChild(box);
    const draw = (extra) => { box.innerHTML = '<h1>View</h1><button data-act="ang" data-v="front">F</button><button data-act="ang" data-v="side">S</button><input id="rng" type="range">' + (extra || ""); };
    out.has = typeof P.keepFocus === "function";
    if (!out.has) return out;
    draw(); box.querySelector('[data-v="side"]').focus();
    P.keepFocus(box, () => draw());
    out.sameKey = document.activeElement.getAttribute("data-v") === "side" && document.activeElement.isConnected;
    box.querySelector("#rng").focus(); P.keepFocus(box, () => draw());
    out.byId = document.activeElement.id === "rng";
    box.querySelector('[data-v="side"]').focus();
    P.keepFocus(box, () => { box.innerHTML = '<h1>Other</h1><p data-focus-fallback tabindex="-1">x</p>'; });
    out.fallback = document.activeElement.hasAttribute("data-focus-fallback");
    draw(); box.querySelector('[data-v="side"]').focus();
    P.keepFocus(box, () => { box.innerHTML = "<h1>Only a heading</h1>"; });
    out.h1 = document.activeElement.tagName === "H1" && document.activeElement.getAttribute("tabindex") === "-1";
    const outside = document.createElement("button"); outside.textContent = "out"; document.body.appendChild(outside); outside.focus();
    draw(); P.keepFocus(box, () => draw('<p data-focus-fallback tabindex="-1">x</p>'));
    out.outsideStays = document.activeElement === outside;
    document.activeElement.blur(); draw(); P.keepFocus(box, () => draw('<p data-focus-fallback tabindex="-1">x</p>'));
    out.bodyStays = document.activeElement === document.body;
    box.tabIndex = -1; box.focus(); P.keepFocus(box, () => draw('<p data-focus-fallback tabindex="-1">x</p>'));
    out.containerStays = document.activeElement === box;
    out.ret = P.keepFocus(box, () => 42) === 42;
    return out;
  });
  ok(r.has, "keepFocus: BMProfile.keepFocus exists (the one shared helper)");
  ok(r.sameKey, "keepFocus: focus returns to the re-rendered button with the same data-act and data-v");
  ok(r.byId, "keepFocus: an element with only an id gets focus back by id");
  ok(r.fallback, "keepFocus: when the focused control is gone, focus goes to [data-focus-fallback]");
  ok(r.h1, "keepFocus: with no fallback, focus goes to the view's h1 (made focusable with tabindex=-1)");
  ok(r.outsideStays, "keepFocus: focus outside the container (a dialog, the camera) is left where it is");
  ok(r.bodyStays, "keepFocus: nothing focused (first load) stays that way: focus is never pulled onto the page");
  ok(r.containerStays && r.ret, "keepFocus: focus on the container itself is left alone, and fn's result is returned");
  await ctx.close(); await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
