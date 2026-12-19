// Bodymath Habits: this device's reminder connection.
//
// States (state()):
//   unconfigured   the test site has no push keys yet
//   offline        no connection
//   unsupported    this browser can't receive web push (e.g. iPhone before iOS 16.4)
//   install        iPhone/iPad in Safari: add to Home Screen first, then open the new icon
//   not_requested  permission not asked yet                      -> Enable reminders (one tap)
//   denied         permission was declined                        -> how to turn it on in Settings
//   no_subscription permission granted but no subscription         -> Reconnect
//   save_failed    subscribed here, but the server didn't save it -> Retry
//   off_here       turned off on this device                      -> Turn on again
//   connected      the live subscription is saved for this account (the only state called "Connected")
// plus elsewhere (number of other connected devices) and paused (all reminders paused) as extra facts.
//
// The service worker is registered (and the public key ready) when the page loads, so the permission prompt
// can be requested directly from the tap on "Enable reminders".
(function (root) {
  "use strict";
  if (root.__HABITS_PUSH__) { root.HabitPush = root.__HABITS_PUSH__; return; }   // automated tests only
  var D = function () { return root.HabitData; };
  var KEY = "bm.habits.installation", OWNER = "bm.habits.owner";
  var swReg = null, swP = null;

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function uuid() {
    if (root.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  // one id per installation (the Home Screen app keeps its own storage, so it gets its own id)
  function installation() { var id = get(KEY); if (!/^[0-9a-f-]{36}$/.test(id || "")) { id = uuid(); set(KEY, id); } return id; }

  var ua = navigator.userAgent || "";
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var standalone = navigator.standalone === true || (root.matchMedia && matchMedia("(display-mode: standalone)").matches);
  // iOS 16.4+ delivers web push only to Home Screen web apps (iPadOS can report a desktop UA: assume current)
  function iosVersion() { var m = /OS (\d+)_(\d+)/.exec(ua); return m ? +m[1] * 100 + +m[2] : 9999; }   // 16.4 -> 1604
  function supported() { return "serviceWorker" in navigator && "PushManager" in root && "Notification" in root; }
  function deviceLabel() {
    if (/iPhone/.test(ua)) return "iPhone"; if (/iPad/.test(ua) || (isIOS && !/iPhone/.test(ua))) return "iPad";
    if (/Android/.test(ua)) return "Android"; if (/Mac/.test(ua)) return "Mac"; if (/Windows/.test(ua)) return "Windows"; return "This device";
  }

  function registerWorker() {
    if (swP) return swP;
    if (!("serviceWorker" in navigator)) return (swP = Promise.resolve(null));
    swP = navigator.serviceWorker.register("/habits/sw.js", { scope: "/habits/" })
      .then(function () { return navigator.serviceWorker.ready; })
      .then(function (r) { swReg = r; return r; })
      .catch(function () { return null; });
    return swP;
  }
  function b64urlToBytes(s) {
    var pad = "=".repeat((4 - (s.length % 4)) % 4), b = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out;
  }
  function sha256hex(s) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (x) { return (x + 256).toString(16).slice(1); }).join("");
    });
  }
  function existingSub() {
    if (swReg) return currentSub();
    if (!("serviceWorker" in navigator) || !navigator.serviceWorker.getRegistration) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration("/habits/").then(function (r) { return r && r.pushManager ? r.pushManager.getSubscription() : null; }).catch(function () { return null; });
  }
  function currentSub() { return swReg && swReg.pushManager ? swReg.pushManager.getSubscription().catch(function () { return null; }) : Promise.resolve(null); }

  var last = { state: "unknown", elsewhere: 0 };
  // Work out where this device stands. Re-saves a live subscription the server lost or doesn't match yet
  // (no prompt needed for that), unless the person turned reminders off here.
  function check(env, paused) {
    var base = { elsewhere: 0, paused: !!paused, label: deviceLabel(), ios: isIOS, standalone: standalone };
    function done(s, extra) { last = Object.assign({}, base, extra || {}, { state: s }); return last; }
    if (!env || !env.pushReady || !env.vapidPublicKey) return Promise.resolve(done("unconfigured"));
    if (!navigator.onLine) return Promise.resolve(done("offline"));
    if (isIOS && !standalone) return Promise.resolve(done(iosVersion() >= 1604 ? "install" : "unsupported"));
    if (!supported()) return Promise.resolve(done("unsupported"));
    return registerWorker().then(function (reg) {
      if (!reg) return done("unsupported");
      return currentSub().then(function (sub) {
        var hashP = sub ? sha256hex(sub.endpoint) : Promise.resolve(null);
        return hashP.then(function (hash) { return D().deviceStatus(installation(), hash).then(function (st) { return { sub: sub, st: st }; }); });
      }).then(function (x) {
        base.elsewhere = x.st.elsewhere || 0;
        var perm = Notification.permission;
        if (perm === "denied") return done("denied");
        if (x.st.here === "disabled" && x.st.disabled_reason === "turned_off") return done("off_here");
        if (perm === "default") return done("not_requested");
        if (!x.sub) return done("no_subscription");
        if (x.st.here === "connected") return done("connected");
        // granted + live subscription, but the server has none, an old one, or an expired one: save it again
        return save(x.sub).then(function () { return done("connected"); }, function (e) { window.BMReport && window.BMReport("push_device", { stage: "resave", status: e && e.status }); return done("save_failed", { error: e }); });
      });
    }).catch(function (e) { return done(e && e.offline ? "offline" : "save_failed", { error: e }); });
  }

  function save(sub) {
    var json = sub.toJSON ? sub.toJSON() : sub;
    return D().deviceRegister(installation(), { endpoint: json.endpoint, keys: json.keys }, deviceLabel());
  }

  // From the person's tap. Permission is requested first, synchronously from the gesture.
  function enable(env) {
    if (!supported()) return Promise.reject(Object.assign(new Error("unsupported"), { code: "unsupported" }));
    var permP = Notification.requestPermission();
    return Promise.resolve(permP).then(function (perm) {
      if (perm !== "granted") { last = Object.assign({}, last, { state: perm === "denied" ? "denied" : "not_requested" }); return last; }
      return registerWorker().then(function (reg) {
        if (!reg) throw Object.assign(new Error("Service worker unavailable"), { code: "unsupported" });
        return reg.pushManager.getSubscription().then(function (old) {
          return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(env.vapidPublicKey) });
        });
      }).then(function (sub) {
        return save(sub).then(function () { last = Object.assign({}, last, { state: "connected" }); return last; },
          function (e) { window.BMReport && window.BMReport("push_device", { stage: "register", status: e && e.status }); last = Object.assign({}, last, { state: "save_failed", error: e }); return last; });
      });
    });
  }

  function turnOff() { return D().deviceOff(installation()).then(function () { last = Object.assign({}, last, { state: "off_here" }); return last; }); }
  function sendTest() { return D().sendTest(installation()); }

  // Sign-out or a different account on this browser: detach this installation from the previous account.
  // With a session: tell the server. Then the browser's subscription is dropped, so the old endpoint stops working,
  // whenever push is on now (push true) or this browser has used push before (its installation id is kept), even
  // if push has been switched off since. A browser that never used push, with push off, never reads pushManager.
  function detach(withServer, push) {
    var used = !!(push || get(KEY));
    var p = withServer ? D().deviceForget(installation()).catch(function () {}) : Promise.resolve();
    // only a service worker that is already there: detaching never installs one
    return p.then(function () { return used ? existingSub() : null; }).then(function (sub) { return sub ? sub.unsubscribe() : null; }).catch(function () {})
      .then(function () { try { localStorage.removeItem(OWNER); } catch (e) {} });
  }
  // Called once the signed-in user is known (push: whether push is on). Returns true if a previous account's
  // connection was removed.
  function claimOwner(userId, push) {
    var prev = get(OWNER);
    if (prev && prev !== userId) return detach(false, push).then(function () { set(OWNER, userId); return true; });
    set(OWNER, userId); return Promise.resolve(false);
  }

  root.HabitPush = { iosVersion: iosVersion, installation: installation, registerWorker: registerWorker, check: check, enable: enable, turnOff: turnOff,
    sendTest: sendTest, detach: detach, claimOwner: claimOwner, last: function () { return last; }, isIOS: isIOS, standalone: standalone, supported: supported };
})(typeof globalThis !== "undefined" ? globalThis : this);
