// Tests for assets/js/weight-import.js (CSV, paste, Apple Health export.xml and the #hk shortcut lines).
// Run: node tests/weight-import.test.js   (no installs needed). Part of npm test, in three time zones.
"use strict";
const fs = require("fs"), path = require("path");
const I = require("../assets/js/weight-import.js");
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } }
const TODAY = "2026-12-18", TOMORROW = "2026-12-19";
const run = (text, unit) => I.importEntries(I.parseCsv(text, unit || "lb"), TODAY);
const dates = (r) => r.list.map((e) => e.date).join(",");

console.log("1. acceptDate: a real date from 2000-01-01 to today");
ok(I.acceptDate("2000-01-01", TODAY) && I.acceptDate(TODAY, TODAY), "2000-01-01 and today are accepted");
ok(!I.acceptDate("1999-12-31", TODAY), "1999-12-31 is refused (before the database's floor)");
ok(!I.acceptDate(TOMORROW, TODAY), "tomorrow is refused");
ok(!I.acceptDate("2026-04-31", TODAY) && !I.acceptDate("2026-02-29", TODAY) && I.acceptDate("2024-02-29", TODAY), "2026-04-31 and 2026-02-29 refused, 2024-02-29 accepted");
ok(!I.acceptDate("2026-4-1", TODAY) && !I.acceptDate("", TODAY) && !I.acceptDate("2026-03-04", "not a day"), "malformed dates (and a malformed today) are refused");

console.log("2. RFC 4180 cells");
let r = run('"Mar 4, 2026",182.4');
ok(dates(r) === "2026-03-04" && r.list[0].weight === 182.4 && r.skipped === 0, "'\"Mar 4, 2026\",182.4' -> 2026-03-04, 182.4 (" + JSON.stringify(r.list) + ")");
ok(JSON.stringify(I.splitRecords('a,"b ""q"" c","d,e"\n"multi\nline",2', ",")) === JSON.stringify([["a", 'b "q" c', "d,e"], ["multi\nline", "2"]]), "\"\" is a quote, the delimiter and a line break inside quotes stay in the cell");
r = run('Date,Weight,Note\n"Mar 4, 2026",182.4,"late, salty dinner"\n"Mar 5, 2026","181.9",""');
ok(dates(r) === "2026-03-04,2026-03-05" && r.list[1].weight === 181.9, "a header, quoted notes with commas and a quoted weight (" + dates(r) + ")");
r = run("Date\tWeight\r\n2026-03-04\t182.4\r\n2026-03-05\t181.9\r\n");
ok(dates(r) === "2026-03-04,2026-03-05", "tab-separated with CRLF line ends");

console.log("3. Day-first and month-first dates");
r = run("13/04/2026,80\n14/04/2026,81\n31/04/2026,82", "kg");
ok(dates(r) === "2026-04-13,2026-04-14" && r.badDate === 1 && r.skipped === 1, "day-first: 13/04 and 14/04 kept, 31/04/2026 (no such day) excluded and counted (" + dates(r) + ", skipped " + r.skipped + ")");
let imp = I.parseCsv("13/04/2026,80\n14/04/2026,81", "kg");
ok(imp.order === "dm" && !imp.ambiguous, "a day above 12 in the first place picks day-first, with no question");
imp = I.parseCsv("04/13/2026,80\n04/14/2026,81", "kg");
ok(imp.order === "md" && !imp.ambiguous && dates(I.importEntries(imp, TODAY)) === "2026-04-13,2026-04-14", "a day above 12 in the second place picks month-first");
imp = I.parseCsv("03/04/2026,80\n05/04/2026,81", "kg");
ok(imp.ambiguous && imp.order === "md", "03/04 and 05/04 could be read both ways: asked, month-first until answered");
imp.order = "dm";
ok(dates(I.importEntries(imp, TODAY)) === "2026-04-03,2026-04-05", "answered day-first: 3 and 5 April");
r = run("4/3/26,180\n4/5/26,181");
ok(dates(r) === "2026-04-03,2026-04-05", "two-digit years are 20xx (" + dates(r) + ")");

console.log("4. Dates the database would refuse never reach it");
r = run(["1999-12-31,180", "2000-01-01,181", "2026-02-29,182", "2024-02-29,183", TOMORROW + ",184", TODAY + ",185"].join("\n"));
ok(dates(r) === "2000-01-01,2024-02-29," + TODAY && r.badDate === 3 && r.skipped === 3, "1999-12-31, 2026-02-29 and tomorrow excluded and counted; 2000-01-01, 2024-02-29 and today kept (" + dates(r) + ")");
r = run("12/31,180\nMarch 4,181\n4 Mar,182\n2026-03-04,183");
ok(dates(r) === "2026-03-04" && r.skipped === 3, "'12/31', 'March 4' and '4 Mar' (no year) are excluded and counted, never read as 2001 (" + dates(r) + ", skipped " + r.skipped + ")");
ok(!I.hasYear("12/31") && !I.hasYear("March 4") && I.hasYear("March 4, 2026") && I.hasYear("4 Mar 1999") && !I.hasYear("31/12/26"), "hasYear needs a 4-digit 19xx or 20xx year");
r = run("2026,180\nMarch 2026,181\n2026-03,182\n2026/3,183\nFeb 30 2026,184\n\"Feb 29, 2026\",185\n2026-03-09,186");
ok(dates(r) === "2026-03-09" && r.skipped === 6, "no day or no such day: '2026', 'March 2026', '2026-03', '2026/3' (Date.parse would invent the 1st, or in UTC-minus zones the day before) and 'Feb 30 2026', 'Feb 29, 2026' (rolled on into March) are excluded and counted (" + dates(r) + ", skipped " + r.skipped + ")");
r = run('Sat Mar 04 2026,180\n4 March 2026,181\n"Mar 5, 2026 7:00 PM",182\n"Tuesday, March 10, 2026",183\n2026 Mar 11,184\n"December 8, 2026 at 7:10 AM",185');
ok(dates(r) === "2026-03-04,2026-03-05,2026-03-10,2026-03-11,2026-12-08" && r.list[0].weight === 181 && r.skipped === 0, "month-name dates with a year and a day still read, in local time ('Sat Mar 04 2026', '4 March 2026', a time, a weekday, 'at 7:10 AM') (" + dates(r) + ")");
r = run("2026-03-04T23:30:00Z,180\n2026/03/05,181\n2026.03.06,182");
ok(dates(r) === "2026-03-04,2026-03-05,2026-03-06", "ISO dates with a time, slashes or dots");

console.log("5. Units and weights");
imp = I.parseCsv("Date,Weight (kg)\n2026-03-04,182.4");
ok(imp.unit === "kg" && imp.unitSure, "the header 'Weight (kg)' sets the unit hint (kg, sure)");
imp = I.parseCsv("date,weight,unit\n2026-03-04,182.4,lb");
ok(imp.unit === "lb" && imp.unitSure, "a unit column sets it too");
imp = I.parseCsv("Datum;Gewicht\n2026-03-04;80,5\n2026-03-05;80,1\n2026-03-06;79,8");
r = I.importEntries(imp, TODAY);
ok(imp.unit === "kg" && dates(r) === "2026-03-04,2026-03-05,2026-03-06" && r.list[0].weight === 80.5 && r.list[2].weight === 79.8, "a semicolon file with decimal commas parses (80,5 -> 80.5 kg)");
r = run("2026-03-04,5\n2026-03-05,180\n2026-03-06,1500\n2026-03-07,-180", "lb");
ok(dates(r) === "2026-03-05" && r.badWeight === 2 && r.skipped === 3, "5 lb and 1,500 lb are outside the weight rule, -180 can't be read: all counted (skipped " + r.skipped + ")");
r = run("2026-03-04,182.4 lb\n2026-03-05,181.96", "lb");
ok(r.list[0].weight === 182.4 && r.list[1].weight === 182, "'182.4 lb' reads as 182.4; weights are rounded to 0.1 like the database");
imp = I.parseCsv("2026-03-04,5\n2026-03-05,6");
imp.unit = "kg";
r = I.importEntries(imp, TODAY);
ok(r.list.length === 0 && r.badWeight === 2, "5 and 6 kg are outside the rule (20-700 kg)");
r = run("2026-03-03,179\nnot a weigh-in\n2026-03-04,180\n2026-03-04,181\n\n,\n2026-03-05,\n");
ok(dates(r) === "2026-03-03,2026-03-04" && r.list[1].weight === 181 && r.skipped === 2, "the last line for a date wins; an unreadable line and a line with no weight are counted; blank lines (and lines of empty cells) are not (skipped " + r.skipped + ")");
ok(I.parseCsv("") === null && I.parseCsv("\n \n") === null, "an empty paste is nothing to preview");

console.log("6. The Apple Health shortcut's lines (#hk=)");
let hk = I.hkParse("2026-12-08T07:10:00-08:00|182.4|lb;2026-12-09T07:00:00+01:00|82.5|kg\n2026-12-10 06:50|13.5|st");
ok(hk.days["2026-12-08"].w === 182.4 && hk.days["2026-12-08"].u === "lb" && hk.days["2026-12-09"].w === 82.5 && hk.days["2026-12-09"].u === "kg" && hk.days["2026-12-10"].w === 189 && hk.days["2026-12-10"].u === "lb",
  "lb, kg and st lines (13.5 st -> 189 lb)");
hk = I.hkParse(encodeURIComponent("2026-12-08T19:00|184|lb\n2026-12-08T07:10|182.4|lb"));
ok(hk.days["2026-12-08"].w === 182.4 && hk.skipped === 0, "URL-encoded lines; each day's first weigh-in is kept (a later one is not a skipped line)");
let rows = I.hkRows("1999-12-31|180|lb;2026-02-29|180|lb;" + TOMORROW + "|180|lb;2026-12-01|5|lb;12/31|180|lb;Dec 2, 2026|180.4|lb;2026-12-03|350|lb;garbage", TODAY);
ok(rows.list.map((e) => e.date).join(",") === "2026-12-02,2026-12-03" && rows.skipped === 6,
  "hkRows: only 2026-12-02 and 2026-12-03 pass; 1999, 2026-02-29, tomorrow, 5 lb, a year-less date and a garbage line are counted (" + JSON.stringify(rows) + ")");
rows = I.hkRows("2026|180|lb;March 2026|180|lb;Feb 30, 2026 at 7:10 AM|180|lb;Dec 3, 2026 at 7:10 AM|180|lb", TODAY);
ok(rows.list.map((e) => e.date).join(",") === "2026-12-03" && rows.skipped === 3, "hkRows: a line with no day or no such day is counted, never saved as another day (" + JSON.stringify(rows) + ")");
rows = I.hkRows("2026-12-17|350|lb", TODAY);
ok(rows.list.length === 1 && rows.list[0].weight === 350 && rows.list[0].unit === "lb", "a valid single line passes the rules (the page still asks before saving it)");

console.log("7. Apple Health export.xml (tests/fixtures/health/export.xml)");
const xml = fs.readFileSync(path.join(__dirname, "fixtures/health/export.xml"), "utf8");
function scanIn(size) { const s = I.healthScanner(); for (let i = 0; i < xml.length; i += size) s.push(xml.slice(i, i + size)); return s.end(); }
for (const size of [xml.length, 4096, 97, 13]) {
  const h = scanIn(size), e = I.importEntries(h, TODAY);
  ok(h.health && h.unit === "lb" && dates(e) === "2026-03-01,2026-03-02,2026-03-03,2026-03-05" &&
     e.list[0].weight === 182.4 && e.list[1].weight === 181.6 && e.list[2].weight === 181.4 && e.list[3].weight === 180.9 && e.badDate === 1 && e.skipped === 2,
    "slices of " + size + " chars: 4 days (the morning 182.4 on Mar 1, 82.3 kg as 181.4 lb); the 1999 record and the 5 lb record skipped (" + dates(e) + ", skipped " + e.skipped + ")");
}
// one unreadable record (an unquoted attribute) is counted, and every record after it is still read, in any slice size
const recX = (d, v) => '<Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="lb" startDate="' + d + ' 07:10:00 -0800" value="' + v + '"/>\n';
const badXml = "<HealthData>\n" + '<Record type="HKQuantityTypeIdentifierBodyMass" sourceName=Scale unit="lb" startDate="2026-03-01 07:10:00 -0800" value="180"/>\n' +
  recX("2026-03-02", 181) + "<x/>\n".repeat(30000) + recX("2026-03-03", 182) + recX("2026-03-04", 183) + "</HealthData>\n";
for (const size of [badXml.length, 4 * 1024, 97]) {
  const s = I.healthScanner(); for (let i = 0; i < badXml.length; i += size) s.push(badXml.slice(i, i + size));
  const h = s.end(), e = I.importEntries(h, TODAY);
  ok(dates(e) === "2026-03-02,2026-03-03,2026-03-04" && e.skipped === 1, "slices of " + size + " chars: an unreadable record is counted and the 3 records after it are read (" + dates(e) + ", skipped " + e.skipped + ")");
}
const kgXml = '<Record type="HKQuantityTypeIdentifierBodyMass" device="<<HKDevice>, name:x>" unit="kg" startDate="2026-03-01 07:00:00 +0100" value="82.3"/>' +
  '<Record type="HKQuantityTypeIdentifierBodyMass" unit="kg" startDate="2026-03-02 07:00:00 +0100" value="82.1"/>';
const hs = I.healthScanner(); hs.push(kgXml.slice(0, 50)); const hk2 = hs.end(kgXml.slice(50));
ok(hk2.unit === "kg" && hk2.rows.length === 2 && hk2.rows[0].w === 82.3, "a kg export stays in kg, and end() takes the last slice");

console.log("8. CSV export cells (csvCell, W4): formula-like cells are written as text");
for (const s of ["=1+1", "+SUM(A1)", "@x", "-y", "\tz", "\rq"]) ok(I.csvCell(s).replace(/^"/, "").startsWith("'"), "csvCell(" + JSON.stringify(s) + ") starts with an apostrophe (" + JSON.stringify(I.csvCell(s)) + ")");
ok(I.csvCell("=1+1") === "'=1+1" && I.csvCell("+SUM(A1)") === "'+SUM(A1)" && I.csvCell("@x") === "'@x" && I.csvCell("-y") === "'-y", "csvCell: '=1+1, '+SUM(A1), '@x and '-y exactly");
ok(I.csvCell("a,b") === '"a,b"' && I.csvCell('say "hi"') === '"say ""hi"""' && I.csvCell("x\ny") === '"x\ny"', "csvCell: a comma, a quote or a line feed is quoted, quotes doubled");
ok(I.csvCell("x\ry") === '"x\ry"', "csvCell: a bare CR is quoted (" + JSON.stringify(I.csvCell("x\ry")) + ")");
ok(I.csvCell("=HYPERLINK(\"a\",\"b\")") === '"\'=HYPERLINK(""a"",""b"")"', "csvCell: a formula with quotes gets the apostrophe inside the quotes");
ok(I.csvCell("late, salty dinner") === '"late, salty dinner"' && I.csvCell("ok") === "ok" && I.csvCell("") === "" && I.csvCell(null) === "" && I.csvCell(182.4) === "182.4", "csvCell: plain notes, empty and null cells and numbers are unchanged");
const back = I.splitRecords([I.csvCell("=1+1"), I.csvCell("a,b"), I.csvCell("x\ry")].join(",") + "\n", ",");
ok(JSON.stringify(back) === JSON.stringify([["'=1+1", "a,b", "x\ry"]]), "csvCell output reads back as the same cells (" + JSON.stringify(back) + ")");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
