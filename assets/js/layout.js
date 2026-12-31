// Shared header + footer. Edit the CALCULATORS list to change the nav everywhere.
(function () {
  // ===================== LAUNCH SWITCH (accounts, profile and the Trending Weight Tracker) =====================
  // false: accounts, profile and the Trending Weight Tracker are off everywhere except local development (localhost).
  //        No URL override. Member features are tested on the members branch staging host.
  // true:  on for everyone on the live site.
  var ACCOUNTS_LIVE = true;
  // ===================== LAUNCH SWITCH (progress photos and body measurements) ==================================
  // false: photos and measurements stay on the test site only (auth.js A.photos). No URL parameter or localStorage
  //        key turns them on. vercel.json redirects /progress-photos and /body-measurements on the public hosts
  //        while this is false (tests/launch-switch.test.mjs keeps the two in step).
  var PHOTOS_LIVE = false;   // needs ACCOUNTS_LIVE too; flip both only with Tony's approval
  window.BM_PHOTOS_LIVE = ACCOUNTS_LIVE && PHOTOS_LIVE;
  // ==============================================================================================================
  // The public hosts: the live site and the production deployment's own alias. Production Supabase is used only
  // there. Every copy of this host rule must agree, and tests/hosts.test.js checks that they do:
  //   assets/js/layout.js   BM_PUBLIC_HOST (here)
  //   assets/js/auth.js     LIVE_HOST (its only host rule)
  //   assets/js/members.js  early() fallback for pages that load it before this file
  //   habits/demo/index.html, api/_lib/habits.mjs PRODUCTION_HOSTS (these two also list the legacy trainbloom.com)
  window.BM_PUBLIC_HOST = /^((www\.)?bodymath\.io|trainbloom-calculators\.vercel\.app)$/.test(location.hostname);
  // The shared test site (a vercel.app address) shows what bodymath.io shows: Habits, photos, measurements, XP and Learn
  // stay out of sight, so what Tony reviews there is what would go live. To work on one of those, open the site once with
  // ?unlaunched=1 (kept in that browser; ?unlaunched=0 ends it), or go straight to its own page. Local copies show everything.
  window.BM_UNLAUNCHED = (function () {
    if (window.BM_PUBLIC_HOST) return undefined;           // the live site has its own switches
    if (!/\.vercel\.app$/.test(location.hostname) || /^\/(habits|progress-photos|body-measurements|learn|lab|tools)\//.test(location.pathname)) return true;
    try {
      var q = /[?&]unlaunched=([01])/.exec(location.search);
      if (q) { if (q[1] === "1") localStorage.setItem("bm.unlaunched", "1"); else localStorage.removeItem("bm.unlaunched"); }
      return localStorage.getItem("bm.unlaunched") === "1";
    } catch (e) { return false; }
  })();
  try { localStorage.removeItem("bm.accounts"); } catch (e) {}   // clears an override left by an older version
  // Off the public hosts the member UI stays available; auth.js then uses the staging database when this host has
  // one (/api/habits/env), and otherwise turns accounts off (bm:auth-ready below undoes the early UI).
  window.BM_ACCOUNTS_ON = ACCOUNTS_LIVE || !window.BM_PUBLIC_HOST;
  // XP toasts after a save on the weight, profile and calculator pages ("+10 XP · Weight logged"): false keeps them off
  // on the live site; the test site has them with ?unlaunched=1. Flipped to true in the Habits launch deploy. No URL override.
  var XP_LIVE = false;
  window.BM_XP_ON = XP_LIVE || window.BM_UNLAUNCHED === true;

  // ===================== LAUNCH SWITCH (Learn: Muscle Map) =====================================================
  // false: /learn/ and /learn/muscle-map/ only work on Vercel preview links and local copies. On bodymath.io they
  //        just say "not available yet" (no override), and nothing links to them: no menu entry, no tool listing,
  //        no sitemap entry. Flip to true only when Tony approves the public launch (see learn/README.md).
  var LEARN_LIVE = false;
  window.BM_LEARN_ON = LEARN_LIVE || window.BM_UNLAUNCHED === true;
  // ==============================================================================================================

  // Members beta: a member who was just on a member screen in this tab gets the member chrome (no Calculators menu)
  // from the first frame, so moving between Profile, Weight, Habits and Calculators never shows the public header in between. members.js draws the tab bar at once and confirms (or undoes) this when sign-in is known.
  (function () {
    if (!window.BM_ACCOUNTS_ON) return;
    try {
      var s = JSON.parse(sessionStorage.getItem("bm.mbShell") || "null"), p = location.pathname;
      if (s && s.uid && (p === "/" || /^\/(profile|trending-weight-tracker|progress-photos|habits)\//.test(p)) && !/^\/habits\/demo\//.test(p))
        document.documentElement.classList.add("mb-on", "mb-pre");
    } catch (e) {}
  })();

  // Coming back from the Apple Health shortcut: its weigh-ins ride in the address (#hk=...). Move them out before
  // anything (analytics included) can read the URL; the tracker picks them up from sessionStorage.
  // Also when the page is already open and only the #hk= part changes (no reload): these listeners are added before
  // analytics loads, so they run first and the address is clean by the time anything else looks.
  function takeHealth() {
    if (location.hash.slice(0, 4) !== "#hk=") return;
    try { sessionStorage.setItem("bm.hk.in", location.hash.slice(4)); } catch (e) {}
    history.replaceState(history.state, "", location.pathname + location.search);
    document.dispatchEvent(new Event("bm:hk"));
  }
  takeHealth();
  window.addEventListener("popstate", takeHealth);
  window.addEventListener("hashchange", takeHealth);
  // Coming back from "Continue with Google": move the one-time sign-in code out of the address bar before
  // anything (analytics included) can read it. auth.js picks it up from sessionStorage, if it's fresh (t).
  var qp = new URLSearchParams(location.search);
  // An error return can carry only ?error= or ?error_code= (disabled sign-ups: error=access_denied&error_code=signup_disabled).
  if (qp.has("code") || qp.has("error") || qp.has("error_code") || qp.has("error_description")) {
    try { sessionStorage.setItem("bm.oauth", JSON.stringify({ code: qp.get("code"), error: qp.get("error"), error_code: qp.get("error_code"), error_description: qp.get("error_description"), t: Date.now() })); } catch (e) {}
    ["code", "error", "error_code", "error_description", "state"].forEach(function (k) { qp.delete(k); });
    var rest = qp.toString();
    history.replaceState(history.state, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }
  // Accounts and saving results (see assets/js/auth.js).
  // The TEST SITE (preview links, never bodymath.io) signs in to the staging database, where Habits and XP live:
  // /api/habits/env says whether this host has it (and its public URL and key). The live site never asks.
  // When auth.js turns accounts off on this host (a preview or local copy without a staging database), take back
  // the member UI shown early below: the tracker tile, its menu entry and the member chrome. Registered before
  // auth.js can load, so the event can't be missed.
  document.addEventListener("bm:auth-ready", function () {
    if (window.BMAuth && window.BMAuth.enabled) return;
    window.BM_ACCOUNTS_ON = false;
    document.querySelectorAll("[data-accounts]").forEach(function (el) { el.hidden = true; });
    // the Coming soon teasers hidden for testers (data-guests) are back at once, as on the live site
    document.querySelectorAll("[data-guests]").forEach(function (el) { el.hidden = false; });
    document.querySelectorAll('.nav-menu a[href="/trending-weight-tracker/"]').forEach(function (a) { var li = a.closest("li"); (li || a).remove(); });
    document.documentElement.classList.remove("mb-on", "mb-pre");
    // and what members.js drew from the first frame (the tab bar, the settings button), with this tab's member shell
    if (window.BMMembers && window.BMMembers.unshell) window.BMMembers.unshell();
  }, { once: true });
  // With the accounts switch off (the public hosts while ACCOUNTS_LIVE is false) the sign-in code never downloads:
  // auth-off.js sets the same accounts-off BMAuth as auth.js would there, and fires bm:auth-ready.
  function loadAuth() {
    var au = document.createElement("script");
    au.src = window.BM_ACCOUNTS_ON ? "/assets/js/auth.js" : "/assets/js/auth-off.js";
    au.async = true;
    document.head.appendChild(au);
  }
  // auth.js starts when what it reads as it starts is here: the members code (below, where it loads) and, off the
  // public hosts, this host's staging settings
  var authWaits = 1;
  function authReady() { if (--authWaits === 0) loadAuth(); }
  // The members beta code (members.css and members.js) loads only where accounts can be on (BM_ACCOUNTS_ON above),
  // on the pages that ask for it: home and the calculators mark their layout.js tag data-members (the member pages
  // link it themselves). With accounts off the public site never downloads it. A browser holding a sign-in (or this
  // tab's member shell) gets it written into the page right here, so it's in before the first frame, as when the page
  // linked it (these pages hold their first frame for #sky-ready, after this script): the member chrome from the first
  // frame and no flash. Anyone else gets it without holding the page.
  var ownTag = document.currentScript;
  if (window.BM_ACCOUNTS_ON && ownTag && ownTag.hasAttribute("data-members") && !window.BMMembers) {
    // the shared error classifier (sb-errors.js, C27) runs before members.js, which classifies its errors with it
    var M_ERR = "/assets/js/sb-errors.js";
    var M_CSS = "/assets/css/members.css", M_JS = "/assets/js/members.js";
    authWaits += 3;
    if (sessionHint() && document.readyState === "loading" && !ownTag.async && !ownTag.defer) {
      document.write('<link rel="stylesheet" href="' + M_CSS + '"><script src="' + M_ERR + '"></scr' + 'ipt><script src="' + M_JS + '"></scr' + 'ipt>');
      // the written tags join the page once this script has run: each counts when it has loaded (or failed)
      var left = [M_CSS, M_ERR, M_JS];
      var arrived = function (e) {
        var t = e.target, i = t && /^(LINK|SCRIPT)$/.test(t.tagName) ? left.indexOf(t.getAttribute("href") || t.getAttribute("src")) : -1;
        if (i < 0) return;
        left.splice(i, 1);
        if (!left.length) { document.removeEventListener("load", arrived, true); document.removeEventListener("error", arrived, true); }
        authReady();
      };
      document.addEventListener("load", arrived, true);
      document.addEventListener("error", arrived, true);
    } else {
      var mCss = document.createElement("link"), mJs = document.createElement("script"), mErr = document.createElement("script");
      mCss.rel = "stylesheet"; mCss.href = M_CSS; mJs.src = M_JS;
      mJs.async = false;                                   // inserted scripts with async off run in the order they were added
      mErr.src = M_ERR; mErr.async = false;
      var els = [mCss, mErr, mJs];
      // listeners, not onerror: monitor.js still reports members.js failing to load, as when the page linked it
      els.forEach(function (el) { el.addEventListener("load", authReady); el.addEventListener("error", authReady); });
      els.forEach(function (el) { document.head.appendChild(el); });
    }
  }
  if (window.BM_PUBLIC_HOST || window.BM_HABITS_ENV !== undefined || /^\/(lab|tools)\//.test(location.pathname)) authReady();
  else {
    var env = document.createElement("script");
    env.src = "/api/habits/env";
    env.async = true;
    env.onload = env.onerror = authReady;
    document.head.appendChild(env);
  }
  // Analytics (see assets/js/analytics.js). Never on the member health pages (Profile, Progress photos, Body
  // measurements, Habits): nothing from them (page views, clicks, names) goes to analytics. The Trending Weight
  // Tracker counts only its signed-out landing: a browser holding a session, or one coming back from Google, is
  // skipped before anything loads; otherwise it waits until sign-in is known. Global Privacy Control turns it off.
  var HABITS_PAGE = /^\/habits\//.test(location.pathname);
  var NO_ANALYTICS = /^\/(profile|progress-photos|body-measurements|habits)(\/|$)/.test(location.pathname);
  var SIGNED_OUT_ONLY = /^\/trending-weight-tracker(\/|$)/.test(location.pathname);
  // Analytics is cookieless and stores nothing: remove the visitor id earlier versions kept (PostHog's ph_* keys).
  try { [localStorage, sessionStorage].forEach(function (st) { Object.keys(st).forEach(function (k) { if (/^(ph_|__ph_)/.test(k)) st.removeItem(k); }); }); } catch (e) {}
  function loadAnalytics() {
    var an = document.createElement("script");
    an.src = "/assets/js/analytics.js";
    an.async = true;
    document.head.appendChild(an);
  }
  function sessionHint() {
    try {
      if (sessionStorage.getItem("bm.mbShell") || sessionStorage.getItem("bm.oauth")) return true;
      for (var i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token(-code-verifier)?$/.test(localStorage.key(i))) return true;
    } catch (e) {}
    return false;
  }
  if (NO_ANALYTICS || navigator.globalPrivacyControl === true) { /* none */ }
  else if (!SIGNED_OUT_ONLY) loadAnalytics();
  else if (!sessionHint()) document.addEventListener("bm:auth-ready", function () {
    if (!(window.BMAuth && window.BMAuth.user && window.BMAuth.user()) && !sessionHint()) loadAnalytics();
  }, { once: true });
  // FAQ structured data on pages with an FAQ section (see assets/js/seo-faq.js).
  if (document.querySelector("section.faq > details")) {
    var faq = document.createElement("script");
    faq.src = "/assets/js/seo-faq.js";
    faq.async = true;
    document.head.appendChild(faq);
  }

  var CALCULATORS = [
    ["/calorie-calculator-tdee/", "Calorie Calculator"],
    ["/protein-calculator-1/", "Protein Calculator"],
    ["/fiber-calculator/", "Fiber Calculator"],
    ["/vo2-max-calculator/", "VO2 Max Calculator"],
    ["/1-rep-max-calculator/", "One-Rep Max Calculator"],
    ["/muscle-gain-potential-calculator/", "Muscle Gain Calculator"],
    ["/how-long-should-i-diet-calculator/", "How Long to Diet"],
    ["/where-do-you-rank/", "Where Do You Rank?"],
    ["/supplement-research-index/", "Supplement Research Index"]
  ];
  // Supplement Check is in private preview: add ["/supplement-check/", "Supplement Check"] above at launch.
  if (window.BM_ACCOUNTS_ON) CALCULATORS.push(["/trending-weight-tracker/", "Trending Weight Tracker"]);   // launches with accounts
  // Anything marked data-accounts (e.g. the tracker's home page tile) appears only while accounts are on.
  if (window.BM_ACCOUNTS_ON) Array.prototype.forEach.call(document.querySelectorAll("[data-accounts]"), function (el) { el.hidden = false; });
  // Anything marked data-guests (a Coming soon teaser for a tool testers already have) is hidden while accounts are on,
  // so a tester sees one entry per tool. 
  if (window.BM_ACCOUNTS_ON) Array.prototype.forEach.call(document.querySelectorAll("[data-guests]"), function (el) { el.hidden = true; });

  var here = location.pathname.replace(/index\.html$/, "");
  if (here.slice(-1) !== "/") here += "/";

  // Home page: no header bar (every calculator is linked right there on the page).
  // Calculator pages: just the "Calculators" menu, with a link back to the full list first.
  var isHome = here === "/" || here.indexOf("/lab/") === 0;   // /lab/ pages are test versions of the home page
  if (!isHome && !HABITS_PAGE) {                             // Habits draws its own compact app header
    var items = '<li class="nav-home"><a href="/">All calculators</a></li>' + CALCULATORS.map(function (c) {
      var cur = c[0] === here ? ' aria-current="page"' : "";
      return '<li><a href="' + c[0] + '"' + cur + ">" + c[1] + "</a></li>";
    }).join("");

    var header = document.createElement("header");
    header.className = "site-header";
    // Daylight pages (they have the pixel sky): the "✦ bodymath.io" title, linking home, sits exactly where
    // it does on the home page, with a small "calculators" menu under it. Other pages: the old dark bar.
    var LOGO = '<svg width="21" height="21" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path fill="#6e5eae" d="M3 0h1v1h-1zM0 3h1v1h-1zM6 3h1v1h-1zM3 6h1v1h-1z"/>' +
      '<path fill="#b9abf1" d="M3 1h1v1h-1zM2 2h1v1h-1zM3 2h1v1h-1zM4 2h1v1h-1zM1 3h1v1h-1zM2 3h1v1h-1zM4 3h1v1h-1zM5 3h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM3 5h1v1h-1z"/>' +
      '<path fill="#ffffff" d="M3 3h1v1h-1z"/></svg>';
    // Daylight pages: a "Back to all tools" button (the Supplement Research Index's) in place of the old menu.
    // The home page lists every tool, and going back runs the same trip in reverse (handoff.js).
    var ARROW = '<span aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M21 12H3.6M10.5 4.5 3 12l7.5 7.5"/></svg></span>';
    // Parsed in a <template>, not header.innerHTML: in Chrome 153 that innerHTML ended the #sky-ready hold (the first frame came before members.css)
    var hTpl = document.createElement("template");
    hTpl.innerHTML = document.getElementById("sky")
      ? '<a class="brand-mark" href="/">' + LOGO + '<span>bodymath<span class="io">.io</span></span></a>' +
        '<nav class="nav" aria-label="Site"><a class="alltools" href="/">' + ARROW + "Back to all tools</a></nav>"
      : '<div class="bar">' +
        '<nav class="nav" aria-label="Calculators">' +
        '<button class="nav-toggle" aria-expanded="false" aria-controls="nav-menu">Calculators</button>' +
        '<ul class="nav-menu" id="nav-menu">' + items + "</ul>" +
        "</nav></div>";
    header.appendChild(hTpl.content);
    document.body.insertBefore(header, document.body.firstChild);
    if (window.BMMembers && window.BMMembers.early) window.BMMembers.early();   // members beta: settings button from the first frame

    var nav = header.querySelector(".nav");
    var toggle = header.querySelector(".nav-toggle");
    if (toggle) {   // the old menu (pages without the sky)
    var setOpen = function (open) {
      nav.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    };
    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      setOpen(!nav.classList.contains("open"));
    });
    document.addEventListener("click", function (e) {
      if (!nav.contains(e.target)) setOpen(false);
    });
    // choosing a page from the menu, or leaving by Back with it open: close it at once, so the next page's
    // transition never captures it half-open
    nav.querySelector(".nav-menu").addEventListener("click", function (e) { if (e.target.closest("a[href]")) setOpen(false); });
    window.addEventListener("pageswap", function () { setOpen(false); });
    window.addEventListener("pagehide", function () { setOpen(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) { setOpen(false); toggle.focus(); }   // only when the menu is open: never pull focus out of a field or sheet
    });
    }
  }

  // BEGIN Bodymath Tiny V4 calculators
  if (["/calorie-calculator-tdee","/protein-calculator-1","/vo2-max-calculator","/muscle-gain-potential-calculator","/how-long-should-i-diet-calculator","/fiber-calculator"].includes(location.pathname.replace(/\/(?:index\.html)?$/, ""))) {
/* Tiny • Bodymath footer animations
   The original 22 × 27 homepage poses are the source of truth. Every scene shares
   their native pixel grid. Creatine switches to Bodymath’s original demon cels.
   Standalone, no external imports. Call BodymathTiny.mount(footer, pathname).
*/
(function (global) {
  'use strict';
  const FPS = 12, H = 48, FLOOR = 44;
  const routes = {
    'calorie-calculator-tdee':'calorie', 'protein-calculator-1':'protein',
    '1-rep-max-calculator':'max', 'vo2-max-calculator':'vo2',
    'strength-standards-calculator':'strength', 'muscle-gain-potential-calculator':'muscle',
    'creatine-calculator':'creatine', 'how-long-should-i-diet-calculator':'diet'
  };
  const scenes = {
    // width, first pass in ticks, loop-in, reduced-motion frame, showcase
    home:     [24,116,46, 42,34],
    calorie:  [32, 96, 0, 10,21],
    protein:  [31, 84, 0,  6,19],
    max:      [44,137,101,  0,47],
    vo2:      [52,106,26, 21,35],
    strength: [72,184, 0,  0,148],
    muscle:   [32,264, 0,  4,53],
    creatine: [72,160, 0, 30,117],
    diet:     [43,128, 0, 44,98]
  };
  const ink='#090808', shirt='#1e1e1e', skin='#e8a667', shade='#c78044',
        olive='#b8a868', khaki='#837537', white='#fffefa', lilac='#b9adfa',
        violet='#7068cd', light='#e7e5fc', steel='#8b899e', blue='#72ccf7',
        pink='#ff94b2', gold='#ffce64';
  function load(src) {
    const im=new Image();
    return new Promise((ok,fail)=>{ im.onload=()=>ok(im); im.onerror=fail; im.src='data:image/png;base64,'+src; });
  }
  let sheet,hole,demonSheet;
  const ready=Promise.all([load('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'),load('iVBORw0KGgoAAAANSUhEUgAAAEIAAAAHCAYAAAC8wZs3AAAAbElEQVR4nGNkGAagoqThPynqO3oaGNHFMARoDYh1NDbH4jJn1pxpJLkhLSULwx6CAYHL4YQcisscYh0Ncyy6PaSaQ6w9BEMdl4VpKVlEBwY+cwgBdHsoMQufHaMpgpgUQQswZMuIoQCoUWsAAF53UkktGsbRAAAAAElFTkSuQmCC'),load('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')]).then(a=>{[sheet,hole,demonSheet]=a;});
  const round=Math.round, min=Math.min, max=Math.max;
  function between(t,a,b){return t>=a&&t<b;}
  function ramp(t,a,b,x,y) {return round(x+(y-x)*max(0,min(1,(t-a)/(b-a))));}
  function curve(t,keys) {
    let i=0;while(i+1<keys.length && t>=keys[i+1][0])i++;
    const a=keys[i], b=keys[i+1];
    return a.slice(1).map((v,j)=>!b || t<=a[0]?v:ramp(t,a[0],b[0],v,b[j+1]));
  }
  function localTime(key,t) {
    const [,n,loop]=scenes[key];t=max(0,Math.floor(t));
    return t<n?t:loop+(t-loop)%(n-loop);
  }
  // Whole-pixel character cels. Only the small can and its grip use a finer grid.
  let ctx;
  function block(x,y,w,h,color=ink) {ctx.fillStyle=color;ctx.fillRect(round(x),round(y),w,h);}
  function box(x,y,w,h,color) {block(x,y,w,h); if(w>2&&h>2)block(x+1,y+1,w-2,h-2,color);}
  function at(x,y,fn,flip=false) {
    ctx.save();ctx.translate(round(x),round(y));if(flip)ctx.scale(-1,1);fn();ctx.restore();
  }
  function tile(n=0,start=0,end=27,dy=0) {
    ctx.drawImage(sheet,n*22,start,22,end-start,-11,start-27+dy,22,end-start);
  }
  function line(x,y,u,v,w,color) {
    const n=max(Math.abs(u-x),Math.abs(v-y),1), off=Math.floor(w/2);
    for(let i=0;i<=n;i++)block(x+(u-x)*i/n-off,y+(v-y)*i/n-off,w,w,color);
  }
  function limb(points,width,color,edge) {
    for(let i=1;i<points.length;i++)line(...points[i-1],...points[i],width+(edge?2:0),edge?ink:color);
  }
  function fist(x,y){box(x-2,y-2,4,4,skin);block(x-1,y,1,1,shade);}
  function arm(s,x,y,ex,ey,sy=-12) {
    const points=[[s*4,sy],[ex,ey],[x,y]];
    limb(points,2,shirt,true);limb(points,2,shirt,false);
    if(Math.abs(y-ey)>=2 || Math.abs(x-ex)>=2)line(ex,ey,x,y,2,skin);
    fist(x,y);
  }
  function eyes(e) {
    if(!e||e==='open')return;
    block(-2,-19,7,2,skin);
    for(const x of [-1,3]){
      if(e==='blink'||e==='tired')block(x-1,-18,3,1);
      if(e==='happy'){block(x,-19,1,1);block(x-1,-18,1,1);block(x+1,-18,1,1);}
      if(e==='effort'){const s=x<0?-1:1;block(x+s,-20,1,1);block(x,-19,1,1);block(x+s,-18,1,1);}
      if(e==='out'){block(x,-19,1,1);for(let d of [-1,1]){block(x-1,-19+d,1,1);block(x+1,-19+d,1,1);}}
      if(e==='wow')block(x,-20,1,3);
    }
    if(e==='wow')block(1,-16,1,1);
  }
  function head(e,dx=0,dy=0,turn=false){
    at(dx,dy,()=>{tile(0,0,14);eyes(e);},turn);
  }
  function shoe(x,y,w=6){box(x-3,y-3,w,3,white);}
  // Eight contacts, compression, flight and passing poses. The stance foot travels
  // back under the hip, then the knee lifts as the opposite leg swings through.
  const strides=[
    [[3,-4,6,0],[-4,-5,-7,-3]], [[2,-4,4,0],[-4,-5,-6,-5]],
    [[0,-4,1,0], [2,-6,-3,-4]], [[-2,-4,-3,0],[5,-7,4,-3]],
    [[-4,-5,-7,-3],[3,-4,6,0]], [[-4,-5,-6,-5],[2,-4,4,0]],
    [[2,-6,-3,-4],[0,-4,1,0]], [[5,-7,4,-3],[-2,-4,-3,0]]
  ];
  function legs(step,walk=false) {
    const pair=strides[step%8];
    pair.forEach(([kx,ky,fx,fy],i)=>{
      if(walk){kx=round(kx*.64);ky=-4;fx=round(fx*.65);fy=fy<-2?-1:0;}
      const pants=[[i? -1:1,-6],[kx,ky],[fx-1,fy-2]];
      limb(pants,2,olive,true);limb(pants,2,i?olive:'#998c50',false);
      block(kx-1,ky-1,1,1,khaki);shoe(fx,fy);
    });
    box(-4,-8,8,4,olive);block(-3,-6,2,1,khaki);block(1,-7,2,1,'#d1c085');
  }
  function body(x,y,o={}) {
    const {flip=false,bend=0,e='',dx=0,dy=0,step=-1,walk=false,left,right,look=false}=o;
    at(x,y,()=>{
      if(step>=0)legs(step,walk);
      else if(bend>=2){
        const d=bend>=4?1:0;
        box(-5-d,-6,10+d*2,5,olive);block(-4-d,-5,2,1,khaki);
        block(1,-4,2,1,khaki);block(-1,-3,2,2);shoe(-3-d,0);shoe(3+d,0);
      }else tile(0,21,27);
      if(!left&&!right&&bend===0&&step<0) tile(0,14,21);
      else {
        const bottom=min(-4,-7+bend);
        box(-5,-14+bend,10,bottom+15-bend,shirt);
        block(-4,-13+bend,8,1,shirt);
        const hand=(s,a)=>{
          if(a===false)return;
          if(a){arm(s,...a,-12+bend);return;}
          const z=s<0?4:14;
          ctx.drawImage(sheet,z,14,4,7,z-11,-13+bend,4,7);
        };
        hand(-1,left);hand(1,right);
      }
      head(e,dx,bend+dy,look);
    },flip);
  }
  function glint(x,y,size=2,color=gold){
    if(size<=0)return;
    block(x-size+1,y,2*size-1,1,color);block(x,y-size+1,1,2*size-1,color);
    if(size>1)block(x,y,1,1,white);
  }
  function sweat(x,y) {
    block(x,y-2,1,1,violet);block(x-1,y-1,3,3,violet);block(x,y-1,1,2,blue);block(x,y-1,1,1,white);
  }
  function puff(x,y,n) {
    if(n<0||n>6)return;
    for(const s of [-1,1]){
      const d=n<3?2:1;
      block(x+s*(7+n),y-2-Math.floor(n/3),d,d,white);
      if(n>1&&n<6)block(x+s*(10+n),y-1,2,1,'#9c95ca');
    }
  }
  function home(t) {
    const n=t<12?0:t<14?3:t<15?2:t<30?0:t<41?[4,5,4,5,4,0][Math.floor((t-30)/2)]:t===57||t===58||t===103||t===104?1:Math.floor((t-41)/7)%2===1?2:0;
    const h=[1,2,3,3,3,3,3,2,1][t-2]||0;
    if(h)ctx.drawImage(hole,(h-1)*22,0,22,7,-11,-3,22,7);
    if(t<5)return;
    const y=[18,7,-2,-5,-6,-5,-2][t-5]||0;
    if(t>=12)block(-6,-1,12,2,'rgba(57,48,107,.19)');
    ctx.save();if(y>0){ctx.beginPath();ctx.rect(-12,-40,24,40);ctx.clip();}
    at(0,y,()=>tile(n),t>=19);ctx.restore();
  }
  // The seat sits on the last letter of "Tony". Shoes swing out past the type.
  function seated(t,e,x,y){
    const kick=[0,1,1,0,0,-1,-1,0][Math.floor(t/4)%8], bob=(t%48>=27&&t%48<39)?1:0;
    box(0,-8,9,6,'#96874b');shoe(7,-1-kick);
    box(-5,-9,10,4,olive);box(1,-8,6,7,olive);
    block(-4,-8,7,2,olive);block(1,-7,2,1,khaki);block(-3,-7,2,1,khaki);
    block(3,-5,3,1,'#d0bb7a');shoe(5+kick,0);
    box(-5,-15,10,8,shirt);
    box(-7,-13,4,6,shirt);box(-8,-9,5,4,skin);block(-7,-7,3,1,shade);
    head(e,0,-1+bob);
    arm(1,x,y,6,-11,-13);
  }
  const pen={H:"#481a02",q:khaki,y:olive,R:"#ff3022",S:"#c9c9d1",k:ink,a:skin,o:shade,h:'#bb682c',b:'#efac56',p:pink,r:'#d66087',w:white,
    l:light,v:violet,V:lilac,s:steel,c:blue,d:'#404054',t:shirt,g:gold,m:'#87b0ca'};
  function stamp(x,y,arr){
    for(let j=0;j<arr.length;j++)for(let i=0;i<arr[j].length;i++){
      const color=pen[arr[j][i]];if(color)block(x+i,y+j,1,1,color);
    }
  }
  // Keep the doughnut whole through the loop. Only Tiny's hand, eyes and crumbs move.
  function donut(x,y) {
    stamp(x-5,y-5,[
      '...kkkkk...',
      '..kpppppk..',
      '.kpwwppppk.',
      'kppppppwppk',
      'kpwpkhkpppk',
      'kpphk.khwpk',
      'kppprkrpppk',
      'kprppppprbk',
      '.kbrrprbbk.',
      '..khbbbhk..',
      '...kkkkk...'
    ]);
  }
  function calorie(t) {
    const a=t%48;
    const [x,y]=curve(a,[[0,8,-10],[10,8,-10],[13,7,-11],[17,4,-13],
      [20,4,-13],[21,4,-12],[22,4,-13],[24,4,-13],[27,6,-11],[31,8,-10]]);
    const bite=between(a,17,26);
    const e=bite?'happy':between(t,39,41)||between(t,57,59)?'blink':'';
    seated(t,e,x+3,y+3);
    donut(x,y);fist(x+4,y+3);
    const d=a-22;
    if(d>=0&&d<7){
      block(10+Math.floor(d/2),-15+Math.floor(d*d/5),1,1,'#b8622c');
      if(d>=1&&d<=5)block(10+d,-14+Math.floor(d*d/4),1,1,pink);
    }
  }
  // All poses share this one can and grip. The finer grid lets the three
  // claws remain separate even with the can only five Tiny pixels wide.
  let drinkArt;
  function canWithGrip(){
    if(drinkArt)return drinkArt;
    const bitmap=document.createElement('canvas');
    bitmap.width=16;bitmap.height=20;
    const pen=bitmap.getContext('2d');
    const colors={x:'#18171c',b:'#444353',m:'#868995',s:'#c5c7d0',l:'#eceef3',w:'#fff',a:skin,h:shade,t:shirt,c:'#82c9dc'};
    [
      '.....xxxxxxxx...',
      '.....xmssbbmx...',
      '....xslwwwwlsx..',
      '....xswwwwwwsx..',
      '....xlwwwwwlsx..',
      '....xlxwxwxwsx..',
      '....xlxwxwxwlx..',
      '....xlxwxwxwlx..',
      '....xlxwxwxwlx..',
      '....xlxwxwxwlx..',
      '....xlwwxwwwsx..',
      '..xxxxwwxwwwsx..',
      '.xaaaaxwwwwwsx..',
      '.xaaaaxwwwwwsx..',
      '.xaaaaxmmbmmsx..',
      '.xhaaaxwwwwwsx..',
      '.xhhaxwwccwlsx..',
      '..xxxxlwwwwlsx..',
      '.....xmssmmmx...',
      '.....xxxxxxxx...'
    ].forEach((row,y)=>[...row].forEach((a,x)=>{
      if(colors[a]){pen.fillStyle=colors[a];pen.fillRect(x,y,1,1);}
    }));
    drinkArt=pen.getImageData(0,0,16,20).data;return drinkArt;
  }
  // Keep the outer edge hard on the half-pixel grid. Estimate coverage inside
  // each pixel to avoid the three narrow marks popping on and off on diagonals.
  const sipCels=new Map();
  const offsets=[.15,.38,.62,.85];
  function tippedCan(theta){
    if(sipCels.has(theta))return sipCels.get(theta);
    const src=canWithGrip(), n=48;
    const dst=document.createElement('canvas');dst.width=n;dst.height=n;
    const c=dst.getContext('2d'),im=c.createImageData(n,n);
    const co=Math.cos(theta),si=Math.sin(theta);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      let r=0,g=0,b=0,k=0;
      for(const dx of offsets)for(const dy of offsets){
        const X=x-24+dx,Y=y-24+dy;
        const i=Math.floor(9+co*X-si*Y),j=Math.floor(si*X+co*Y);
        if(i<0||i>=16||j<0||j>=20)continue;
        const p=(j*16+i)*4;
        if(!src[p+3])continue;
        r+=src[p];g+=src[p+1];b+=src[p+2];k++;
      }
      if(k<7)continue;
      const p=4*(y*n+x);
      // A narrow mid-tone range keeps the label sharp at footer size.
      const delta=Math.abs(b-r)<24*k?Math.max(-45,Math.min(45,(g/k-142)*.42)):0;
      im.data[p]=r/k+delta;im.data[p+1]=g/k+delta;im.data[p+2]=b/k+delta;im.data[p+3]=255;
    }
    c.putImageData(im,0,0);
    sipCels.set(theta,dst);return dst;
  }
  function muscle(t){
    // Coordinates describe the silver lip. Rotate the entire cylinder and
    // fingers with the wrist. The lip stays put as the base rises for the sip.
    const a=t%132;
    const path=[
      [0,  9,-16,   0, 4.5,-10],
      [3,  9,-16.5, 0, 5,-10],
      [6,  9,-17,   6, 5.5,-10],
      [10, 8,-17,20, 6,-10],
      [14, 6,-16.5,42, 7,-10.5],
      [18, 4,-16,  62, 7.5,-11],
      [21, 2.5,-15.5,77, 8,-11.5],
      [24, 2.5,-15,  86, 8,-12],
      [28, 2.5,-15,  97, 8,-12.5],
      [32, 2.5,-15, 105, 7.5,-13],
      [35, 2.5,-15, 108, 7.5,-13]
    ];
    const u=Math.max(0,Math.min(a-12,100-a,35));
    let j=0;
    while(j<path.length-2&&u>path[j+1][0])j++;
    const p=path[j],q=path[j+1],f=(u-p[0])/(q[0]-p[0]);
    const [x,y,angle,ex,ey]=p.slice(1).map((v,i)=>v+f*(q[i+1]-v));
    const th=angle*Math.PI/180,sn=Math.sin(th),cs=Math.cos(th);
    const gx=x-2.5*cs+7*sn,gy=y+2.5*sn+7*cs;
    // Hold the seated pose through the lift. Only the right arm and eyes move.
    box(2,-9,8,6,'#97894f');shoe(8,-1);
    box(-5,-9,12,4,olive);box(1,-8,6,7,olive);
    block(-4,-8,10,2,olive);block(-3,-7,2,1,khaki);
    block(1,-7,2,1,khaki);block(4,-5,2,1,'#cebe80');shoe(4,0);
    box(-5,-15,10,8,shirt);
    box(-7,-13,4,6,shirt);box(-8,-9,5,4,skin);
    block(-7,-7,3,1,shade);
    const blink=between(a,32,81)||between(a,119,122);
    const expression=blink?'blink':between(a,99,113)&&t<132?'happy':'';
    head(expression,0,-1);
    // The elbow stays between the sleeve and the same point on the grip.
    ctx.save();ctx.scale(.5,.5);
    const joints=[[8,-24],[round(2*ex),round(2*ey)],[round(2*gx),round(2*gy)]];
    limb(joints,6,shirt,true);limb(joints,4,shirt,false);
    ctx.drawImage(tippedCan(th),round(x*2)-24,round(y*2)-24);
    ctx.restore();
  }
  function shaker(x,y,k) {
    if(k===2){stamp(x-4,y-4,['..kk......','.kwwkk....','.kkllwkk..','kdkwwllvkk','kdkVwlVvvk','.kdklVVvvk','..kkkVVvk.','.....kkk..']);}
    else if(k===1){stamp(x-4,y-5,['..kk.....','.kwwk....','kddkkk...','kkdddlk..','.klkwwlk.','.kwwlVVk.','..klVVVvk','..kVVvvvk','...kvvkk.','....kk...']);}
    else stamp(x-3,y-6,['..kkk..','..kwk..','.kkkkk.','kdddddk','kkkkkkk','klwwwlk','klwlllk','kwVVVVk','kVVVvvk','.kVVvk.','.kvvvk.','.kkkkk.']);
  }
  function protein(t){
    const shake=between(t,11,35), a=(t-11)%4;
    let [x,y,k]=curve(t,[[0,9,-9,0],[7,9,-9,0],[10,9,-13,0],[35,9,-13,0],[39,9,-9,0],[44,9,-9,0],[49,9,-13,1],[53,7,-15,2],[63,7,-15,2],[67,9,-13,1],[72,9,-9,0]]);
    if(shake)y=[-15,-12,-9,-12][a];
    const e=shake?'effort':between(t,54,64)||between(t,4,6)?'blink':between(t,72,80)?'happy':'';
    body(0,0,{e,right:[x-2,y+1,6,-10],dy:shake&&a===2?1:0});
    shaker(x,y,k);fist(x-2,y+1);
    if(shake&&a%2===0){
      const d=a===0?-1:1;
      block(9,y+7*d,2,1,violet);block(13,y+5*d,1,2,lilac);
    }
  }
  function plate(x,y,heavy=true){
    const h=heavy?10:8;
    box(x-2,y-h/2,4,h,heavy?'#59596a':'#9796a9');
    block(x-1,y-h/2+1,2,2,heavy?'#9696a5':'#d6d7e1');
    block(x-1,y+h/2-2,2,1,'#38374a');
  }
  function bar(y,weights=3,grip=false){
    box(-18,y-1,36,3,'#dcdcec');
    for(let s of [-1,1]){
      plate(s*11,y,false);
      if(weights&(s<0?1:2))plate(s*14,y);
      if(grip)fist(5*s,y);
    }
  }
  function jump(t,x=0){
    const [y,h]=curve(t,[[0,0,0],[2,0,2],[3,-3,6],[5,-7,8],[7,-8,8],[9,-6,7],[11,0,3],[13,0,0]]);
    const k=h>0;
    body(x,y,{e:'happy',bend:t===1||t===2||t===11?2:0,
      left:k?[-6-round(h*.5),-10-h,-7,-12]:null,right:k?[6+round(h*.5),-10-h,7,-12]:null});
    if(t>3&&t<11){
      glint(x-13,-26, t<8?2:1);glint(x+12,-30,t<6?1:2);
      if(t>=6)glint(x+15,-24,1,violet);
    }
    puff(x,0,t-11);
  }
  function lift(t,heavy) {
    const [c,y]=curve(t,[[0,0,-5],[4,4,-5],[9,4,-5],[13,3,-6],[16,3,-7],[20,2,-8],[23,1,-9],[25,0,-10],[34,0,-10],[37,1,-9],[39,3,-7],[41,4,-5],[44,4,-5],[48,0,-5]]);
    const strain=heavy&&between(t,7,34),shake=strain&&t>=16&&t%4>=2?1:0;
    const hold=between(t,3,45);
    body(0,0,{bend:c,dx:shake,e:strain?'effort':between(t,3,6)?'blink':'',
      left:hold?[-5,y,-5,y-2]:null,right:hold?[5,y,5,y-2]:null});
    bar(y,heavy?3:0,hold);puff(0,0,t-41);
    if(heavy&&between(t,16,29))sweat(-9,-18+Math.floor((t-16)/2));
  }
  // The three falling poses line up with frames 22-24 on the site. Whole cels
  // preserve Tiny's outline at native resolution, including his two hair tips.
  const fallPoses=[
    [-12,-28,[
      '.........kk.........',
      '....kk...kHkkk......',
      '....kHkkkHHHHk......',
      '....kHHHHHHHHHk.....',
      '.kkkHHHHHHkkHHk.....',
      '.kHHHHHHkkaakHk.....',
      '.kHHHHHkaaaaak......',
      'kHHHHkkaaaaaakk.....',
      'kHHHHkaaaaakaak.....',
      'kHHHkaakaaakaak.....',
      '.kHHaaakaaaaaak.....',
      '.kHHyaaaaaaaaak.....',
      '..kHaaaaaaaykk.kkkk.',
      '...kkkoaaakkk.kkaak.',
      '....kkkkkkttkkttaak.',
      '....kttttttttttkkkk.',
      '.....kkkkkttttkk....',
      '.....ktttkaakttk....',
      '.....ktttkaakttk....',
      '......kkkkkktttk....',
      '......kttttttkkk....',
      '......kkkkkkkyyk....',
      '......kkyyyyyyykk...',
      '.......kyqyqqkyyk...',
      '.......kyyyyykyyk...',
      '.......kkkkkkkkkkk..',
      '.......kwwwwkkwwwk..',
      '.......kkkkkkkkkkk..'
    ]],
    [-16,-26,[
      '.........kk.............',
      '......kk.kHk............',
      '......kHHHHkk...........',
      '..kk.kHHHHHHk...........',
      '..kHkkHHHHHHHk..........',
      '..kHHHHHkkakk...........',
      '..kHHHHkaaaak...........',
      '.kHHHHkaaaaaak..........',
      'kHHHHHaaaakkaak.........',
      '.kHHHkaaaaaaaak..kkkk...',
      'kHHHHaaakaaaaykkkkaaak..',
      'kHHHHaakaaaaakttttaaak..',
      '.kHHHaaaaaaakttttkkkk...',
      '.kkHayaaaaakttttkk......',
      '..kkkHoakkktkkkkk.......',
      '...kkHHkkktkkaakk.......',
      '.....kkkktkttaakttk.....',
      '.......kkkttttkttkykkk..',
      '........ktttkkttkyykwwk.',
      '.........kkkttkkyykwwwk.',
      '...........kkkyyykwwwkk.',
      '............kqyykwwwkk..',
      '.............kkkykwkk...',
      '...............kkkk.....'
    ]],
    [-18,-24,[
      '.....kk.....................',
      '.....kHkkk..................',
      '..kkkHHHHHk.................',
      '..kHHHHHHHHk................',
      '...kHHHkkkakkk..............',
      '...kHHkaaaaaak..............',
      'kk.kHHkaaakaak..............',
      'kHHHHkaaaakaaykk............',
      '.kHHHkaaaaaaaaktkkk....kkkk.',
      '.kHHHkaaakaaakttttkkk..kwwk.',
      '.kHHHkaaakaaakttttttkkkwwwwk',
      '.kHHHHkaaaaakkttttttkykwwwk.',
      '.kHHHHHaaaaaktttttttkykkwwk.',
      '..kHHHkyaaaokkkttttkyykkwwk.',
      '..kkHHkkHokkkttkkktkyyqkwk..',
      '...kkkkkHHkkktttakkkyyykwk..',
      '......kkkk..kkttaaakyykwkk..',
      '..............kkkaokyykkk...',
      '.................kkkyyk.....',
      '...................kkk......'
    ]]
  ];
  function fallBack(t) {
    if(t<93){
      const [x,y,rows]=fallPoses[Math.floor((t-87)/2)];
      stamp(x,y,rows);return;
    }
    // One unchanged lying pose. Just the upper edge of the shirt breathes.
    const breath=t>=101&&((t-101)%18)>=9;
    stamp(-4,-15,[
      '.............',
      'kkkkkkkkkkk..',
      'kttttttkyqyk.',
      'kttttttkyyyk.',
      'kttttttkyyyk.',
      'kkkkkkkkyqyk.',
      'kttttaakyyyk.',
      'kttttaakyyyk.',
      'kkkkkkkkkkk..'
    ]);
    stamp(6,-15,['..kkk.','.kwwwk','.kwwkk','.kwkk.','kwwk..','kwwk..','kwwk..','kkk...']);
    if(breath){block(-4,-15,7,1);block(-4,-14,7,1,shirt);}
    at(-10,-11,()=>{ctx.rotate(-Math.PI/2);head('out',0,20);});
    if(t>=101)for(let i=0;i<3;i++){
      const phi=((t-101)/36+i/3)*2*Math.PI;
      glint(-10+round(Math.cos(phi)*7),-22+round(Math.sin(phi)*2),
            Math.sin(phi)>0?2:1,i===2?'#e6a438':gold);
    }
  }
  // Follow the public animation's 31 beats. The shaft always clears the white
  // shoes, and both hands track its height before the plates touch down.
  function maxLift(t){
    const grip=between(t,20,64);
    const [height]=curve(t,[[0,-4],[25,-4],[28,-5],[33,-6],[37,-7],[41,-8],
      [44,-9],[56,-9],[57,-8],[59,-6],[62,-4]]);
    function iron(){
      block(-20,height-1,40,3);block(-19,height,38,1,'#d2d1e0');
      for(const mirrored of [false,true])at(0,height,()=>{
        box(13,-5,4,10,'#555561');block(14,-4,2,3,'#9898a7');
        block(14,3,2,1,'#383743');
        box(16,-4,3,8,'#757585');block(17,-3,1,2,'#b1b2bf');
        if(grip)fist(5,0);
      },mirrored);
    }
    function shoes(){shoe(-3,0);shoe(3,0);}
    function upright(face='',n=0){
      tile(n,14);shoes();head(face,0,n===3?2:n===2?1:0);
    }
    function brace(){
      if(t<6){upright();return;}
      const low=between(t,9,11)||t>=14;
      tile(0,21);shoes();box(-5,-14,10,8,shirt);
      for(const mirrored of [false,true])at(0,0,()=>{
        stamp(4,low?-13:-14,low?
          ['.kkk..','ktttk.','ktttk.','ktttk.','.kaak.','.koak.','.kkkk.']:
          ['......','.kk...','kttkkk','kttaak','kttaak','.kkkkk','......']);
      },mirrored);
      head(t>=14?'blink':'',0,low?1:0);
    }
    function deadlift(){
      const [d]=curve(t,[[17,1],[18,2],[21,5],[25,5],[28,4],[33,3],
          [37,2],[41,1],[44,0],[56,0],[57,1],[59,3],[62,5],[63,5],[65,0]]);
      const lean=round(d*.4),effort=between(t,25,56);
      const strain=(t===36||t===37||t===47||t===48||t===54||t===55)?1:0;
      tile(0,21);shoes();
      if(d>1){
        box(-6,-7,11,5,olive);block(-5,-6,3,2,khaki);shoes();
      }
      const top=-13+min(4,d),hand=grip?height:min(-6,-8+d);
      box(-5,top-1,10,-5-top+(d>=3?1:0),shirt);
      for(const s of [-1,1]){
        const x=s*5;
        box(x-2,top,4,hand-top,shirt);
        if(!grip)fist(x,hand);
      }
      head(effort?'effort':between(t,19,22)||between(t,60,63)?'blink':'',lean,min(d,4)+strain);
      if(between(t,33,44))sweat(-9,-20+Math.floor((t-33)/2));
      if(between(t,48,56)){
        block(9,-21,2,1,blue);
        if(t<52)block(11,-23,1,1,blue);
      }
    }
    function celebrate(){
      if(t<68){upright(t===65?'blink':'');return;}
      if(t<70||t===76){upright('happy',3);return;}
      if(t>=77){upright('happy',t===77?2:0);return;}
      const rise=[3,6,7,7,6,3][t-70];
      at(0,-rise,()=>{
        tile(0,21,24);shoe(-3,-1);shoe(3,0);
        box(-5,-14,10,8,shirt);
        for(const mirrored of [false,true])at(0,0,()=>{
          stamp(4,rise>4?-15:-13,[
            '..kkkk','..kaak','.kkoak','kttttk','ktttk.','.kkk..'
          ]);
        },mirrored);
        head('happy');
      });
      if(rise>4){glint(-12,-24,2);glint(12,-27,t>=72?2:1);}
    }
    at(0,-1,()=>{
      if(t<17)brace();
      else if(t<65)deadlift();
      else if(t<81)celebrate();
      else if(t<87)upright(t<83?'blink':'wow',t<85?0:2);
      else fallBack(t);
      iron();
    });
  }
  function meter(x,n,t) {
    const full=n===6;
    box(x-4,-20,8,20,white);
    for(let i=0;i<6;i++)block(x-2,-4-i*3,4,2,i<n?(full?i===5?gold:violet:lilac):light);
    if(!full)stamp(x-5,-26,['kk..kk..kkk','k.k.k.k.k.k','kk..kk..k.k','k...k.k.k.k','k...k.k.kkk']);
    if(full){
      stamp(x-4,-27,['g...g...g','gg.ggg.gg','gkgkgkgkg','.ggggggg.','.kkkkkkk.']);
      if(t%16<9)glint(x-6,-28,2);
    }
  }
  function carry(t,s){
    const [x,h]=curve(t,[[0,0,0],[11,18,0],[15,19,3],[19,18,0],[24,14,0],[27,10,1],[30,10,0]]);
    const walk=t<11||between(t,19,25),grip=between(t,13,28);
    const [px,py]=curve(t,[[0,23,-5],[15,23,-5],[19,23,-10],[24,19,-10],[27,14,-5]]);
    body(x*s,0,{step:walk?Math.floor(t/1.5)%8:-1,walk:true,bend:h,flip:s<0,
      e:between(t,14,19)?'effort':'',right:grip?[px-x,py,5,py-1]:null});
    if(t<28){plate(s*px,py);if(grip)fist(s*(px-2),py);}
  }
  function strength(t) {
    let n=t<11?0:t<18?1:t<129?2:t<133?3:t<139?4:t<145?5:6;
    if(t>180)n=0;
    if(t<55)plate(-23,-5);
    if(t<94)plate(23,-5);
    if(t<5){body(0,0);bar(-5,0);}
    else if(t<36)lift(Math.floor((t-5)*48/31),false);
    else if(t<55){
      body(0,0,{e:t>=40&&t<52?'wow':'',dx:1});
      if(t>=39&&t<53)stamp(8,-31,['.kkk.','k...k','...k.','..k..','.....','..k..']);
      bar(-5,0);
    }else if(t<122){
      if(t<85)carry(t-55,-1);
      else if(t<94)body(-10+ramp(t,85,94,0,10),0,{step:(t-85)%8,walk:true});
      else carry(t-94,1);
      bar(-5,t<83?0:t<121?1:3);
    }else if(t<126) {
      body(ramp(t,122,126,10,0),0,{flip:true,step:t%8,walk:true});bar(-5,3);
    }else if(t<164){lift(Math.floor((t-126)*48/38),true);}
    else {if(t<178)jump(t-164);else body(0,0,{e:'happy'});bar(-5,3);}
    meter(35,n,t);
  }
  // VO2: a side-on, eight-cel run. The shoes move from +5 to +1 to -3
  // in stance. On the fourth cel both shoes clear the belt for one tick.
  function beltRun(phase,lift=0) {
    const step=phase%8;
    const offset=[0,1,0,-1][step%4];
    const legArt=[
      [ -2,0,['kkkkk','kcccmk','kmmccck','.kkkccck','....kkkkkk','....kwwwwk','....kkkkkk'] ],
      [ -2,0,['kkkkk','kcccmk','kmccck','.kkkkkk','.kwwwwk','.kkkkkk'] ],
      [ -5,0,['...kkkkk','..kcmcck','.kcccmkk','.kcckk','kkkkkk','kwwwwk','kkkkkk'] ],
      [ -9,0,['......kkkkk','.....kccmck','...kkcccmkk','kkkcccmkk','kwkcckk','kwkkk','kkk'] ],
      [ -9,-1,['......kkkk','kkk..kccmck','kwkkkccmck','kwkcccmkk','kwkkkkk','kkk'] ],
      [ -7,0,['...kkkkkk','kkkkcmcck','kwkcccmkk','kwkcckk','kwkkk','kkk'] ],
      [ -2,-1,['.kkkkkkkk','.kmccccck','.kcccmmck','..kkccck','..kkkkkk','..kwwwwk','..kkkkkk'] ],
      [ -2,0,['kkkkkkkkk','kcmccccck','kccccmmck','.kkkkkcck','.....kkkkkk','.....kwwwwk','.....kkkkkk'] ]
    ];
    const armArt=[
      [-8,-13,['...kkkkk','..kttttk','.kttttk','kttkkk','ktaaak','.kaaak','..kkk']],
      [-6,-13,['..kkkkk','.kttttk','.ktttk','ktttkk','ktaaak','.kaaak','..kkk']],
      [-4,-13,['.kkkk','.kttk','.kttk','.kttkk','.kkaak','..kaak','..kkkk']],
      [-3,-13,['.kkkk','.kttkk.kkk','.kttttkaak','.ktttaaaak','..kkkkkkk']],
      [-2,-13,['kkkk..kkkk','kttkk.kaak','ktttkkkaak','.ktttaakk','..kkkkkk']],
    ];
    function leg(n,far) {
      const [x,y,rows]=legArt[n];
      const colours={k:ink,c:far?'#928648':olive,m:far?'#766a33':khaki,w:far?'#e3e2f1':white};
      rows.forEach((row,j)=>{for(let i=0;i<row.length;i++){const c=colours[row[i]];if(c)block(x+i,y+j-7,1,1,c);}});
    }
    function swing(n,far) {
      const [x,y,rows]=armArt[[0,1,2,3,4,3,2,1][n]];
      stamp(x+(far?(n===0?0:n===1||n===7?1:2):0),y,rows);
    }
    at(0,offset+lift,()=>{
      leg((step+4)%8,true);
      leg(step,false);
      swing((step+4)%8,true);
      stamp(-4,-14,['..kkkkkkkk','..kttttttk','.ktttttttk','.ktttttttk','.kttttttk.','ktttttttk.','ktttttttk.','kkkkkkkkk.']);
      swing(step,false);
      beltProfile();
    });
  }
  function beltProfile() {
    head('',2);
    const hair='#481800',deep='#391201';
    block(-3,-21,6,1,hair);block(-3,-20,5,1,hair);block(-3,-19,4,1,hair);block(-3,-18,3,1,hair);block(0,-18,1,1,ink);block(1,-19,1,1,ink);block(2,-20,1,1,ink);block(3,-21,1,1,ink);
    block(-3,-17,2,2,deep);block(-2,-17,1,1,ink);block(-1,-17,2,1,skin);block(1,-17,1,1,skin);
    block(-1,-16,1,1,ink);block(0,-16,1,1,shade);block(0,-15,1,1,shade);
    block(1,-18,1,1,skin);
  }
  function treadmill(t) {
    const lit=t>=19,run=between(t,26,69);
    box(-15,-5,32,4,'#666678');
    const cycle=t<63?t-26:37+Math.floor((t-63)/2);
    const belt=run?(cycle*4)%12:0;
    for(let x=-14;x<16;x++)if((x+14+belt)%12<4)block(x,-4,1,1,'#b8b4cd');
    block(-13,-1,4,1);block(11,-1,4,1);
    box(11,-16,4,12,'#9896ab');
    stamp(8,-20,['..kkkkkkk','.kllllllk','klllllllk','kllllllkk','kkkkkkk..']);
    block(11,-19,4,2,lit?violet:steel);if(lit)block(12,-19,2,1,white);
    block(9,-17,1,1,lit?'#4faf8c':'#fa8869');
    if(t<15){
      const [x,y,c]=curve(t,[[0,-24,0,0],[4,-24,0,0],[6,-24,0,2],[7,-22,-4,0],[9,-16,-8,0],[11,-9,-9,0],[13,-3,-7,0],[14,-2,-5,2]]);
      if(t>6&&t<14)at(x,y,()=>beltRun(t===7?2:t===13?4:3,0));
      else body(x,y,{bend:c,e:t===6?'blink':''});
    }else if(t<26||t>=99) {
      const tap=between(t,17,22)||between(t,100,104);
      body(-2,-5,{right:tap?[9,-13,6,-11]:null,dx:tap?1:0});
      if(t>=19&&t<24)glint(15,-23,2,blue);
    }else if(t<69) {
      at(-3,-5,()=>beltRun(cycle));
      if(t>=39&&t%12<7)sweat(-10-Math.floor((t%12)/2),-22+Math.floor((t%12)/2));
    }else if(t<88){
      const [h]=curve(t,[[69,0],[72,3],[76,2],[80,3],[84,2],[86,2],[88,0]]);
      at(-2,-5,()=>{
        tile(0,21);
        stamp(-5,-13,['...kkkkkkkk','..ktttttttk','.kttttttttk','kttttttttk.','ktttttttk..','ktttttttk..','kkkkkkkk...']);
        for(let s of [-1,1]){
          const x=s<0?-4:3;
          box(x,-12,4,6,shirt);
          box(x,-9,4,5,skin);
        }
        head('tired',min(2,h),h);
      });
      if(t>71&&t<83)sweat(-9,-22+Math.floor((t-72)/2));
    }else{
      // Assemble the torso from the centre and right side of the standing cel.
      // Only the fixed far arm is included. One bent arm carries the towel.
      at(-2,-5,()=>{
        tile(0,21);
        ctx.drawImage(sheet,8,14,10,7,-3,-13,10,7);
        block(-5,-13,2,7);block(-4,-13,2,6,shirt);
        const i=t-88;
        const [x,y,elbow,h]=[
          [-5,-9,-5,0],[-7,-10,-6,0],[-7,-12,-7,1],
          [-6,-14,-7,1],[-5,-15,-7,2],[-4,-15,-7,2],
          [-3,-15,-7,2],[-4,-15,-7,2],[-6,-14,-7,1],
          [-7,-12,-6,0],[-6,-10,-5,0]
        ][i];
        head(i>=2&&i<9?'tired':'',0,h);
        const ey=y<-12?-12:-10;
        limb([[-4,-12],[elbow,ey],[x,y]],2,shirt,true);
        limb([[-4,-12],[elbow,ey],[x,y]],2,shirt,false);
        if(i>0&&i<10){
          const high=i>=3&&i<=8;
          stamp(x-2,y-(high?5:3),high?
            ['.kkkk.','kwwwwk','kwwwwk','klllwk','kwwwwk','.kkkk.']:
            ['.kkk.','kwwwk','klwlk','.kkk.']);
        }
        fist(x,y);
      });
    }
  }

  // A fixed glass. Drain slowly, then settle the sand back into the top chamber
  // over several small changes, keeping the seam and both caps anchored.
  function hourglass(t){
    const z=t<94?t/94:t<105?1:t<125?.5+.5*Math.cos((t-105)*Math.PI/20):0;
    const sizes=[6,6,6,5,5,4,3,2,1];
    const top=[],low=[];
    for(let i=0;i<=8;i++){
      const w=sizes[i];
      for(let s of [-1,1]){
        const y=-11+s*(8-i);
        block(-w,y,2*w+1,1,'#39355b');block(-w+1,y,2*w-1,1,'#f8f9ff');
        if(w>2)block(-w+1,y,1,1,'#d9d7f5');
        if(i<8)for(let j=1-w;j<w;j++){
          const p={x:j,y};
          if(s<0)top.push({...p,order:-i+Math.abs(j)*.04});
          else low.push({...p,order:i+Math.abs(j)*.52});
        }
      }
    }
    top.sort((a,b)=>a.order-b.order);low.sort((a,b)=>a.order-b.order);
    function pile(list,n){
      for(let j=0;j<n;j++){
        const {x,y}=list[j];block(x,y,1,1,x===1-sizes[8-Math.abs(y+11)]?'#8074cc':'#a497ee');
      }
    }
    const moved=round(47*z);
    pile(top,47-moved);pile(low,moved);
    if(t<94||t>=125){
      const phase=(t+1)%4;
      for(let j=0;j<8;j++)if(j%4===phase)block(0,-11+j,1,1,'#8173ce');
    }
    for(const y of [-22,-3]){box(-8,y,17,3,lilac);block(-6,y+1,3,1,white);}
  }
  function diet(t){
    at(19,0,()=>hourglass(t));
    // Only the eyes change. Hair, shoulders and feet stay perfectly still.
    const e=between(t,19,21)||between(t,72,74)||between(t,110,112)?'blink':between(t,95,104)?'wow':'';
    body(0,0,{e});
  }
  function glass(x,y,k,empty=false){
    if(!k){
      box(x-3,y-4,6,8,white);block(x-2,y-2,4,5,empty?'#c7c0f6':'#9cdef8');block(x-2,y-2,1,3,white);
    }else{
      stamp(x-3,y-3,['.kk.....','kwlkk...','klwllkk.','klwVVVlk','.kVVVVlk','..kkVlk.','....kk..']);
    }
  }
  function creatine(t,runWidth){
    const tub=ramp(t,84,94,-17,-23),cup=ramp(t,82,94,12,23);
    box(tub-6,-9,12,9,white);
    block(tub-5,-6,10,4,lilac);block(tub-2,-5,4,2,violet);
    block(tub-4,-8,8,1,light);
    const [lidX,lidY]=curve(t,[[0,tub,-9],[4,tub,-9],[7,tub-2,-13],[13,tub-6,-2]]);
    box(lidX-6,lidY-1,12,3,'#514b6a');
    if(t<40 || t>=66)glass(cup,-4,0,t>=37&&t<40);
    if(t<40) {
      const [x,c]=curve(t,[[0,-3,0],[5,-6,2],[9,-7,3],[13,-5,1],[18,-2,0],[24,1,0],[35,1,0],[39,0,0]]);
      const [sx,sy]=curve(t,[[0,-9,-9],[4,-13,-9],[9,-15,-9],[13,-15,-14],[19,-3,-12],[24,6,-13],[28,11,-13],[39,11,-13]]);
      const scooping=t>=7&&t<38, pour=t>=28&&t<38;
      body(x,0,{bend:c,look:t<18,e:between(t,10,12)?'blink':'',left:t<18?false:null,right:t>=18?false:null});
      const hx=sx+ramp(t,16,22,3,-4);
      if(t<38){
        at(x,0,()=>arm(t<18?-1:1,hx-x,sy+1,t<18?-5:5,-9,-12+c));
        if(scooping){
          block(min(hx,sx),sy,Math.abs(hx-sx)+1,1);
          box(sx-2,sy-1,5,3,white);
          if(!pour&&t>=10)block(sx-1,sy-2,3,1,white);
          if(pour)for(let j=0;j<3;j++)block(sx+(j%2),sy+2+(t+2*j)%5,1,1,j===1?white:violet);
        }
        fist(hx,sy+1);
      }
    }else if(t<68){
      const [x,y,k,c]=curve(t,[[40,12,-4,0,3],[43,11,-6,0,2],[47,9,-11,0,0],[51,7,-15,1,0],[58,7,-15,1,0],[61,10,-10,0,0],[65,12,-4,0,3],[67,12,-4,0,2]]);
      body(0,0,{bend:c,e:between(t,51,59)?'blink':'',right:[x-2,y+1,6,-8]});
      if(t<66){glass(x,y,k,true);fist(x-2,y+1);}
    }else if(t<78){
      const x=t<75&&t%4>1?-1:0;
      body(x,0,{bend:t<75?1:0,e:t<74?'effort':''});
      if(t>=74){
        at(x,0,()=>{
          block(-2,-19,7,2,skin);
          stamp(-3,-20,['kk.....kk','.kk...kk.','.kRRkRRk.','..kk.kk..']);
        });
      }
    }else{
      // Reuse the site's actual red-eyed transformation and running cels.
      // Each pose is pinned to its own stance. Never scale, warp or tween the anatomy.
      const anchors={
        9:[28,62],10:[28,62],11:[28,62],12:[29,62],13:[31,61],14:[33,62],15:[33,61],
        16:[33,61],17:[32,61],18:[29,61],19:[31,61],20:[32,61],21:[33,61],
        22:[31,61],23:[32,57],24:[33,55]
      };
      function form(n,x=0){
        const [cx,cy]=anchors[n];
        const skip=n===15?16:0;
        ctx.drawImage(demonSheet,64*(n-1)+skip,0,64-skip,cy,x-cx+skip,-cy,64-skip,cy);
        if(skip)ctx.drawImage(demonSheet,64*(n-1),0,skip,53,x-cx,-cy,skip,53);
      }
      if(t<129){
        const id=t<80?9:t<83?10:t<86?11:t<90?12:t<93?13:t<96?14:t<100?15:
          t<105?16:t<109?17:t<113?18:t<119?19:t<125?20:21;
        form(id);
        if(t>=96&&t<=102)puff(0,0,t-96);
      }else{
        const d=t-129;
        if(d<20){
          const distance=(runWidth+28)*Math.pow(d/19,1.25);
          form(22+d%3,round(distance));
          if(d<7)puff(2,0,d);
        }
      }
      if(t>=96){
        for(let s of [-1,1]){
          const q=min(t-96,6),x=s*(20+q),y=-22+round(21*q*q/36);
          if(q<6){block(x,y,3,2,shirt);block(x+s*2,y-1,2,1,shirt);}
          else {block(s*13-2,-1,6,1,shirt);block(s*14,-2,2,1,ink);}
        }
      }
    }
  }
  const draw={home,calorie,protein,max:maxLift,vo2:treadmill,strength,muscle,creatine,diet};
  const origins={home:12,calorie:13,protein:13,max:22,vo2:33,strength:29,muscle:13,creatine:36,diet:11};
  function height(key){return key==='creatine'?64:H;}
  function rate(key){return key==='muscle'?24:FPS;}
  function render(canvas,key,t,exit) {
    if(key==='muscle'){
      const w=scenes[key][0]*2, h=height(key)*2;
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
      ctx.clearRect(0,0,w,h);ctx.save();ctx.scale(2,2);
      at(origins[key],height(key)-4,()=>muscle(localTime(key,t)));
      ctx.restore();return;
    }
    const w=scenes[key][0], x=origins[key];
    if(canvas.width!==w+(exit||0))canvas.width=w+(exit||0);
    if(canvas.height!==height(key))canvas.height=height(key);
    ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    at(x,canvas.height-4,()=>draw[key](localTime(key,t),canvas.width-x));
  }
  // Position against real text metrics after the pixel font is available.
  function mount(footer,pathname,options={}) {
    if(footer._tiny)footer._tiny.destroy();
    const slug=pathname.replace(/\/index\.html$/,'/').split('/').filter(Boolean).pop();
    const key=options.key||routes[slug]||'home';
    const seated=key==='calorie'||key==='muscle';
    const [w,,,still]=scenes[key];
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    footer.innerHTML='<div class="by-wrap"><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>';
    const wrap=footer.firstElementChild, name=wrap.querySelector('.by-name'), ig=wrap.querySelector('.by-ig-text');
    const canvas=document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');canvas.dataset.tiny=key;
    canvas.style.cssText='position:absolute;display:block;pointer-events:none;image-rendering:pixelated;max-width:none;z-index:2';
    wrap.style.whiteSpace='nowrap';
    wrap.appendChild(canvas);
    if(key==='creatine')footer.style.overflowX='clip';
    let tick=0, timer=0, inView=false, initialized=false, closed=false, extra=0;
    function show(){if(initialized&&!closed)render(canvas,key,options.manual?tick:motion.matches?still:tick,extra);}
    function place(){
      if(closed)return;
      const dpr=window.devicePixelRatio||1, snap=x=>Math.round(x*dpr)/dpr;
      const r=footer.getBoundingClientRect(), nr=name.getBoundingClientRect();
      const scale=Math.max(1,Math.min(round(2*dpr),Math.floor((r.width-nr.width-40)*dpr/(seated?w-origins[key]:w))))/dpr;
      wrap.style.paddingRight=(seated?(w-origins[key])*scale:w*scale+8)+'px';
      wrap.style.paddingTop=(seated?24*scale:key==='creatine'?max(0,round(58*scale)-48):key==='vo2'?max(0,round(42*scale)-45):key==='strength'||key==='max'?max(0,round(38*scale)-52):max(0,round(28*scale)-50))+'px';
      const el=seated?name:ig, mark=document.createElement('span');
      mark.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
      el.insertBefore(mark,el.firstChild);
      const base=mark.getBoundingClientRect().top;
      mark.remove();
      const box=wrap.getBoundingClientRect(),nr2=name.getBoundingClientRect();
      const cs=getComputedStyle(name), m=document.createElement('canvas').getContext('2d');
      m.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;
      const asc=m.measureText('B').actualBoundingBoxAscent||Math.round(parseFloat(cs.fontSize)*.6);
      const startX=nr2.right+(seated?-(origins[key])*scale:8);
      const startY=base-(seated?asc+(FLOOR-5)*scale:(height(key)-4)*scale);
      extra=key==='creatine'?max(0,Math.ceil((r.right-startX)/scale-w)):0;
      canvas.style.width=(w+extra)*scale+'px';canvas.style.height=height(key)*scale+'px';
      canvas.style.left=(snap(startX+window.scrollX)-window.scrollX-box.left)+'px';
      canvas.style.top=(snap(startY+window.scrollY)-window.scrollY-box.top)+'px';
      show();
    }
    function run(){
      clearTimeout(timer);
      if(closed||!initialized||options.manual)return;
      show();
      if(document.hidden||!inView||motion.matches)return;
      timer=setTimeout(()=>{tick++;run();},1000/rate(key));
    }
    const io=!options.manual&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
      inView=entries[entries.length-1].isIntersecting;run();
    }):null;
    if(io)io.observe(wrap);else inView=true;
    window.addEventListener('resize',place);
    window.addEventListener('pageshow',place);
    document.addEventListener('visibilitychange',run);
    if(motion.addEventListener)motion.addEventListener('change',run);
    place();
    if(document.fonts)document.fonts.ready.then(place);
    ready.then(()=>{if(!closed){initialized=true;place();run();}});
    return footer._tiny={key,canvas,seek(t){tick=t;show();},place,destroy(){
      closed=true;clearTimeout(timer);if(io)io.disconnect();
      window.removeEventListener('resize',place);window.removeEventListener('pageshow',place);
      document.removeEventListener('visibilitychange',run);
      if(motion.removeEventListener)motion.removeEventListener('change',run);
      footer.style.overflowX='';delete footer._tiny;
    }};
  }
  global.BodymathTiny = {ready, mount, render, scenes, height, origins, routes, localTime, rate, FPS, H, FLOOR};
})(window);
    var calculatorFooter = document.createElement('footer');
    calculatorFooter.className = 'site-footer';
    document.body.appendChild(calculatorFooter);
    // Fiber has no V4 scene of its own: it reuses the approved protein scene, passed in here so the V4 runtime stays unchanged.
    window.BodymathTiny.mount(calculatorFooter, location.pathname, /^\/fiber-calculator\/?(?:index\.html)?$/.test(location.pathname) ? { key: "protein" } : undefined);
  } else {
    var footer = document.createElement("footer");
    footer.className = "site-footer";
    // 1RM page: keeps its original deadlift footer (Tony chose it over the V4 scene on 2026-12-17). The code from
    // here to the pop-up is the pre-V4 1RM footer, unchanged.
    var DEADLIFT = here.replace(/\/$/, "") === "/1-rep-max-calculator";
    footer.innerHTML = DEADLIFT
      ? '<div class="by-wrap dl-wrap"><div class="dl" aria-hidden="true"></div><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>'
      : '<div class="by-wrap"><i class="peek-hole" aria-hidden="true"></i><div class="peek-clip" aria-hidden="true"><div class="peek"></div></div><i class="peek-shadow" aria-hidden="true"></i><p class="by"><span class="by-name">Built by Tony</span><a class="by-ig" href="https://www.instagram.com/trainbloom" target="_blank" rel="noopener"><span class="by-ig-text">@trainbloom</span><span class="by-arrow" aria-hidden="true">↗</span></a></p></div>';
    document.body.appendChild(footer);
    if (DEADLIFT) {
      // Pixel sprites stay crisp only when each sprite pixel covers a whole number of screen pixels. Otherwise
      // a 1-pixel feature (like an eye) comes out 3 screen pixels wide on one side and 4 on the other.
      // crisp(s): the nearest scale to s that is a whole number of screen pixels per sprite pixel.
      var DPR = window.devicePixelRatio || 1;
      function crisp(s) { return Math.max(1, Math.round(s * DPR)) / DPR; }
      // Lay a sprite out at its native size (whole CSS px, so its frames step by whole pixels) and enlarge it
      // with an exact CSS scale: layout units can't hold sizes like 4/3 px exactly, a scale can.
      function sprite(el, w, h, sc) {
        el.style.width = w + "px"; el.style.height = h + "px";
        el.style.transformOrigin = "0 0"; el.style.scale = String(sc); el.dataset.sc = sc;
      }
      // ...and the sprites have to start on a screen pixel: nudge the footer text block onto the pixel grid and
      // pin sprites that hang off its right edge by their left instead, rounded to a whole screen pixel.
      function gridAlign() {
        var wrap = footer.querySelector(".by-wrap");
        if (!wrap || footer.querySelector(".peek")) return;     // the pop-up guy snaps himself
        wrap.style.transform = "";
        var r = wrap.getBoundingClientRect(), y = r.top + (window.scrollY || 0);
        var dx = Math.round(r.left * DPR) / DPR - r.left, dy = Math.round(y * DPR) / DPR - y;
        if (dx || dy) wrap.style.transform = "translate(" + dx + "px," + dy + "px)";
        Array.prototype.forEach.call(wrap.querySelectorAll(".tm, .tm-guy, .sp, .cr, .cr-props, .dl, .vo, .rk, .rk-meter"), function (el) {
          if (el.dataset.right == null) { var cr = getComputedStyle(el).right; el.dataset.right = cr === "auto" ? "" : parseFloat(cr); }
          if (el.dataset.right === "") return;
          el.style.right = "auto";
          el.style.left = Math.round((wrap.clientWidth - el.offsetWidth * (+el.dataset.sc || 1) - +el.dataset.right) * DPR) / DPR + "px";
        });
      }

      // 1RM page: pixel me beside the text pulling a 1 rep max deadlift. Once he's on screen he shakes out
      // and psyches up, grips the bar, grinds it up squinting, holds the lockout shaking, sets it down, jumps
      // to celebrate, then wobbles, falls back and passes out with X eyes, breathing hard with stars circling
      // his head (that last part loops). One clean barbell is drawn into every frame so it never changes shape.
      (function () {
        var dl = footer.querySelector(".dl"), wrap = footer.querySelector(".by-wrap"), ig = footer.querySelector(".by-ig-text");
        var dpr = DPR, sc = crisp(1.3);           // CSS px per sprite pixel
        var W = 42 * sc, H = 40 * sc, snap = function (v) { return Math.round(v * dpr) / dpr; };
        sprite(dl, 42, 40, sc);
        wrap.style.paddingRight = Math.ceil(W + 12) + "px";
        function frame(n) { dl.style.backgroundPosition = ((n - 1) * 100 / 30) + "% 0"; }
        function place() {                                   // the plates rest on the baseline of "@trainbloom"
          var mark = document.createElement("span");
          mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
          ig.insertBefore(mark, ig.firstChild);
          var base = mark.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
          ig.removeChild(mark);
          dl.style.top = snap(base - H) + "px";
        }
        place();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
        window.addEventListener("resize", place);
        frame(1);
        if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        var SEQ = [[1, 500], [2, 220], [3, 220], [2, 220], [3, 300],              // shake out, psych up
          [4, 260], [5, 450],                                                       // bend down, grip
          [6, 320], [7, 280], [8, 280], [9, 280], [10, 300],                        // grind it up, squinting
          [11, 280], [12, 280], [11, 280], [12, 280],                               // lockout, shaking
          [13, 200], [14, 200], [15, 250], [16, 300],                               // set it down
          [17, 180], [18, 260], [19, 220], [20, 400],                               // jump to celebrate
          [21, 450], [22, 180], [23, 180], [24, 220], [25, 600]];                   // wobble, fall back, out
        var k = 0, LOOP = 26;                                                       // 26-31: breathing, stars circling
        function step() {
          if (k < SEQ.length) { var s = SEQ[k++]; frame(s[0]); setTimeout(step, s[1]); return; }
          frame(LOOP + (k++ - SEQ.length) % 6); setTimeout(step, 260);
        }
        if ("IntersectionObserver" in window) {
          var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); setTimeout(step, 300); } }, { threshold: 0.6 });
          io.observe(dl);
        } else step();
      })();

      gridAlign();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(gridAlign);
      window.addEventListener("resize", gridAlign);
      window.addEventListener("load", gridAlign);
    } else (function () {
      var clip = footer.querySelector(".peek-clip"), peek = footer.querySelector(".peek");
      var wrap = footer.querySelector(".by-wrap"), shadow = footer.querySelector(".peek-shadow");
      var hole = footer.querySelector(".peek-hole");
      function holeSize(n) {                               // 0 = gone, 1..3 = opening sizes
        hole.style.display = n ? "block" : "none";
        if (n) hole.style.backgroundPosition = ((n - 1) * 50) + "% 0";
      }
      peek.innerHTML = '<div class="peek-guy"></div>';
      var guy = peek.firstChild;
      var STAND = 0, BLINK = 1, BREATHE = 2, CROUCH = 3, WAVE_A = 4, WAVE_B = 5;
      var PAD = 50, H = 54, TICK = 1000 / 15;
      // Where the text's ink actually sits (from the font metrics), relative to the top of .by-wrap:
      // he pops out from behind the top line ("Built by Tony") and lands on the bottom line's baseline.
      var ig = footer.querySelector(".by-ig-text");
      var DROP = 0;
      function inkBox(el, sample) {
        // a zero-size marker sitting on the text's baseline gives the exact baseline position
        var mark = document.createElement("span");
        mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
        el.insertBefore(mark, el.firstChild);
        var w = wrap.getBoundingClientRect(), base = mark.getBoundingClientRect().top - w.top;
        el.removeChild(mark);
        var cs = getComputedStyle(el), c = document.createElement("canvas").getContext("2d");
        c.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
        return { top: base - c.measureText(sample).actualBoundingBoxAscent, base: base, right: el.getBoundingClientRect().right - w.left };
      }
      function geometry() {
        var b = inkBox(ig, "t");
        clip.style.bottom = "auto";
        clip.style.top = Math.round(b.base - 140) + "px";              // clip edge = the ground line beside the text
        DROP = 0;
        shadow.style.bottom = "auto"; shadow.style.top = Math.round(b.base - 1) + "px";
      }
      function frame(n) { guy.style.backgroundPosition = (n * 20) + "% 0"; }
      var bx = 0, by = 0;
      function snap(v, base) { return Math.round((base + v) / 2) * 2 - base; }
      function pose(x, y) { peek.style.transform = "translate(" + snap(x, bx) + "px," + snap(y, by) + "px)"; }
      function measure() { peek.style.transform = "none"; var r = peek.getBoundingClientRect(); bx = r.left; by = r.top; }
      var textW = function () { return wrap.offsetWidth - PAD; };

      function idle() {                                    // breathe in/out; now and then a blink
        var n = 0, nextBlink = 6 + Math.floor(Math.random() * 6);
        (function step() {
          n++;
          if (n === nextBlink) { frame(BLINK); nextBlink = n + 6 + Math.floor(Math.random() * 6); setTimeout(function () { frame(STAND); }, 140); }
          else frame(n % 2 ? BREATHE : STAND);
          setTimeout(step, 520);
        })();
      }
      function wave() {                                    // arm up, wiggle the hand twice, arm down
        var seq = [WAVE_A, WAVE_B, WAVE_A, WAVE_B, WAVE_A, STAND], i = 0;
        (function next() {
          frame(seq[i]);
          if (++i < seq.length) setTimeout(next, 170); else setTimeout(idle, 500);
        })();
      }
      // His shadow, centred under his feet: his feet sit 21px in from the left of his 44px box once he faces the text
      // (flipped), and the shadow is 24px wide. Placed from his own spot, so the two can't drift apart.
      function shadowAt(x) { shadow.style.right = "auto"; shadow.style.left = (snap(x, bx) + 21 - 12) + "px"; }
      var landed = false;
      // Where he rests: on the ground line just after the text. Worked out again when the fonts arrive or the window
      // resizes after he has landed, since either one moves the end of the text (and with it his spot).
      function rest() {
        if (!landed) return;
        geometry(); measure();
        var x = textW() + 4;
        pose(x, DROP); shadowAt(x);
      }
      window.addEventListener("resize", rest);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(rest);
      function land() {
        clip.classList.add("free"); peek.style.opacity = 1;
        landed = true; rest(); shadow.classList.add("on");             // (rest() also catches fonts that arrived mid-jump)
        frame(CROUCH);
        setTimeout(function () { frame(BREATHE); }, TICK);                      // soak up the landing...
        setTimeout(function () { frame(STAND); }, TICK * 2);                    // ...and stand
        setTimeout(function () { guy.classList.add("flip"); }, TICK * 2 + 300); // turn to face the text
        setTimeout(wave, TICK * 2 + 1300);                                      // a second later, a little wave
      }
      // Reduced motion: one still frame, standing at rest facing the text, from the start. No pop-up, breathing,
      // blinking or wave.
      if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) {
        frame(STAND); guy.classList.add("flip");
        clip.classList.add("free"); peek.style.opacity = 1; shadow.classList.add("on");
        landed = true; rest(); return;
      }
      function run() {
        geometry(); measure();
        var x2 = textW() + 4;
        var wr = wrap.getBoundingClientRect();              // centred under his feet, on the ground line (pixel-snapped)
        hole.style.left = snap(x2 + 22 - 22, wr.left) + "px";
        hole.style.top = snap(parseFloat(clip.style.top) + 140 - 7, wr.top) + "px";
        // 15fps frames, [x, y]: y = 0 is the ground line (the bottom text line's baseline) right beside
        // the words. He shoots up out of the ground (hidden below that line), hops, and drops back down.
        var path = [[x2, 36], [x2, 14], [x2, -4], [x2, -10], [x2, -12], [x2, -10], [x2, -5]];
        frame(STAND);
        pose(x2, H + 4);                                   // park him out of sight below the ground first
        // (measure() clears his transform, which would otherwise flash him at the left edge of the text)
        // A hole opens in the ground, he shoots up out of it, and it closes behind him while he's in the air.
        var holeAt = { 0: 1, 1: 2, 2: 3, 6: 2, 7: 1, 8: 0 }, LEAD = 3;   // path frame -> hole size
        var f = -LEAD;
        (function step() {
          var hf = f + LEAD;
          if (f < 0) { holeSize(holeAt[hf]); f++; setTimeout(step, TICK); return; }
          if (hf in holeAt) holeSize(holeAt[hf]);
          if (f >= path.length) { holeSize(0); land(); return; }
          var pt = path[f++];
          peek.style.opacity = 1;
          if (pt[1] <= 0) clip.classList.add("free");      // fully out of the ground
          pose(pt[0], pt[1]);
          setTimeout(step, TICK);
        })();
      }
      pose(0, H + 2);
      if ("IntersectionObserver" in window) {
        var io = new IntersectionObserver(function (en) {
          if (en[0].isIntersecting) { io.disconnect(); setTimeout(run, 950); }
        });
        io.observe(footer);
      } else setTimeout(run, 1000);
    })();
  }
  // END Bodymath Tiny V4 calculators

  // Legal links in the footer (X6, A11a): "" off, "A" under the credit, "B" a bottom strip (tests/legal-links)
  var FOOTER_LEGAL = "A";
  if (FOOTER_LEGAL) {
    var legalHTML = '<a href="/privacy/">Privacy</a><span aria-hidden="true">\u00b7</span><a href="/consumer-health-data/">Health data</a>' +
      '<span aria-hidden="true">\u00b7</span><a href="/terms/">Terms</a>';
    var legalNav = function (cls) {
      var n = document.createElement("nav");
      n.className = cls;
      n.setAttribute("aria-label", "Legal");
      // Parsed in a <template>, not nav.innerHTML: in Chrome 153 that innerHTML ended the #sky-ready hold on home
      var t = document.createElement("template"); t.innerHTML = legalHTML; n.appendChild(t.content);
      return n;
    };
    var legalFooter = document.querySelector("body > footer.site-footer");
    if (legalFooter) legalFooter.style.setProperty("--foot", "foot-" + (location.pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"));   // members.css: its own layer between member screens
    if (legalFooter && !legalFooter.querySelector(".bm-legal")) {
      Array.prototype.forEach.call(legalFooter.querySelectorAll(".by-legal"), function (el) { el.parentNode.removeChild(el); });
      legalFooter.appendChild(legalNav(FOOTER_LEGAL === "B" ? "bm-legal bm-legal-b" : "bm-legal"));
    }
    var liftTabs = document.querySelector("body.lift-page > nav.tabbar");
    if (liftTabs && !document.querySelector(".lift-legal")) liftTabs.parentNode.insertBefore(legalNav("bm-legal lift-legal"), liftTabs);
  }

  // The "sign in" button: centred under Tiny and his credit, above the legal links (the Workout tracker hides the shared
  // footer, so there it sits above its own legal links). auth.js puts its button in the same place with this.
  window.BMAcctPlace = function (el) {
    var foot = document.querySelector("body > footer.site-footer"), legal = document.querySelector(".lift-legal") || (foot && foot.querySelector("nav.bm-legal"));
    if (!legal && !foot) return false;
    el.classList.add("bm-acct-foot");
    if (legal) legal.parentNode.insertBefore(el, legal); else foot.appendChild(el);
    return true;
  };
  // It is there from the first frame. auth.js draws it, but auth.js arrives after the page has, and the legal links would
  // move down as it did. Drawn here only when it's certain (the live site, accounts on, nobody signed in on this
  // browser); auth.js takes this same element over (renderAccount), and opens the sign-in sheet then if it was tapped
  // first. Its look is in site.css, which every page has.
  if (window.BM_ACCOUNTS_ON && window.BM_PUBLIC_HOST && !HABITS_PAGE && !/^\/(lab|tools)\//.test(location.pathname) &&
      document.body && !sessionHint() && !document.querySelector(".bm-acct")) {
    var pill = document.createElement("div");
    pill.className = "bm-acct ph-no-capture"; pill.setAttribute("data-early", "");
    var pTpl = document.createElement("template");           // a <template>, as for the header above
    pTpl.innerHTML = '<button type="button" class="bm-acct-btn" aria-haspopup="dialog">sign in</button>';
    pill.appendChild(pTpl.content);
    pill.firstChild.onclick = function () { pill.setAttribute("data-tapped", ""); };
    window.BMAcctPlace(pill);
    var dropPill = function () { if (pill.hasAttribute("data-early") && pill.parentNode) pill.parentNode.removeChild(pill); };
    // no sign-in after all (accounts off, or auth.js didn't load): never a button that does nothing
    document.addEventListener("bm:auth-ready", function () { if (!(window.BMAuth && window.BMAuth.enabled)) dropPill(); }, { once: true });
    document.addEventListener("error", function (e) { if (e.target && e.target.tagName === "SCRIPT" && /\/auth\.js$/.test(e.target.src)) dropPill(); }, true);
  }

  // Header banners (calculator pages and the home page): star dots that each drift on their own
  // small loop, a few of them sparkling.
  // A seeded random keeps the layout the same on every visit.
  var hero = document.getElementById("sky") ? null : document.querySelector(".hero.sm, .hero-art");   // daylight pages have the shared sky instead
  var wide = hero && hero.classList.contains("hero-art");
  var count = wide ? Math.max(30, Math.min(56, Math.round(hero.clientWidth / 20))) : 40;   // home banner: scale to its width
  if (hero) {
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    var stars = document.createElement("div");
    stars.className = "stars";
    stars.setAttribute("aria-hidden", "true");
    for (var k = 0; k < count; k++) {
      var st = document.createElement("i");
      var r = rnd();
      if (r < 0.18) st.className = "s-lav"; else if (r > 0.9) st.className = "s-big";
      st.style.left = (rnd() * 98 + 1).toFixed(1) + "%";
      st.style.top = (rnd() * (wide ? 94 : 72) + 2).toFixed(1) + "%";   // calculator headers keep clear of the grid floor
      st.style.setProperty("--t", (8 + rnd() * 5).toFixed(1) + "s");          // drift loop
      st.style.setProperty("--s", (5.2 + rnd() * 3.4).toFixed(1) + "s");        // sparkle beat (slow)
      if (k % 4 === 0) st.classList.add("spark");                          // 10 of the 40 sparkle
      st.style.setProperty("--d", (-rnd() * 10).toFixed(1) + "s");
      st.style.setProperty("--dx", ((rnd() - 0.5) * 12).toFixed(1) + "px");
      st.style.setProperty("--dy", (-4 - rnd() * 7).toFixed(1) + "px");
      st.style.setProperty("--o", (0.4 + rnd() * 0.4).toFixed(2));
      stars.appendChild(st);
    }
    hero.insertBefore(stars, hero.firstChild);
    hero.classList.add("has-stars");

    // Every 7 seconds a tiny comet streaks across a random patch of the sky.
    if (!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      setInterval(function () {
        if (document.hidden) return;
        var c = document.createElement("i"), right = Math.random() < 0.5;
        var ang = 14 + Math.random() * 20;                                   // degrees below horizontal
        c.className = "comet";
        c.style.left = (right ? 8 + Math.random() * 45 : 45 + Math.random() * 45) + "%";
        c.style.top = (6 + Math.random() * 40) + "%";
        c.style.setProperty("--a", (right ? ang : 180 - ang).toFixed(1) + "deg");
        c.style.setProperty("--len", (90 + Math.random() * 70).toFixed(0) + "px");
        c.addEventListener("animationend", function () { c.remove(); });
        stars.appendChild(c);
      }, 7000);
    }
  }

  // Reveal: wait for the fonts and the images near the top, then fade the page in (see the <head> script).
  if (window.bloomShow) {
    // Fade the top of the page in piece by piece: hero first, then the title, then the cards one after another.
    var plainShow = window.bloomShow;
    window.bloomShow = function () {
      if (!document.documentElement.classList.contains("loading")) return;
      // A member back in this tab (its member shell: html.mb-pre) sees the page at once, as members.js's early() asks:
      // the member chrome and the last view are already there. Everyone else gets the fade-in below.
      if (document.documentElement.classList.contains("mb-pre")) return plainShow();
      // The trip between the home page and a tool (handoff.js, html.bm-a) is the entrance: when the scripts were slow this
      // runs before the page's first frame, and a second entrance under the trip left every piece 16px off when it ended.
      if (document.documentElement.classList.contains("bm-a")) return plainShow();
      var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      var seq = [], vh = window.innerHeight;
      var add = function (el, d) { if (el && el.getBoundingClientRect().top < vh) seq.push([el, d]); };
      var hdr = document.querySelector(".site-header");
      if (hdr) add(hdr, 0);
      var grid = document.querySelector("main .grid");
      var d = 0;
      // a page whose pieces stand deeper than that marks them itself (data-step: the Supplement Research Index)
      var steps = Array.prototype.filter.call(document.querySelectorAll("main [data-step]"), function (el) { return el.offsetParent; });
      Array.prototype.forEach.call(steps.length ? steps : document.querySelectorAll("main > *"), function (el, i) {
        if (el === grid) {
          Array.prototype.forEach.call(grid.children, function (card, j) { add(card, d + j * 90); });
        } else add(el, d);
        d = i === 0 ? 450 : d + 180;   // the hero gets a head start
      });
      var growing = false; try { growing = !!sessionStorage.getItem("bm.grow"); } catch (e) {}   // members: the card grows instead
      seq.forEach(function (s) {
        if (!s[0].animate || growing) return;
        s[0].animate(
          calm ? [{ opacity: 0 }, { opacity: 1 }]
               : [{ opacity: 0, translate: "0 16px" }, { opacity: 1, translate: "0 0" }],
          { duration: 1000, delay: s[1], easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
      });
      plainShow();

      // Cards further down the page fade up the same way as they scroll into view.
      if (grid && "IntersectionObserver" in window) {
        var later = Array.prototype.filter.call(grid.children, function (c) {
          return !seq.some(function (x) { return x[0] === c; });
        });
        later.forEach(function (c) { c.style.opacity = "0"; });
        var io = new IntersectionObserver(function (entries) {
          var n = 0;
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            var c = en.target;
            io.unobserve(c);
            c.style.opacity = "";
            if (c.animate) c.animate(
              calm ? [{ opacity: 0 }, { opacity: 1 }]
                   : [{ opacity: 0, translate: "0 16px" }, { opacity: 1, translate: "0 0" }],
              { duration: 900, delay: n++ * 90, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
          });
        }, { rootMargin: "0px 0px -8% 0px" });
        later.forEach(function (c) { io.observe(c); });
      }
    };
    var waits = [];
    if (document.fonts && document.fonts.load) {
      ['16px "BM Pixel"', "16px VT323", '16px "VT323 Native"', "16px Poppins"].forEach(function (f) { waits.push(document.fonts.load(f).catch(function () {})); });
    }
    Array.prototype.forEach.call(document.querySelectorAll("main img"), function (img) {
      if (img.getBoundingClientRect().top > window.innerHeight * 1.5) return;
      if (!img.complete) waits.push(new Promise(function (r) { img.addEventListener("load", r); img.addEventListener("error", r); }));
    });
    Promise.all(waits).then(function () { requestAnimationFrame(function () { requestAnimationFrame(window.bloomShow); }); });
  }
})();

// An iPhone shows a pressed state (:active) only on a page that listens for touches. Nothing happens here, and nothing waits for it.
document.addEventListener("touchstart", function () {}, { passive: true });
