// FAQ questions are set in capitals; two and three line questions become a grey wall.
export default {
  id: "X1", title: "FAQ questions you can read at a glance",
  variants: { only: [{ file: "assets/css/day.css", append: `/* FAQ questions, and "How this is calculated": sentence case, set like the sentences they are */
html body.clean .faq summary, html body.clean .method summary { text-transform: none; font-size: 23px; line-height: 1.15; letter-spacing: .01em; padding-top: 14px; padding-bottom: 14px; min-height: 52px; }
html body.clean .faq details, html body.clean details.method { border-bottom: 1px solid #b9b6cc; }
html body.clean .faq details:first-of-type, html body.clean details.method { border-top: 1px solid #b9b6cc; }
html body.clean main .lvl details.method + details.method { border-top: 0; }
html body.clean .faq details[open] > summary { color: #5a4aa8; }` }] },
};
