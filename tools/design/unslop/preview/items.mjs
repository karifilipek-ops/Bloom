// What the preview says about each proposal, and the real pages it is shown on. Best first.
// A view: [label, address, steps that open it, what to scroll to and how much room above it, options]
const T = "/calorie-calculator-tdee/", P = "/protein-calculator-1/", F = "/fiber-calculator/", V = "/vo2-max-calculator/", D = "/how-long-should-i-diet-calculator/", M = "/muscle-gain-potential-calculator/", O = "/1-rep-max-calculator/", R = "/where-do-you-rank/", S = "/supplement-research-index/", W = "/trending-weight-tracker/", ME = "/profile/", CH = "/profile/character/";
const male = ["pick", "sex", "m"];
const cal = [male, ["fill", "#weight", "180"], ["fill", "#bf", "18"], ["pick", "hours", "3"], ["fill", "#steps", "9000"], ["calc"]], cut = [...cal, ["pick", "goal", "cut"]];
const protein = [male, ["fill", "#weight", "180"], ["fill", "#bf", "18"], ["pick", "hours", "3"], ["pick", "age", "1"], ["pick", "goal", "cut"], ["calc"]];
const fiber = [["fill", "#kcal", "2400"], ["calc"]];
const pulse = [male, ["fill", "#age", "30"], ["fill", "#rhr", "58"]], vo2 = [male, ["fill", "#age", "30"], ["fill", "#rhr", "15"], ["calc"]];
const diet = [male, ["fill", "#weight", "200"], ["fill", "#bf", "22"], ["fill", "#goal", "14"], ["calc"]];
const muscle = [male, ["fill", "#weight", "180"], ["fill", "#bf", "19"], ["set", "[data-part]"], ["calc"]];
const orm = [["pick", "lift", "bench"], ["set", "#set-dial [data-part]"], ["calc"], ["click", "#sex [data-value=m]"], ["set", "#you-dial [data-part]"], ["click", "#lvl-go"]];
const used = { "bloom.last": JSON.stringify({ [T]: ["2,923", "cal"], [P]: ["159", "g"], [V]: ["49.3", ""], [D]: ["12–19", "wks"] }) };

export const items = [
  { id: "01", title: "A pulse it can't misread",
    now: "The box wants beats in 15 seconds. Your watch says 58 a minute. Type 58 and the page answers 12.3, \"Poor\", with no warning.",
    new: "The box looks the same. A number too high to be a 15-second count is read as beats per minute, and the box says so.",
    why: "It's the one place a normal answer gives a wrong result. The two readings can't overlap, and the formula doesn't change.",
    verdict: "Do it. This is a wrong answer, not a style choice.", vs: "Found it too. You left it out then. This version adds no switch and no new controls.",
    views: [["The result", V, [...pulse, ["calc"]], ["#rhr", 60]], ["Type it yourself", V, [male, ["fill", "#age", "30"]], ["#rhr", 260]]], tip: "Type 58, then 15, and calculate each time. Both give a sensible answer on the After side." },
  { id: "02", title: "The list tells you the verdict",
    now: "62 rows that look the same. Each tile repeats the name beside it in short, in a pastel that means nothing. Seeing how strong the evidence is takes 62 taps.",
    new: "A: the tile holds the best grade in its own color, and what it's for sits under the name. B: your short names stay, and the grade takes the study count's place.",
    why: "\"Creatine, A, muscle strength\" is the answer people came for. It uses grades you already gave, in the colors a supplement's own page uses. It skips blood tests, so vitamin D leads with bone density, not \"vitamin D levels\".",
    verdict: "Do A. It's the biggest upgrade here. The cost: rows are 13px taller, so the full list is about 800px longer on a phone.", vs: "Missed it.",
    variants: { A: "Grade tile", B: "Short names stay" }, pick: "A",
    views: [["The list", S, [], [[".sx-lead-head", ".sx-dirlist"], 70]], ["From the top", S, [], null]], tip: "Scroll the list, then tap a supplement. Its page doesn't change." },
  { id: "03", title: "One answer, said once",
    now: "Protein gives your number three times: in the dark card, between the Min and Max boxes, and on the gauge. Fiber does the same.",
    new: "A: one card. Your number, and the wordmark's star showing where it falls between the least that works and the point of no extra benefit. B: the card and the gauge stay, the boxes between them go.",
    why: "People can take in one picture. Three make them check whether the numbers agree. A also brings Save up by about 200px.",
    verdict: "Do A.", vs: "It put Min and Max in one strip, which is live now. I'd go further and remove the strip.",
    variants: { A: "All in the card", B: "Card and gauge" }, pick: "A",
    views: [["Protein", P, protein, ["#results", 16]], ["Fiber", F, fiber, ["#results", 16]]], tip: "Change your goal and calculate again: the star moves." },
  { id: "04", title: "Big numbers you can read at a glance",
    now: "White digits with a pale lavender copy behind them. The copy fills the holes, so an 8 or a 9 closes up. These are the most important numbers on the site.",
    new: "Same digits, same size, same lip. The lip is the darker violet that 1-Rep Max's level already uses.",
    why: "You solved this on your newest cards. This gives the older ones the same fix.",
    verdict: "Do it. One color, six pages.", vs: "Missed it.",
    views: [["Calories", T, cut, [".goal-target", 90]], ["Protein", P, protein, ["#results", 16]], ["Diet", D, diet, ["#results", 16]], ["VO2", V, vo2, ["#results", 16]], ["Muscle", M, muscle, ["#results", 16]]], tip: "Hold your phone at arm's length and switch between Before and After." },
  { id: "05", title: "Your calories, as the sum they are", motion: true,
    now: "Four sets of initials as percentages, a color key to decode them, and no calories. Below it, the same chart again with black outlines nothing else has.",
    new: "Four rows that add up to your day, in plain words and real calories. Each bar starts where the last one stopped.",
    why: "\"Steps & movement, +640\" teaches more than \"NEAT 22%\". You see your day being built, and it adds up exactly.",
    verdict: "Do it.", vs: "Found the same problem. You left out its version, four separate rows. This one adds up to a total.",
    views: [["The breakdown", T, cal, [["#results .sum", "#results .bd-stats"], 60], { play: [[400, "calc"], [1300, "to", "#results .sum, #results .bd-stats", 60]] }], ["The chart below", T, cal, [".tdee-fig", 90]]], tip: "Change your steps and calculate again. Try it at 0.5x." },
  { id: "06", title: "Foods measured against your day", motion: true,
    now: "The bars compare foods with the richest food, so nothing tells you what 15 g is worth. On a phone the 40 rows run for about 3,500px before the next section.",
    new: "Once you have a target, a full bar is your day. A: the top ten first, the rest one tap away. B: all 40, as now.",
    why: "\"This tortilla is almost half my day\" is something you can act on. The list finally uses the number you just worked out.",
    verdict: "Do A.", vs: "Found the length and asked for ten first. You left that out. Bars against your own target are new.",
    variants: { A: "Ten first", B: "All 40" }, pick: "A",
    views: [["After Calculate", F, fiber, ["#foods", 30]], ["Watch the bars", F, [["fill", "#kcal", "2400"]], ["#foods", 30], { play: [[900, "calc"], [2300, "to", "#foods", 30]] }]], tip: "Calculate with 1,800 calories, then 3,000, and watch the bars. Then tap Show all 40." },
  { id: "07", title: "Let visitors into the room", motion: true,
    now: "Signed out, the profile page is a sign-in box on an empty page, with a second Sign in button under it. The room only shows for people who already joined.",
    new: "The room comes first, with Tiny walking around in it, then sign in. He goes where you tap. The second button goes.",
    why: "It's the best artwork you have, and it's hidden from the people deciding whether to sign up.",
    verdict: "Do it.", vs: "Missed it.",
    views: [["Signed out", ME, [], null, {}]], tip: "Tap the floor of the room." },
  { id: "08", title: "Tiles without the arrows",
    now: "The same small arrow on every tile. An arrow like that usually means \"opens another site\", and it holds the corner where the eye starts.",
    new: "A: the arrows go, and each tool's icon takes that corner, in line with its name. B: the arrows go and nothing else moves.",
    why: "Ten identical marks say nothing. In A, every tile has one straight left edge to scan.",
    verdict: "Do A. Small, but it's your front door.", vs: "Missed it.",
    variants: { A: "Icon moves left", B: "Arrows go" }, pick: "A",
    views: [["Home", "/", [], null]], tip: "Tap a tile, then come back." },
  { id: "09", title: "See the character while you dress them",
    now: "Four boxes that say \"Coming soon\". By the time you reach Shirt, the character has scrolled off the screen.",
    new: "A clothing section only shows once there are clothes. The name moves below the looks, and character, hair and shirt share one phone screen. The boxes lose the thick black outlines nothing else on the site has.",
    why: "Changing a shirt you can't see isn't fun. Four empty promises make a finished page look unfinished.",
    verdict: "Do it.", vs: "Missed it.",
    views: [["Edit character", CH, [], null, { seed: "established" }]], tip: "Change the character, then the hair and shirt." },
  { id: "10", title: "Lines that repeat the screen",
    now: "\"Tap a question to open it\" sits over seven lists of questions with a + beside each one. \"Estimates based on your TDEE\" sits under your TDEE. The diet card says the weeks twice.",
    new: "The first two go. The diet line keeps only what's new: the dates.",
    why: "A line that says nothing new teaches people to skip the lines that do.",
    verdict: "Do it.", vs: "Missed it.",
    views: [["Diet", D, diet, ["#results", 16]], ["Questions", P, [], [".learn-h", 60]], ["Calories", T, cut, [".goal-target", 200]]], tip: "Read each side out loud." },
  { id: "11", title: "Next up without its box",
    now: "A white box with two words and one button in it. It looks like one more result.",
    new: "The same label and the same button, straight on the page.",
    why: "The button is already the thing to press. The box only adds an edge.",
    verdict: "Nice to have.", vs: "Missed it.",
    views: [["Protein", P, protein, [".next-card", 330]], ["Calories", T, cal, [".next-card", 330]]], tip: "Press the button on either side." }
];
export const extras = [
  { id: "X1", title: "Home remembers your numbers",
    now: "The home page looks the same on your first visit and your fiftieth.",
    new: "A tool you've used shows the answer it gave you, right on its tile. It's kept on that device only, with no account.",
    why: "It turns a menu into your stats, and gives people a reason to come back. These are the visitor's own numbers, not the example stats you removed before.",
    verdict: "My favorite of the three. It needs one new line in your privacy policy, which is in the change. Fiber is left out because that page promises to store nothing. Rank and 1-Rep Max would need a little more work.", vs: "Missed it.",
    views: [["After four tools", "/", [], null, { ls: used }], ["Do it live", P, protein, ["#results", 16]]], tip: "Pick Do it live, tap Back to all tools, and look at the Protein tile." },
  { id: "X2", title: "Day asks, night answers",
    now: "Dark panels mean \"here's your answer\", except on 1-Rep Max, Muscle and Rank, where the questions are dark too. Muscle has three in a row before you've had an answer.",
    new: "The same rulers, same layout and same behavior, drawn in daylight. The only dark thing left is the answer.",
    why: "One rule the whole site follows, and the result lands harder. But you approved the dark rulers on December 29, and they do look good.",
    verdict: "A real trade. I'd do it, but keeping them isn't a mistake.", vs: "Didn't question it.",
    views: [["1-Rep Max", O, [["pick", "lift", "bench"]], ["#set-dial", 200]], ["Its result", O, orm, ["#results", 16]], ["Muscle", M, [], ["#form", 20]], ["Rank", R, [["click", "[data-test=bench_press]"]], null]], tip: "Drag a ruler." },
  { id: "X3", title: "A home page made for a laptop", device: "laptop",
    now: "A laptop gets the phone's page: a narrow column with empty sky on both sides, and half the tools below the fold.",
    new: "From 1000px wide, Nutrition and Training stand side by side and every tool is in view. Phones and iPads held upright don't change.",
    why: "Most of your traffic is on phones, so this is polish. It's also only a few lines.",
    verdict: "Worth it if you care how the site looks on a laptop.", vs: "It fixed laptop widths on calculators and didn't touch the home page.",
    views: [["Home", "/", [], null]], tip: "Set it to Laptop, then use full size." }
];
// The combined preview: every page, opened where there is most to see
export const site = [
  ["Home", "/", [], null], ["Calories", T, cut, ["#results", 16]], ["Protein", P, protein, ["#results", 16]], ["Fiber", F, fiber, ["#results", 16]], ["Supplements", S, [], null], ["Diet", D, diet, ["#results", 16]], ["1-Rep Max", O, orm, ["#results", 16]], ["VO2 Max", V, vo2, ["#results", 16]], ["Rank", R, [], null], ["Muscle", M, muscle, ["#results", 16]],
  ["Profile", ME, [], null, { seed: "established" }], ["Profile, signed out", ME, [], null], ["Character", CH, [], null, { seed: "established" }], ["Weight", W, [], null, { seed: "notToday" }], ["Weight, signed out", W, [], null]
];
