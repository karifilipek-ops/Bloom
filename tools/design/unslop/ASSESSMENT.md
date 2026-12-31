# Unslop audit: independent assessment

Written 31 December 2026, before opening `tools/design/audit/` (the Impeccable audit). Committed first so that order can be checked in git.

**How it was judged.** 41 states of the rendered site at 390 and 1280 wide (Chromium, member and guest, empty / answered / error states), the source behind them, PRODUCT.md, DESIGN.md, and Unslop's sign list. Live site = `main` at b0bf676.

## Verdict

Light slop. The site is already designed: one typeface nobody else uses, one accent, a night/day idea, drawn characters. Unslop's own rule for this is polish mode: fix what the audit found, keep the brand, and put bigger ideas in the report as options.

What is left is mostly not "AI look". It is **saying things more than once**: the same number in three places, the same chart twice, the same heading twice, the same letters in a tile and beside it. That is what makes good pages feel generated: nothing was chosen, so everything was included.

## Direction

- **Product.** Free calculators that answer one body question, with the source next to the answer.
- **Character.** Exact, playful, a little nocturnal.
- **World.** The stat screen of a game you are the character in, under a night sky.
- **Moments.** The night answer panel; the profile room.
- **Signature.** The answer is lit, the working is on paper.

## Findings that earn a change, ranked

| # | Where | What is wrong | What I would do |
|---|---|---|---|
| 1 | Research Index, list | 62 rows look identical. The tile holds the name again in short (HMB / HMB, CLA / CLA, BCAA / BCAAs) in a pastel that means nothing. The one thing people came for, how strong the evidence is, needs 62 taps. | Put the verdict in the row: strongest grade, and what for. |
| 2 | Resting-pulse box, VO2 max | The box wants beats in 15 seconds. People know their pulse per minute from a watch. Type 58 and it answers 12.1, "Poor", fitness age 75+, with no warning. | Let people choose "15 sec" or "per minute", or catch it. |
| 3 | Protein, fiber results | One answer said three times: the card, the Min/Max strip, the gauge. | One picture. |
| 4 | Night answers | White digits with a pale lavender hard shadow. The shadow fills the holes: 82 reads as 02, 2,473 smears. It is the most important number on the site. | Same digits, same lip, darker lip. |
| 5 | Fiber foods | 40 rows, about 3,500px on a phone, between the answer and everything after it. Heading said twice. Bars compare foods to each other, not to the visitor. | Ten first, the rest on request; bars as a share of your target. |
| 6 | TDEE, "Where your calories go" | Percentages of a number, no calories. The same chart is drawn again under "What is TDEE?", with black outlines used nowhere else. | Show it as the sum it is. |
| 7 | Home tiles | An "opens elsewhere" arrow ten times on tiles that open here. One tile is always lavender, though lavender means "yours / picked" everywhere else. | Quiet tiles. |
| 8 | Profile, signed out | An empty page with a sign-in box. The best artwork on the site is hidden from exactly the people deciding whether to join. | Show the room. |
| 9 | Character editor | Four dead "Coming soon" boxes, and the preview scrolls away while you pick. | Remove them; keep the character in view. |
| 10 | Copy, several pages | Sentences that repeat the label above them ("Tap a question to open it.", "Your estimated daily target", "Estimates based on your TDEE."). | Say it once. |
| 11 | Next up | A bordered box around one button. | Drop the box. |
| 12 | VO2 "How to do the test" | A browser triangle and purple text; every other disclosure on the site is the + row. | Use the + row. |

Looked at and dropped as too small or too arguable: weight tracker's repeated prediction strip, heading sizes snapped to the font's pixel grid, title line breaks. (They may come back only if the build shows they matter.)

## Bigger ideas (optional)

- **X1. Home as your stat screen.** Tiles show your last answer, kept on this device only.
- **X2. Day asks, night answers.** Input rulers in daylight, so the only dark thing on a calculator is the answer. Five dark panels in a row on the muscle page currently outshine it.
- **X3. A wide desktop home.** Nutrition and Training side by side; everything in one view instead of a phone column on a monitor.

## Leave alone

Rank card, body and results. The 1RM graph. A supplement's own page, its goals table and Safe-style grades. The profile room, sky, wordmark, footer characters, Tiny. Caps on buttons, the lavender lip, VT323, the night panels as an idea. The Habit page. Save as the same button as Calculate.

Unslop's defaults rejected on purpose: another typeface, sentence case on buttons, graphite neutrals, removing the lips, 32–36px rows (48px targets win), lucide icons.
