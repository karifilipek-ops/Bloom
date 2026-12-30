// The 1-Rep Max result comes up in a sheet over the page (assets/js/orm-sheet.mjs). A test that goes on to the page under it puts it away first.
module.exports.shut = async (p) => {
  if (!await p.evaluate(() => { const d = document.getElementById("orm-sheet"); return !!(d && d.open); })) return false;
  await p.evaluate(() => document.querySelector("#orm-sheet .orm-x").click());
  await p.waitForFunction(() => !document.getElementById("orm-sheet").open); return true;
};
