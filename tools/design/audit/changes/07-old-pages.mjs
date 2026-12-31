// The 404 and the three legal pages still wear the site's old look: a black menu bar, a grey page and Poppins.
const head = (f) => [
  { file: f, find: `  <link rel="preload" href="/assets/fonts/poppins-400.woff2" as="font" type="font/woff2" crossorigin>\n`, put: f === "404.html" ? "" : `  <link rel="preload" href="/assets/fonts/vt323-bm-400.woff2" as="font" type="font/woff2" crossorigin>\n` },
  { file: f, find: `  <link rel="stylesheet" href="/assets/css/site.css">\n`, put: `  <link rel="stylesheet" href="/assets/css/site.css">\n  <link rel="stylesheet" href="/assets/css/day.css">\n  <meta name="theme-color" content="#e7ebf8">\n` },
  { file: f, find: `<script src="/assets/js/layout.js"></script>`, put: `<script src="/assets/js/layout.js"></script>\n  <script src="/assets/js/sky.js"></script>` },
];
const legal = (f) => [...head(f),
  { file: f, find: `    .privacy { max-width: 680px; margin: 40px auto 64px; font-size: 15px; line-height: 1.65; }
    .privacy h1 { font-size: 30px; font-weight: 600; margin: 0 0 4px; }
    .privacy h2 { font-size: 18px; font-weight: 600; margin: 28px 0 6px; }
    .privacy .updated { color: var(--ink-soft); margin: 0 0 20px; }
    .privacy ul { padding-left: 20px; }
    .privacy li { margin-bottom: 6px; }
    .privacy a { color: var(--lav-dark); }`, put: `    html body.clean main.wrap { padding-left: 16px; padding-right: 16px; }
    .privacy { max-width: 720px; margin: 24px auto 64px; padding: 26px 20px 28px; background: #fff; border: 1px solid var(--tile-edge); border-radius: 18px;
      font-family: var(--f-type); font-size: 22px; line-height: 1.3; letter-spacing: .01em; color: var(--text); overflow-wrap: anywhere; }
    html body main.wrap .privacy h1 { margin: 0 0 10px; line-height: 1.05; }
    html body main.wrap .privacy h2 { margin: 34px 0 10px; line-height: 1.15; letter-spacing: .03em; text-shadow: none; }
    .privacy p { margin: 0 0 14px; }
    .privacy .updated { color: var(--ink-soft); font-size: 20px; margin: 0 0 22px; }
    .privacy ul { padding-left: 22px; margin: 0 0 14px; }
    .privacy li { margin-bottom: 8px; }
    .privacy strong, .privacy code { font: inherit; }
    .privacy strong { color: #5a4aa8; }
    .privacy a { color: #5a4aa8; text-underline-offset: 3px; }
    @media (min-width: 700px) { .privacy { padding: 36px 44px 40px; } }` },
  { file: f, find: `<body>\n  <main class="wrap">`, put: `<body class="clean">\n  <canvas id="sky" aria-hidden="true"></canvas>\n  <main class="wrap">` },
];
export default {
  id: "07", title: "The 404 and legal pages join the site",
  variants: { only: [
    ...head("404.html"),
    { file: "404.html", find: `<body>
  <main class="wrap" style="text-align:center;padding-top:80px">
    <header class="hero sm"><h1>404</h1><p>This page skipped leg day and never showed up.</p></header>
    <p style="margin-top:32px"><a class="btn" href="/">See all calculators</a></p>
  </main>`, put: `<body class="clean">
  <canvas id="sky" aria-hidden="true"></canvas>
  <main class="wrap">
    <section class="lost">
      <h1>404</h1>
      <p>This page skipped leg day and never showed up.</p>
      <img src="/assets/img/tiny-build-4.png?v=4" alt="" width="100" height="104">
    </section>
    <p class="lost-go"><a class="btn" href="/">See all calculators</a></p>
  </main>` },
    { file: "assets/css/day.css", append: `/* the 404: one night panel, the joke, and the way back */
html body.clean .lost { position: relative; max-width: 440px; margin: 34px auto 0; padding: 30px 20px 0; border-radius: 18px; background: #1d1b2e; box-shadow: 0 6px 0 var(--accent-lip); text-align: center; color: #fff; overflow: hidden; }
html body.clean main .lost h1 { margin: 0; font-family: var(--f-type); font-weight: 400; font-size: 92px; line-height: .9; letter-spacing: .04em; color: #fff; text-shadow: .06em .05em 0 #655d9f; }
html body.clean .lost p { max-width: 22ch; margin: 14px auto 20px; font-family: var(--f-type); font-size: 23px; line-height: 1.2; color: #e3defa; text-wrap: balance; }
html body.clean .lost img { display: block; margin: 0 auto; width: 100px; height: 104px; image-rendering: pixelated; }
html body.clean .lost-go { margin: 28px 0 56px; text-align: center; }
html body.clean .lost-go .btn { font-size: 24px; min-height: 52px; padding: 13px 26px 12px; }` },
    ...["privacy/index.html", "terms/index.html", "consumer-health-data/index.html"].flatMap(legal),
  ] },
};
