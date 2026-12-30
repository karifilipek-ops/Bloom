// Accounts off: what assets/js/auth.js does when the accounts switch is off, without the rest of auth.js.
// layout.js loads this file in place of auth.js where BM_ACCOUNTS_ON is false (the public hosts while ACCOUNTS_LIVE is
// false), so the public site never downloads the sign-in code. It sets the same BMAuth as auth.js's stub() and fires
// bm:auth-ready, as auth.js does on that path. It has no host rule of its own: layout.js decided (BM_PUBLIC_HOST).
// The in-app browser lines below are a byte-for-byte copy of auth.js's (tests/profile-static.test.js checks it).
(function () {
  var UA = navigator.userAgent || "";
  var IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|TikTok|musical_ly|Bytedance|trill_|Snapchat|LinkedInApp|Pinterest|Barcelona|; wv\)/i.test(UA) ||
    /\bLine\//.test(UA) || (/iPhone|iPad|iPod/.test(UA) && /AppleWebKit/.test(UA) && !/Safari\//.test(UA));
  var APP_NAME = !IN_APP ? "" : /Instagram/i.test(UA) ? "Instagram" : /TikTok|musical_ly|Bytedance|trill_/i.test(UA) ? "TikTok"
    : /FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(UA) ? "Facebook" : /Snapchat/i.test(UA) ? "Snapchat" : /LinkedInApp/i.test(UA) ? "LinkedIn"
    : /Pinterest/i.test(UA) ? "Pinterest" : /Barcelona/i.test(UA) ? "Threads" : /\bLine\//.test(UA) ? "LINE" : "this app";
  function stub() { return { enabled: false, user: function () { return null; }, inApp: IN_APP, appName: APP_NAME }; }
  // A Google return that layout.js moved into sessionStorage is never used here: drop it (as every early return in auth.js).
  try { sessionStorage.removeItem("bm.oauth"); } catch (e) {}
  if (/^\/(lab|tools)(\/|$)/.test(location.pathname)) return;   // as auth.js: nothing else on these pages
  window.BMAuth = stub();
  document.dispatchEvent(new CustomEvent("bm:auth-ready"));
})();
