// Bodymath Habits: service worker, scope /habits/ only.
//
// Offline shell (H8): a fixed list of static files (the offline page, the error monitor it loads first, its stylesheets
// and every font file fonts.css names) is cached so the installed app opens to a branded "You're offline" page instead of the browser's error.
// One fetch handler, GET and same-origin only:
//   (a) a navigation under /habits/: network first; when the network fails, the cached offline page;
//   (b) a request whose path is exactly one in SHELL, with no query string: network first, refreshing the cached
//       copy on a 200, so online pages never get stale CSS; the cached copy only when the network fails;
//   (c) everything else (the API, Supabase, any other path or query): not handled and never cached.
// Bump SHELL_CACHE whenever SHELL or habits/offline.html changes (tests/habits/branding.test.js pins both to its
// version); activate deletes the older bm-habits-shell-* caches.
//
// Every push that arrives is shown (Safari requires it, and the server already decided it was needed).
// Tapping a notification only opens the habit and date; it never marks anything done.
"use strict";

var SHELL_CACHE = "bm-habits-shell-v1";
var SHELL = [
  "/habits/offline.html",
  "/assets/js/monitor.js",
  "/assets/css/fonts.css",
  "/assets/css/site.css",
  "/assets/css/habits.css",
  "/assets/css/members.css",
  "/assets/fonts/poppins-300i.woff2",
  "/assets/fonts/poppins-300.woff2",
  "/assets/fonts/poppins-400.woff2",
  "/assets/fonts/poppins-500.woff2",
  "/assets/fonts/poppins-600.woff2",
  "/assets/fonts/poppins-700.woff2",
  "/assets/fonts/vt323-bm-400.woff2",
  "/assets/fonts/vt323-400.woff2"
];
var OFFLINE = "/habits/offline.html";

// Caching the shell is best effort: each file on its own, a failure skipped, so one missing file can never stop the
// worker from installing (it also carries push); the next successful fetch of that file caches it (b).
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL_CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
  }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("bm-habits-shell-") === 0 && k !== SHELL_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var u;
  try { u = new URL(req.url); } catch (err) { return; }
  if (u.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    if (u.pathname.indexOf("/habits/") !== 0) return;
    e.respondWith(fetch(req).catch(function () {
      return caches.open(SHELL_CACHE).then(function (c) { return c.match(OFFLINE); }).then(function (r) { return r || Response.error(); });
    }));
    return;
  }
  if (u.search || SHELL.indexOf(u.pathname) < 0) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.status === 200) {
      var copy = res.clone();
      e.waitUntil(caches.open(SHELL_CACHE).then(function (c) { return c.put(u.pathname, copy); }).catch(function () {}));
    }
    return res;
  }, function () {
    return caches.open(SHELL_CACHE).then(function (c) { return c.match(u.pathname); }).then(function (r) { return r || Response.error(); });
  }));
});

var FALLBACK = { title: "Bodymath", body: "Your habit reminder is ready.", url: "/habits/", tag: "bm-reminder" };

self.addEventListener("push", function (e) {
  var d = FALLBACK;
  try { if (e.data) d = Object.assign({}, FALLBACK, e.data.json()); } catch (err) { d = FALLBACK; }
  e.waitUntil(self.registration.showNotification(String(d.title).slice(0, 60), {
    body: String(d.body).slice(0, 160),
    tag: String(d.tag).slice(0, 64),
    icon: "/habits/icon-192.png",
    badge: "/habits/icon-192.png",
    data: { url: d.url }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = "/habits/";
  try {
    var u = new URL((e.notification.data && e.notification.data.url) || "/habits/", self.location.origin);
    if (u.origin === self.location.origin && u.pathname.indexOf("/habits/") === 0) url = u.pathname + u.search;
  } catch (err) {}
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (new URL(c.url).pathname.indexOf("/habits/") === 0 && "focus" in c) {
        return c.focus().then(function (fc) { return fc && fc.navigate ? fc.navigate(url) : fc; }).catch(function () { return self.clients.openWindow(url); });
      }
    }
    return self.clients.openWindow(url);
  }));
});

// A subscription the browser rotates is picked up the next time the app opens (it compares the live
// subscription with the server's and reconnects), because only the signed-in page can prove who it is.
