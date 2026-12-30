(function () {
  "use strict";
  var data = function (id) { return JSON.parse(document.getElementById(id).textContent); };
  var files = data("d-files"), use = data("d-use"), pics = data("d-pics"), member = data("d-member"), frame = data("d-frame"), items = data("d-items");
  var PAGE = "calorie-calculator-tdee/index.html", C = "assets/css/", J = "assets/js/";
  var inline = function (s) { return s.replace(/\/assets\/[\w.\/-]+\.(?:svg|png|webp|woff2)(\?v=\d+)?/g, function (m, v) { return pics[v ? m.slice(0, -v.length) : m] || (/^\/assets/.test(m) ? "data:," : m); }); };
  var tag = function (js, attr) { return "<script" + (attr || "") + ">" + js.replace(/<\/script/gi, "<\\/script") + "<\/script>"; };
  // The page thinks it is at its own address; it isn't one here, so its address is written in. The same on both sides.
  var at = function (js) { return js.replace(/\blocation\.(pathname|hostname|search|hash)\b/g, "__AT.$1"); };
  var HARNESS_CSS = "#pv-dot{position:fixed;inset:auto;margin:-19px 0 0 -19px;width:38px;height:38px;padding:0;border:2px solid #1d1b2e;border-radius:50%;background:rgba(29,27,46,.28);pointer-events:none;opacity:0;z-index:2147483647}#pv-dot.on{opacity:1}html{scrollbar-width:none}html::-webkit-scrollbar{display:none}";

  function doc(item, side, id) {
    var get = function (f) { return files[side === "after" && use[item][f] || f]; }, m = item === "06";
    var css = (m ? ["fonts", "site", "day", "profile", "weight-tracker", "members", "auth"] : ["fonts", "site", "day"]).map(function (n) { return "<style>" + inline(get(C + n + ".css")) + "</style>"; }).join("");
    var head = "window.__AT={pathname:" + JSON.stringify(m ? "/trending-weight-tracker/" : "/calorie-calculator-tdee/") + ",hostname:'',search:'',hash:''};window.__V={id:" + JSON.stringify(id) + ",item:" + JSON.stringify(item) + ",inline:null};";
    var bodyfat = {}; Object.keys(pics).forEach(function (k) { if (k.indexOf("/bodyfat/") > 0) bodyfat[k] = pics[k]; });
    head += m ? "" : "(function(P){window.__V.inline=function(s){return s.replace(/\\/assets\\/img\\/bodyfat\\/[\\w.-]+/g,function(k){return P[k]||k})}})(" + JSON.stringify(bodyfat) + ");";
    head += "window.__V.inline=window.__V.inline||function(s){return s};";
    var body;
    if (m) {
      // The member page as it stood with a made-up member, and the site's own sheet() cut out of members.js.
      var src = get(J + "members.js"), a = src.indexOf("  // ---------- bottom sheet ----------"), b = src.indexOf("  // ---------- weigh-in write errors");
      var sheet = "(function(){var reduced=matchMedia('(prefers-reduced-motion: reduce)').matches,ICON={close:" + JSON.stringify(member.sheet.icon) + "},esc=function(s){return s};\n" + src.slice(a, b) +
        "\nvar M=" + JSON.stringify({ html: member.sheet.html, title: member.sheet.title, canvas: member.canvases[0] }) + ";window.__member=function(){document.querySelector('[data-act=sheet]').addEventListener('click',function(){sheet(M.html,{title:M.title,cls:'mb-logsheet'});if(document.activeElement)document.activeElement.blur()});" +
        "var c=document.querySelector('canvas:not(#sky)'),i=new Image();if(c){i.onload=function(){c.getContext('2d').drawImage(i,0,0)};i.src=M.canvas}};})();";
      body = "<body class=\"" + member.bcls + "\">" + inline(member.body) + tag(at(get(J + "sky.js"))) + tag(sheet);
    } else {
      body = "<body class=\"clean\">" + inline(files[PAGE].match(/<body[^>]*>([\s\S]*)<\/body>/)[1]).replace(/<script src="\/(assets\/js\/\w+\.js)"([^>]*)><\/script>/g, function (x, f, attr) { return tag(at(get(f)), attr); });
    }
    return "<!doctype html><html lang=\"en\" class=\"" + (m ? member.cls : "") + "\"" + (m && member.style ? " style=\"" + member.style + "\"" : "") + "><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><style>" + HARNESS_CSS + "</style>" + tag(head) + tag(frame) + css + "</head>" + body + "</body></html>";
  }

  // ---- the page
  var main = document.getElementById("items"), pairs = {}, picked = {}, el = function (t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) document.getElementById("calm").hidden = false;

  function press(group, on) { [].forEach.call(group.children, function (b) { b.setAttribute("aria-pressed", String(b === on)); }); }
  function tabs(cls, label, list, first, pick) {
    var g = el("div", "tabs " + cls); g.setAttribute("role", "group"); g.setAttribute("aria-label", label);
    list.forEach(function (o) { var b = el("button", "", o[1]); b.type = "button"; b.dataset.v = o[0]; b.setAttribute("aria-pressed", String(o[0] === first)); b.addEventListener("click", function () { press(g, b); pick(o[0]); }); g.appendChild(b); });
    return g;
  }

  items.forEach(function (it) {
    var all = it.id === "all", s = el("section", "item"), top = el("div", "name"), say = el("div", "say"), h = el("h2", "", it.title), dl = el("dl"); s.id = "item-" + it.id; h.id = "h-" + it.id; s.setAttribute("aria-labelledby", h.id);
    if (!all) top.appendChild(el("div", "num", it.id));
    top.appendChild(h);
    [["Now", it.now], ["With the change", it.new], ["Why", it.why]].forEach(function (r) { var d = el("div"); d.appendChild(el("dt", "", r[0])); d.appendChild(el("dd", "", r[1])); dl.appendChild(d); });
    say.appendChild(dl);
    if (it.where) { var w = el("p", "where"); w.appendChild(el("b", "", "Where: ")); w.appendChild(document.createTextNode(it.where)); say.appendChild(w); }
    var pick = el("button", "pickme", all ? "Pick all seven" : "Pick " + it.id); pick.type = "button"; pick.dataset.pick = it.id; pick.setAttribute("aria-pressed", "false"); say.appendChild(pick);

    var stage = el("div", "stage"), ctl = el("div", "ctl"), P = pairs[it.id] = { id: it.id, rate: 1, stage: stage, frames: {}, ready: {}, state: "off", played: false };
    stage.dataset.view = "after";
    var replay = el("button", "key", "Replay"); replay.type = "button"; replay.addEventListener("click", function () { play(P); }); ctl.appendChild(replay);
    ctl.appendChild(tabs("speed", "Speed", [["1", "1x"], ["0.5", "0.5x"]], "1", function (v) { P.rate = +v; play(P); }));
    ctl.appendChild(tabs("view", "Which one to show", [["before", "Before"], ["after", "After"], ["both", "Side by side"]], "after", function (v) { stage.dataset.view = v; fit(P); }));
    stage.appendChild(ctl);
    var pair = el("div", "pair");
    [["before", "Before"], ["after", "After"]].forEach(function (x) { var ph = el("div", "phone"), g = el("div", "glass"); ph.dataset.side = x[0]; ph.appendChild(el("h3", "", x[1])); ph.appendChild(g); pair.appendChild(ph); });
    stage.appendChild(pair);
    var t = el("p", "try"); t.appendChild(el("b", "", "Try it: ")); t.appendChild(document.createTextNode(it.try)); stage.appendChild(t);
    s.appendChild(top); s.appendChild(stage); s.appendChild(say); main.appendChild(s);
  });

  // ---- two phones, started on the same message
  function fit(P) { ["before", "after"].forEach(function (k) { var f = P.frames[k]; if (f) f.style.transform = "scale(" + f.parentNode.clientWidth / 390 + ")"; }); }
  function mount(P) {
    if (P.state !== "off") return; P.state = "loading"; P.ready = {};
    ["before", "after"].forEach(function (k) {
      var f = document.createElement("iframe"); f.title = "Item " + P.id + ", " + k; f.dataset.key = P.id + ":" + k; f.srcdoc = doc(P.id, k, P.id + ":" + k);
      P.stage.querySelector("[data-side=" + k + "] .glass").appendChild(f); P.frames[k] = f;
    }); fit(P);
  }
  function unmount(P) { if (P.state === "off") return; ["before", "after"].forEach(function (k) { P.frames[k].remove(); }); P.frames = {}; P.state = "off"; P.played = false; }
  function tell(P, m) { m.pv = 1; ["before", "after"].forEach(function (k) { P.frames[k].contentWindow.postMessage(m, "*"); }); }
  function play(P) { if (P.state === "off") { P.want = true; mount(P); return; } if (P.state === "loading") { P.want = true; return; } P.ready = {}; P.state = "resetting"; P.want = true; tell(P, { cmd: "reset", rate: P.rate }); }
  window.addEventListener("message", function (e) {
    var m = e.data; if (!m || !m.pv || !m.id) return; var id = m.id.split(":"), P = pairs[id[0]]; if (!P || !P.frames[id[1]] || e.source !== P.frames[id[1]].contentWindow) return;
    if (m.ev === "loaded" && P.state === "loading") { P.ready[id[1]] = 1; if (P.ready.before && P.ready.after) { P.state = "resetting"; P.ready = {}; tell(P, { cmd: "reset", rate: P.rate }); } }
    else if (m.ev === "ready" && P.state === "resetting") { P.ready[id[1]] = 1; if (P.ready.before && P.ready.after) { P.state = "on"; if (P.want || P.seen) start(P); } }
    else if (m.ev === "done") P.stage.dataset.playing = "";
  });
  function start(P) { P.want = false; P.played = true; P.stage.dataset.playing = "1"; tell(P, { cmd: "go" }); }

  var near = new IntersectionObserver(function (es) { es.forEach(function (e) { var P = pairs[e.target.closest(".item").id.slice(5)]; e.isIntersecting ? mount(P) : unmount(P); }); }, { rootMargin: "500px 0px" });
  var seen = new IntersectionObserver(function (es) { es.forEach(function (e) { var P = pairs[e.target.closest(".item").id.slice(5)]; P.seen = e.isIntersecting; if (P.seen && P.state === "on" && !P.played) start(P); }); }, { threshold: .6 });
  Object.keys(pairs).forEach(function (k) { var n = pairs[k].stage.querySelector(".pair"); near.observe(n); seen.observe(n); });
  window.addEventListener("resize", function () { Object.keys(pairs).forEach(function (k) { fit(pairs[k]); }); });

  // ---- the reply
  var ids = items.map(function (i) { return i.id; }).filter(function (i) { return i !== "all"; }), line = document.getElementById("pick"), copy = document.getElementById("copy"), back;
  function reply() { var l = ids.filter(function (i) { return picked[i]; }); return l.length ? "implement " + (l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : l[0]) : ""; }
  function draw() { var r = reply(); line.textContent = r || "Pick the ones you want"; copy.disabled = !r; copy.textContent = "Copy reply"; clearTimeout(back);
    [].forEach.call(document.querySelectorAll("[data-pick]"), function (b) { var i = b.dataset.pick, on = i === "all" ? ids.every(function (x) { return picked[x]; }) : !!picked[i]; b.setAttribute("aria-pressed", String(on)); b.textContent = i === "all" ? (on ? "All seven picked" : "Pick all seven") : (on ? i + " picked" : "Pick " + i); }); }
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-pick]"); if (!b) return; var i = b.dataset.pick, on = b.getAttribute("aria-pressed") !== "true"; (i === "all" ? ids : [i]).forEach(function (x) { picked[x] = on; }); draw(); });
  copy.addEventListener("click", function () {
    var done = function (t) { copy.textContent = t; clearTimeout(back); back = setTimeout(function () { copy.textContent = "Copy reply"; }, 1800); };
    var byHand = function () { var r = document.createRange(); r.selectNodeContents(line); var s = getSelection(); s.removeAllRanges(); s.addRange(r); var ok = false; try { ok = document.execCommand("copy"); } catch (e) {} done(ok ? "Copied" : "Select to copy"); };
    navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(reply()).then(function () { done("Copied"); }, byHand) : byHand();
  });
  window.__pairs = pairs;
})();
