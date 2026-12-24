// The camera's "previous photo" silhouette: the person's outline from a saved photo, made ON THE DEVICE with MediaPipe's
// Image Segmenter (DeepLab v3; class 15 = person). The library, its WebAssembly and the model are served from
// bodymath.io (assets/vendor/mediapipe, see its README) and loaded the first time the silhouette is switched on; the
// photo itself is processed on the device, once. The result is a transparent mask (white where the person is) that
// the camera shows at low opacity.
// If no person is found, or the library can't load, it says so: it never falls back to a faded photo.
(function () {
  var VER = "0.10.21";
  var DIR = "/assets/vendor/mediapipe/" + VER;
  var LIB = DIR + "/vision_bundle.mjs";
  var WASM = DIR + "/wasm";
  var MODEL = DIR + "/deeplab_v3.tflite";
  var PERSON = 15, H = 512;
  var seg = null, reported = false;

  function segmenter() {
    seg = seg || import(LIB).then(function (mp) {
      return mp.FilesetResolver.forVisionTasks(WASM).then(function (files) {
        return mp.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: "CPU" }, runningMode: "IMAGE", outputCategoryMask: false, outputConfidenceMasks: true });
      });
    });
    seg.catch(function () {
      seg = null;
      // a library or model that won't load is reported once per page (monitor.js), however often it's retried
      if (!reported) { reported = true; if (window.BMReport) { try { window.BMReport("photos_library", { stage: "load", code: "segmenter" }); } catch (e) {} } }
    });
    return seg;
  }
  function loadImage(url) {
    return new Promise(function (res, rej) { var im = new Image(); im.crossOrigin = "anonymous"; im.onload = function () { res(im); }; im.onerror = function () { rej(new Error("image")); }; im.src = url; });
  }
  // a saved mask (PNG) back into a canvas
  function fromMaskUrl(url) {
    return loadImage(url).then(function (im) { var c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext("2d").drawImage(im, 0, 0); return c; });
  }
  // the outline of the person in a photo: a canvas (photo's aspect, 512 px tall), white with alpha = person
  function fromPhoto(url) {
    return Promise.all([segmenter(), loadImage(url)]).then(function (r) {
      var s = r[0], im = r[1], k = H / im.naturalHeight, w = Math.max(1, Math.round(im.naturalWidth * k));
      var src = document.createElement("canvas"); src.width = w; src.height = H; src.getContext("2d").drawImage(im, 0, 0, w, H);
      var res = s.segment(src), masks = res.confidenceMasks, m = masks && masks[PERSON];
      if (!m) throw new Error("no mask");
      var f = m.getAsFloat32Array(), mw = m.width, mh = m.height;
      var out = document.createElement("canvas"); out.width = mw; out.height = mh;
      var ctx = out.getContext("2d"), data = ctx.createImageData(mw, mh), on = 0;
      for (var i = 0; i < f.length; i++) {
        var a = Math.max(0, Math.min(1, (f[i] - 0.35) / 0.3));          // soft edge
        if (a > 0.5) on++;
        data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = 255; data.data[i * 4 + 3] = Math.round(a * 255);
      }
      if (res.close) res.close();
      if (on / f.length < 0.02) { var e = new Error("no person"); e.noPerson = true; throw e; }
      ctx.putImageData(data, 0, 0);
      return out;
    });
  }
  function toBlob(canvas) { return new Promise(function (res, rej) { canvas.toBlob(function (b) { b ? res(b) : rej(new Error("png")); }, "image/png"); }); }
  window.BMSilhouette = { fromPhoto: fromPhoto, fromMaskUrl: fromMaskUrl, toBlob: toBlob, MODEL: MODEL, LIB: LIB };
})();
