/* Draws site/share.png from share.html. */
const { chromium } = require("playwright-core"), path = require("node:path"), { pathToFileURL } = require("node:url");
(async () => {
  const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.goto(pathToFileURL(path.join(__dirname, "share.html")).href); await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(__dirname, "../site/share.png") }); await b.close();
})();
