// Bodymath Test (private Habits test): service worker, scope /habits/ only. It never touches the rest of the
// site and has no fetch handler, so nothing private is cached.
//
// Every push that arrives is shown (Safari requires it, and the server already decided it was needed).
// Tapping a notification only opens the habit and date; it never marks anything done.
"use strict";

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

var FALLBACK = { title: "Bodymath Test", body: "Your habit reminder is ready.", url: "/habits/", tag: "bm-reminder" };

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
