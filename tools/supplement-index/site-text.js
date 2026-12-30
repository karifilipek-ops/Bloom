// The research files hold notes the researchers left for each other: what they searched for, what they couldn't open, where a
// fact was looked up. build-site.js passes every text through here, so that visitors get what was found and not how it was looked
// up. The research itself is never changed. site-text.json holds the lines that needed rewording by hand, each with the research
// line it stands for, so that the build stops if that line changes later.
const fs = require("fs"), path = require("path");
const HAND = path.join(__dirname, "site-text.json"), hand = fs.existsSync(HAND) ? JSON.parse(fs.readFileSync(HAND, "utf8")) : {};
const tidy = (t) => t.replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
const sentences = (t) => t.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?](?=\S)|$)/g) ? t.split(/(?<=[.!?])\s+(?=[A-Z"“'(0-9])/) : [t];
const end = (t) => (t && !/[.!?)”"]$/.test(t) ? t + "." : t), cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// What could speak against a grade. A search that turned up nothing is said in words; the search terms stay in the research.
function caveat(t, studies) {
  if (!t) return t;
  t = t.replace(/\s*\bSearch(?:ed|es)?: [\s\S]*$/, "").replace(/No trial showing a clear benefit found after searching: [^.]*\./, "We found no trial showing a clear benefit.");
  const m = /^none found after searching\b/i.exec(t);
  if (m) { const rest = sentences(t).slice(1).join(" "); t = (studies ? "We looked for studies that disagree and found none." : "We found no trials either way.") + (rest ? " " + rest : ""); }
  return tidy(t);
}
// How the studies were counted, in words that need no explaining.
const basis = (t) => t && t.replace(/\b(a|A) floor\b/g, "$1 minimum").replace(/ \(list in counted_trials\)/g, "").replace(/\bIt's a minimum\.(?=\s|$)/g, "There are probably more.");
// The numbers as the studies give them. The usual score for comparing effects is explained at the end.
const measured = (t) => t && (/\bSMD\b/.test(t) ? end(t) + " SMD is a score for the size of an effect: about 0.2 is small, 0.5 medium and 0.8 large." : t);
// Who paid, and who works for whom. f: that; k: a published correction, which is worth knowing but isn't funding.
const LOOKED_UP = /\bScite\b|before publishing|No DOI|Record taken from PubMed|title and index record|^Not checked|funding not checked|we have not (?:read|opened) it/i;
const WHERE = [/\s*\((?:Scite )?methods (?:section|excerpt)\)/gi, /\s*\((?:author )?affiliations? (?:from|in) (?:OpenAlex|the PubMed record)\)/gi, /\s*\((?:PubMed publication type|per abstract|per OpenAlex|stated in (?:the )?(?:abstract|full text))\)/gi, /,? (?:per|according to) (?:OpenAlex(?: affiliations)?|PubMed|the author affiliations)(?=[.;,]|$)/gi, / in OpenAlex\b/gi, /, PMID \d+(?=\))/g, /; contents not opened/gi, /; we have not (?:read|opened) it/gi];
function funding(t) {
  const f = [], k = []; t = (t || "").replace(/OpenAlex lists (.+?) as (?:a )?funder/, "$1 is listed as funder");
  for (let s of sentences(WHERE.reduce((x, re) => x.replace(re, ""), t || ""))) {
    if (/\bcorrections?\b/i.test(s) && !/fund|patent|advisory|disclos/i.test(s)) { if (!/author(?:'s name|.? affiliations)/i.test(s)) k.push(end(cap(tidy(s.replace(/\s*\((?:PMID|10\.)[^)]*\)/g, ""))))); continue; }
    if (LOOKED_UP.test(s)) continue;
    s = tidy(s.replace(/\s*\((?:PMID|10\.)[^)]*\)/g, "")); if (s) f.push(end(cap(s)));
  }
  return { f: f.join(" "), k: k.join(" ") };
}
// A line reworded by hand, or the line as it is.
const used = new Set();
function line(where, t) {
  const h = hand[where]; if (!h) return t;
  used.add(where);
  if (h.was !== t) throw new Error("site-text.json: the research line behind " + where + " has changed. Read it again and update both.");
  return h.now;
}
const unused = () => Object.keys(hand).filter((k) => !used.has(k));
module.exports = { caveat, basis, measured, funding, line, unused };
