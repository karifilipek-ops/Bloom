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
    // the same control comes back disabled (a Save button while it saves): it can't hold focus, so the fallback gets it
    draw(); box.querySelector('[data-v="side"]').focus();
    P.keepFocus(box, () => { draw('<h2 data-focus-fallback>Sheet</h2>'); box.querySelector('[data-v="side"]').disabled = true; });
    out.disabled = document.activeElement.tagName === "H2" && document.activeElement.getAttribute("tabindex") === "-1";
    // a form control with only a name (no data-act, no id) is found again by its name; a radio or checkbox by its
    // name and value
    const form = (chk) => { box.innerHTML = '<h1>Form</h1><input type="date" name="when"><input type="radio" name="side" value="left"' + (chk === "left" ? " checked" : "") + '><input type="radio" name="side" value="right"' + (chk === "right" ? " checked" : "") + ">"; };
    form(); box.querySelector('[name="when"]').focus(); P.keepFocus(box, () => form());
    out.byName = document.activeElement.getAttribute("name") === "when" && document.activeElement.isConnected;
    form("right"); box.querySelector('[value="right"]').focus(); P.keepFocus(box, () => form("right"));
    out.byNameValue = document.activeElement.getAttribute("value") === "right" && document.activeElement.isConnected;
    box.remove();
    return out;
  });
  ok(r.has, "keepFocus: BMProfile.keepFocus exists (the one shared helper)");
  ok(r.sameKey, "keepFocus: focus returns to the re-rendered button with the same data-act and data-v");
  ok(r.byId, "keepFocus: an element with only an id gets focus back by id");
  ok(r.fallback, "keepFocus: when the focused control is gone, focus goes to [data-focus-fallback]");
  ok(r.h1, "keepFocus: with no fallback, focus goes to the view's h1 (made focusable with tabindex=-1)");
  ok(r.outsideStays, "keepFocus: focus outside the container (a dialog, the camera) is left where it is");
  ok(r.bodyStays, "keepFocus: nothing focused (first load) stays that way: focus is never pulled onto the page");
  ok(r.disabled, "keepFocus: a control that comes back disabled hands focus to the fallback (a heading made focusable with tabindex=-1), never BODY");
  ok(r.containerStays && r.ret, "keepFocus: focus on the container itself is left alone, and fn's result is returned");
  ok(r.byName, "keepFocus: a form control with only a name gets focus back by its name");
  ok(r.byNameValue, "keepFocus: a radio with only a name gets focus back by its name and value (the same radio, not the first)");
  await ctx.close();

  // ---------- in place: the upload sheet's date input and Replace box keep focus across a re-render ----------
  {
    let off = 0; while (H.iso(off) !== "2026-11-20" && off < 2000) off++;     // the date in exif.jpg, with a front photo saved
    const { ctx, p, errors } = await H.open(b, { path: "/progress-photos/", desktop: true, sessions: [[off, "s1"]], photos: [["s1", "front", "fig0.jpg"]] });
    await p.click('[data-act="add"]'); await H.sleep(200); await p.click('.pp-sheet [data-act="upload"]'); await H.sleep(200);
    await p.setInputFiles("input[data-files]", [H.FIX + "/exif.jpg", H.FIX + "/fig0.jpg"]);
    await p.waitForFunction(() => document.querySelectorAll(".pp-ui").length === 2 && ![...document.querySelectorAll(".pp-ui")].some((li) => li.classList.contains("reading")), null, { timeout: 8000 }).catch(() => {});
    const second = '.pp-ui:nth-child(2) input[name="up-date"]';
    await p.focus(second); await p.fill(second, H.iso(9)); await p.dispatchEvent(second, "change"); await H.sleep(150);
    const f1 = await p.evaluate(() => { const a = document.activeElement; return { name: a.getAttribute("name"), i: a.dataset.i, v: a.value, sheet: !!a.closest("dialog.pp-sheet") }; });
    ok(f1.name === "up-date" && f1.i === "1" && f1.v === H.iso(9) && f1.sheet, "upload sheet: changing a photo's date re-renders the sheet and focus stays on that date input [" + JSON.stringify(f1) + "]");
    const rep = 'input[name="up-rep"]';
    await p.focus(rep); await p.keyboard.press("Space"); await H.sleep(100);
    // another photo's date changing (a re-render of the sheet) while Replace has focus
    await p.$eval(second, (el, d) => { el.value = d; el.dispatchEvent(new Event("change", { bubbles: true })); }, H.iso(10)); await H.sleep(150);
    const f2 = await p.evaluate(() => { const a = document.activeElement; return { name: a.getAttribute("name"), i: a.dataset.i, checked: a.checked, sheet: !!a.closest("dialog.pp-sheet") }; });
    ok(f2.name === "up-rep" && f2.i === "0" && f2.checked && f2.sheet, "upload sheet: Replace ticked with Space keeps focus, also across a re-render of the sheet [" + JSON.stringify(f2) + "]");
    const fb = await p.$eval("dialog.pp-sheet h2", (h) => h.getAttribute("tabindex") === "-1" && h.hasAttribute("data-focus-fallback"));
    ok(fb, "upload sheet: its heading is the focus fallback (tabindex=-1, data-focus-fallback)");
    ok(!errors.length, "upload sheet: no page errors " + JSON.stringify(errors));
    await ctx.close();
  }
  await b.close();
  t.done();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
