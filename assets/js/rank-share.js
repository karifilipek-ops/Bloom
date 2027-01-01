// "Where Do You Rank?": the two pictures behind "Share result", drawn from the live result on a canvas.
//   story    1080 x 1920, edge to edge
//   sticker  1080 x 1080, with see-through rounded corners
// Every position and size is measured from Tony's approved cards (Dec 2026). The curve is rank-chart.js's own plan, so a
// card can't disagree with the page. rank.js runs the sheet that shows, saves and shares them.
(function (root) {
  "use strict";
  // The sky on each card: [x, y, size, 1 for a sparkle, how bright]
  var STARS = {
    sticker: [[144,9,5,0,0.1],[384,13,3,0,0.74],[345,36,6,0,0.42],[572,59,3,0,0.53],[217,63,3,0,0.32],[890,66,4,0,0.57],[941,68,3,0,0.37],[893,74,22,1,0.65],[260,104,5,0,0.26],[132,109,14,1,0.81],[1002,115,3,0,0.22],[898,132,5,0,0.33],[32,143,3,0,0.49],[980,164,3,0,0.77],[534,165,2,0,0.29],[49,172,3,0,0.34],[782,175,3,0,0.63],[991,196,3,0,0.34],[186,198,2,0,0.1],[119,205,2,0,0.32],[844,243,2,0,0.29],[22,292,3,0,0.18],[173,295,3,0,0.23],[160,296,2,0,0.49],[1029,299,5,0,0.29],[729,317,5,0,0.13],[594,319,3,0,0.3],[120,331,2,0,0.69],[399,334,3,0,0.21],[341,335,3,0,0.29],[648,344,3,0,0.11],[1017,370,3,0,0.29],[876,379,3,0,0.2],[37,382,18,1,0.69],[849,438,3,0,0.14],[1067,508,3,0,0.52],[1069,540,3,0,0.21],[1070,548,3,0,0.41],[52,583,3,0,0.55],[1025,693,5,0,0.18],[1077,835,2,0,0.22],[905,916,2,0,0.1],[986,922,12,1,0.65],[765,925,3,0,0.32],[46,926,3,0,0.68],[715,929,3,0,0.15],[164,952,2,0,0.38],[260,955,2,0,0.1],[138,958,2,0,0.66],[305,964,2,0,0.43],[140,983,21,1,0.65],[878,986,5,0,0.29],[952,986,3,0,0.3],[210,1038,5,0,0.16],[926,1051,2,0,0.42],[725,1059,5,0,0.16],[967,1067,5,0,0.09]],
    story: [[175,6,5,0,0.28],[144,17,5,0,0.09],[384,23,3,0,0.73],[766,39,2,0,0.55],[1039,48,2,0,0.26],[345,64,7,1,0.41],[169,72,7,1,0.41],[1055,78,5,0,0.34],[1,85,3,0,0.3],[697,101,3,0,0.35],[572,104,4,0,0.5],[217,113,3,0,0.33],[27,115,5,0,0.21],[890,120,4,1,0.57],[941,121,3,0,0.35],[288,127,10,1,0.81],[531,139,2,0,0.5],[494,144,3,0,0.33],[832,154,2,0,0.46],[260,185,6,0,0.26],[628,201,3,0,0.45],[1002,205,3,0,0.2],[318,233,3,0,0.76],[897,233,6,1,0.33],[490,248,3,0,0.35],[773,254,26,1,0.62],[32,255,3,0,0.49],[358,265,3,0,0.49],[534,293,2,0,0.27],[980,293,3,0,0.77],[49,306,3,0,0.33],[782,312,3,0,0.61],[157,345,19,1,0.78],[991,348,3,0,0.34],[985,350,2,0,0.62],[186,352,2,0,0.1],[119,364,2,0,0.34],[1022,372,2,0,0.41],[207,422,3,0,0.21],[844,432,2,0,0.29],[1035,439,3,0,0.61],[576,445,5,0,0.15],[951,507,16,1,0.7],[22,520,3,0,0.2],[173,525,3,0,0.23],[160,527,2,0,0.46],[1029,533,5,0,0.29],[16,559,2,0,0.34],[120,589,2,0,0.68],[85,610,5,0,0.37],[58,611,12,1,0.78],[1016,658,4,0,0.3],[876,675,3,0,0.21],[141,739,3,0,0.46],[5,740,5,0,0.19],[111,745,21,1,0.65],[364,760,3,1,0.09],[849,779,3,0,0.17],[946,781,14,1,0.72],[1,785,2,0,0.47],[282,813,5,0,0.13],[1079,857,5,0,0.14],[1067,903,3,0,0.5],[34,930,5,0,0.37],[16,951,3,0,0.27],[1069,960,3,0,0.22],[1070,974,3,0,0.4],[52,1037,3,0,0.57],[17,1175,3,0,0.31],[802,1266,5,0,0.16],[616,1267,2,0,0.08],[484,1278,3,0,0.24],[135,1287,3,0,0.42],[476,1288,3,0,0.1],[991,1294,3,0,0.45],[353,1298,5,0,0.1],[759,1461,2,0,0.2],[417,1465,3,0,0.09],[308,1479,2,0,0.1],[656,1481,2,0,0.25],[1077,1485,2,0,0.23],[161,1495,3,0,0.37],[195,1511,5,0,0.18],[114,1527,18,1,0.78],[947,1534,2,0,0.15],[98,1535,3,0,0.65],[180,1570,4,0,0.41],[134,1574,3,0,0.58],[935,1602,4,0,0.37],[11,1611,3,0,0.16],[985,1614,3,0,0.57],[657,1621,3,0,0.21],[905,1629,2,0,0.1],[887,1631,23,1,0.55],[765,1645,3,0,0.32],[46,1647,3,0,0.66],[715,1652,3,0,0.16],[394,1660,2,0,0.3],[823,1675,3,0,0.09],[164,1693,2,0,0.38],[260,1698,2,0,0.1],[138,1703,2,0,0.66],[735,1704,3,0,0.06],[305,1714,2,0,0.44],[268,1733,5,0,0.21],[529,1739,2,0,0.29],[878,1753,5,0,0.32],[952,1753,3,0,0.31],[686,1770,3,0,0.5],[708,1778,12,1,0.66],[685,1787,3,0,0.46],[210,1846,5,0,0.15],[926,1869,2,0,0.42],[725,1882,5,0,0.17],[27,1886,6,0,0.43],[967,1897,5,0,0.09],[862,1916,3,0,0.34]]
  };
  // y: where each line of words stands (its baseline). turn: the angle of the card's shading. chart: top and foot of the curve.
  var LOOK = {
    sticker: { w: 1080, h: 1080, corner: 48, turn: 154, mid: 0.32, end: 0.8, chart: [480, 714], title: [126, 71, 1], head: [283, 144], value: [419, 85, 62], stem: 448, dot: 9, ticks: [779, 55], line: [869, 65], logo: [1001, 66] },
    story: { w: 1080, h: 1920, corner: 0, turn: 164, mid: 0.36, end: 0.9, chart: [876, 1176], title: [405, 77, 3], head: [592, 169], value: [817, 92, 66], stem: 844, dot: 9, ticks: [1241, 55], line: [1397, 65], logo: [1592, 73] }
  };
  var ZOOM = 2.8, WHITE = "#ffffff", PALE = "#d9d5ee", CYAN = root.RankChart.COLORS.you, SCALE = root.RankChart.COLORS.scale, LAV = "#bcb2f6", SHADOW = "#51497f", LILAC = "#8077c4";
  function font(px) { return px + 'px "VT323 Native", "VT323", monospace'; }

  // d: { title, word, share, number, unit, line: [before, share, after], model } -> a canvas
  function draw(kind, d) {
    var k = LOOK[kind], c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = k.w; c.height = k.h;
    if (k.corner) { g.beginPath(); if (g.roundRect) g.roundRect(0, 0, k.w, k.h, k.corner); else g.rect(0, 0, k.w, k.h); g.clip(); }
    // The sky goes in last, underneath, once it is known where the words are: a star beside a number reads as "+10 lb".
    var words = [];
    function under() {
      g.globalCompositeOperation = "destination-over";
      STARS[kind].forEach(function (s) {
        var x = s[0], y = s[1], n = s[2], u = Math.max(1, Math.round(n / 5.5));
        if (words.some(function (w) { return x + n > w[0] - 26 && x < w[1] + 26 && y + n > w[2] - 8 && y < w[3] + 8; })) return;
        g.fillStyle = "#b9b0ee"; g.globalAlpha = 0.85 * s[4];
        if (!s[3]) { g.fillRect(x, y, n, n); return; }
        g.fillRect(x + (n - u) / 2, y, u, n); g.fillRect(x, y + (n - u) / 2, n, u);
        if (n >= 21) g.fillRect(x + (n - 3 * u) / 2, y + (n - 3 * u) / 2, 3 * u, 3 * u);
      });
      g.globalAlpha = 1;
      // the card's shading, at the design's angle
      var a = k.turn * Math.PI / 180, sin = Math.sin(a), cos = Math.cos(a), len = (Math.abs(k.w * sin) + Math.abs(k.h * cos)) / 2;
      var f = g.createLinearGradient(k.w / 2 - sin * len, k.h / 2 + cos * len, k.w / 2 + sin * len, k.h / 2 - cos * len);
      f.addColorStop(0, "#1a1a2c"); f.addColorStop(k.mid, "#24213d"); f.addColorStop(k.end, "#1a1a2c"); f.addColorStop(1, "#1a1a2c");
      g.fillStyle = f; g.fillRect(0, 0, k.w, k.h);
    }
    // `gap`: letter spacing. `under`: the hard pixel shadow. Text is measured without the gap after its last letter.
    function set(px, gap) { g.font = font(px); if ("letterSpacing" in g) g.letterSpacing = (gap || 0) + "px"; }
    function wide(t, px, gap) { set(px, gap); return g.measureText(t).width - (gap || 0); }
    function text(t, x, y, px, color, gap, under, by) {      // x: its left edge
      set(px, gap); g.textAlign = "left";
      words.push([x, x + g.measureText(t).width, y - px * 0.72, y + px * 0.16]);
      if (under) { g.fillStyle = under; g.fillText(t, x + by, y + by); }
      g.fillStyle = color; g.fillText(t, x, y);
    }
    function fits(t, px, gap, room) { while (wide(t, px, gap) > room && px > 24) px -= 1; return px; }
    var W = k.w, room = W - 144;

    var title = d.title.toUpperCase(), px = fits(title, k.title[1], k.title[2], room);
    text(title, (W - wide(title, px, k.title[2])) / 2, k.title[0], px, CYAN, k.title[2]);
    // "TOP 22%": the space between is a little tighter than the font's own
    var word = d.word.toUpperCase() + " "; px = fits(word + d.share, k.head[1], 0, room);
    var tight = px / 6, first = wide(word, px) - tight, drop = Math.round(px * 0.045), left = (W - first - wide(d.share, px)) / 2;
    text(word, left, k.head[0], px, WHITE, 0, LILAC, drop); text(d.share, left + first, k.head[0], px, WHITE, 0, LILAC, drop);

    // the curve, split at YOU
    var plan = root.RankChart.plan(d.model, W / ZOOM, { base: 37.7 + (k.chart[1] - k.chart[0]) / ZOOM, inset: 72 / ZOOM });
    var down = k.chart[0] - 37.7 * ZOOM;
    g.save(); g.translate(0, down); g.scale(ZOOM, ZOOM); root.RankChart.paint(g, plan, (k.stem - down) / ZOOM, k.dot / ZOOM); g.restore();
    // the scale under it: the numbers at either end stay inside the curve's own width
    plan.ticks.forEach(function (t) { var w = wide(t.label, k.ticks[1]); text(t.label, Math.max(72, Math.min(W - 72 - w, t.x * ZOOM - w / 2)), k.ticks[0], k.ticks[1], SCALE); });
    // their result, over its own line
    var n = wide(d.number, k.value[1]), u = d.unit ? wide(d.unit, k.value[2]) + 17 : 0, x = Math.max(56, Math.min(W - 56 - n - u, plan.you.x * ZOOM - (n + u) / 2));
    text(d.number, x, k.value[0], k.value[1], WHITE); if (d.unit) text(d.unit, x + n + 17, k.value[0], k.value[2], WHITE);

    // the page's own line, always on one row, with the share in cyan
    var whole = d.line.join("").toUpperCase(), gap = 0; px = fits(whole, k.line[1], gap, W - 200);
    x = (W - wide(whole, px, gap)) / 2;
    d.line.forEach(function (bit, i) { bit = bit.toUpperCase(); text(bit, x, k.line[0], px, i === 1 ? CYAN : "#f1eeff", gap); x += g.measureText(bit).width; });

    // the site's mark
    px = k.logo[1]; var one = Math.round(px * 0.085), w1 = wide("bodymath", px), w2 = wide(".io", px), gapX = Math.round(px * 0.2), size = 7 * one;
    x = (W - size - gapX - w1 - w2) / 2; var top = k.logo[0] - Math.round(px * 0.25) - Math.round(size / 2);
    var spark = ["...c...", "...a...", "..aaa..", "caa.aac", "..aaa..", "...a...", "...c..."];
    spark.forEach(function (row, j) { row.split("").forEach(function (ch, i) { if (ch !== ".") { g.fillStyle = ch === "a" ? LAV : LILAC; g.fillRect(x + i * one, top + j * one, one, one); } }); });
    g.fillStyle = WHITE; g.fillRect(x + 3 * one, top + 3 * one, one, one);
    var by = Math.round(px * 0.06);
    text("bodymath", x + size + gapX, k.logo[0], px, "#f1eeff", 0, SHADOW, by); text(".io", x + size + gapX + w1, k.logo[0], px, LAV, 0, SHADOW, by);
    under();
    return c;
  }
  root.RankShare = { draw: draw, SIZE: { sticker: [1080, 1080], story: [1080, 1920] } };
})(window);
