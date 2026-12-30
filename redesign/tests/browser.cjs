/* Tries every feature in a real browser. Start `node redesign/server.js` first, then:
     npm install --no-save playwright-core axe-core   (in any folder; point NODE_PATH at its node_modules)
     node redesign/tests/browser.cjs [name filter]
   Uses the Chrome that is already installed. */
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const URL_ = process.env.CS_URL || "http://127.0.0.1:4190/cutstack/";
const only = process.argv[2];
const tests = [];
const test = (name, fn, options = {}) => tests.push({ name, fn, options });
const wait = (p, ms = 60) => p.waitForTimeout(ms);
const cell = (p, sheet, row, col) => p.locator(`#grid-${sheet} tbody tr`).nth(row).locator(`[data-col=${col}]`);
const type = async (p, sheet, row, col, value) => { const c = cell(p, sheet, row, col); await c.click(); await c.fill(value); await c.press("Tab"); };
const state = (p) => p.evaluate(() => JSON.parse(JSON.stringify(CS.getProject())));
const rows = (p, sheet) => p.locator(`#grid-${sheet} tbody tr`).count();
const ready = (p) => p.waitForFunction(() => /fit|Nothing/.test(document.querySelector("#answer-line").textContent), null, { timeout: 8000 });
const answer = async (p) => { await wait(p, 500); await ready(p); return p.textContent("#answer-line"); };
const press = async (p, selector) => { const n = await p.locator("dialog").count(); await p.locator(selector).last().click(); await p.waitForFunction((k) => document.querySelectorAll("dialog").length < k, n); await wait(p, 20); };
const menu = async (p, button, item) => { await p.click(button); await p.locator(".menu").getByRole("menuitem", { name: item, exact: false }).or(p.locator(".menu").getByRole("menuitemradio", { name: item })).first().click(); };
const sample = async (p) => { await p.click("[data-sample]"); await answer(p); };
const plan = async (p) => { await p.click("[data-view=plan]"); await p.waitForSelector("#plan .stats"); };
const load = async (p, data) => { await p.evaluate((d) => localStorage.setItem("cutlist-pwa-project-v1", JSON.stringify(d)), data); await p.reload(); };
const lin = (stock, components, extra = {}) => ({ version: 2, mode: "linear", units: "in", priceSymbol: "$", projectName: "T", flat: {}, linear: { stockRows: stock.map((r, i) => ({ id: `s${i}`, usageOrder: i + 1, ...r })), componentRows: components.map((r, i) => ({ id: `c${i}`, ...r })), settings: { kerf: "1/8", kerfUnit: "in" } }, ...extra });
const bookcase = { version: 2, mode: "flat", units: "in", priceSymbol: "$", projectName: "Bookcase", linear: { stockRows: [], componentRows: [], settings: {} }, flat: {
  sheetRows: [{ id: "s1", name: "3/4 birch ply", profile: "Birch", width: 48, height: 96, cost: 79.99, quantity: 2 }, { id: "s2", name: "1/4 backer", profile: "Backer", width: 48, height: 48, cost: "", quantity: 1 }],
  partRows: [{ id: "p1", name: "Side", profile: "Birch", width: 11.25, height: 72, quantity: 2 }, { id: "p2", name: "Shelf", profile: "Birch", width: 11, height: 30.5, quantity: 5 }, { id: "p3", name: "Top", profile: "Birch", width: 12, height: 32, quantity: 1 }, { id: "p4", name: "Back", profile: "Backer", width: 32, height: 60, quantity: 1 }, { id: "p5", name: "Cleat", profile: "Birch", width: 2.5, height: 30.5, quantity: 3 }],
  settings: { kerf: "1/8", kerfUnit: "in", trimMargin: "1/4", allowRotation: true, optimizationGoal: "minimize-waste" } } };

// ---------- boards ----------
test("empty start, add stock and parts by keyboard, live plan", async (p) => {
  assert.match(await p.textContent("#answer-line"), /Add boards and parts/);
  await p.click("[data-add=stock]");
  await p.keyboard.type("Pine"); await p.keyboard.press("Enter"); await p.keyboard.type("2x4"); await p.keyboard.press("Enter");
  await p.keyboard.type("8ft"); await p.keyboard.press("Enter"); await p.keyboard.press("Enter"); await p.keyboard.type("$3.50"); await p.keyboard.press("Enter");
  assert.equal(await rows(p, "stock"), 2, "Enter on the last cell adds a row");
  assert.equal(await cell(p, "stock", 1, "profile").inputValue(), "2x4", "new row keeps the material above");
  await p.keyboard.press("Control+z");
  assert.equal(await rows(p, "stock"), 1);
  await p.click("[data-add=component]");
  await p.keyboard.type("Leg"); await p.keyboard.press("Tab"); await p.keyboard.type("2x4"); await p.keyboard.press("Tab"); await p.keyboard.type("24 1/2"); await p.keyboard.press("Tab"); await p.keyboard.press("Control+a"); await p.keyboard.type("4"); await p.keyboard.press("Tab");
  assert.match(await answer(p), /2 boards · \$7\.00 · all 4 parts fit/);
  const s = await state(p);
  assert.deepEqual([Math.round(s.stock[0].length * 1e9) / 1e9, s.stock[0].cost, s.stock[0].quantity, s.components[0].length], [96, 3.5, "", 24.5]);
});
test("typed lengths: fractions, sums, units; errors stay in the cell", async (p) => {
  await sample(p);
  for (const [text, shown] of [["8' 6\"", "102"], ["3*(24+1/2)", "73 1/2"], ["1000mm", "39.37"], ["12*10", "120"]]) { await type(p, "component", 0, "length", text); assert.equal(await cell(p, "component", 0, "length").inputValue(), shown); }
  await type(p, "component", 0, "length", "abc");
  const c = cell(p, "component", 0, "length");
  assert.equal(await c.inputValue(), "abc"); assert.equal(await c.getAttribute("aria-invalid"), "true");
  assert.match(await p.textContent(`#${await c.getAttribute("aria-describedby")}`), /Try 24 1\/2/);
  assert.match(await p.textContent("#answer-line"), /1 thing to fix/);
  await p.click("#answer-go"); assert.equal(await p.evaluate(() => document.activeElement.dataset.col), "length");
  await c.fill("72"); await c.press("Tab"); assert.equal(await c.getAttribute("aria-invalid"), null);
  await type(p, "component", 0, "quantity", "1.5"); assert.equal(await cell(p, "component", 0, "quantity").getAttribute("aria-invalid"), "true");
  await cell(p, "component", 0, "name").click(); await p.keyboard.type("zzz"); await p.keyboard.press("Escape"); assert.equal(await cell(p, "component", 0, "name").inputValue(), "Long side board");
});
test("a value that is only looked at is never changed", async (p) => {
  await load(p, lin([{ name: "A", profile: "x", length: 1220.123456, quantity: "" }], [{ name: "P", profile: "x", length: 33.3333333, quantity: 1 }], { units: "mm" }));
  await cell(p, "stock", 0, "length").click(); await p.keyboard.press("Enter"); await cell(p, "component", 0, "length").click(); await p.keyboard.press("Tab");
  const s = await state(p); assert.equal(s.stock[0].length, 1220.123456); assert.equal(s.components[0].length, 33.3333333);
});
test("common lengths menu", async (p) => {
  await p.click("[data-lengths]"); assert.equal(await p.locator(".menu [role=menuitem]").count(), 12);
  await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter");
  assert.equal((await state(p)).stock[0].length, 92.625); assert.equal(await cell(p, "stock", 0, "length").inputValue(), "92 5/8");
});
test("lock, duplicate, move, delete, undo, redo", async (p) => {
  await sample(p);
  await p.locator("#grid-component tbody tr").nth(0).locator("[data-do=lock]").click();
  assert.equal(await cell(p, "component", 0, "name").getAttribute("readonly"), "");
  await p.locator("#grid-component [data-pick-all]").check(); assert.match(await p.textContent("#bar-component"), /3 selected/);
  await p.click("[data-delete=component]"); assert.equal(await rows(p, "component"), 1, "locked row stays"); assert.match(await p.textContent("#notice"), /1 locked row kept/);
  await p.click("#notice [data-act]"); assert.equal(await rows(p, "component"), 3);
  await menu(p, "#grid-component tbody tr:nth-child(2) [data-do=menu]", "Move up"); assert.equal((await state(p)).components[0].name, "Short end board");
  await cell(p, "component", 0, "name").focus(); await p.keyboard.press("Alt+ArrowDown"); assert.equal((await state(p)).components[1].name, "Short end board"); assert.equal(await p.evaluate(() => document.activeElement.value), "Short end board");
  await menu(p, "#grid-component tbody tr:nth-child(2) [data-do=menu]", "Duplicate"); assert.equal(await rows(p, "component"), 4);
  await menu(p, "#grid-component tbody tr:nth-child(3) [data-do=menu]", "Delete"); assert.equal(await rows(p, "component"), 3);
  await p.click("#undo"); assert.equal(await rows(p, "component"), 4); await p.click("#redo"); assert.equal(await rows(p, "component"), 3);
  await menu(p, "[data-section=component]", "Clear all"); await press(p, "dialog .btn-danger"); assert.equal(await rows(p, "component"), 1);
});
test("drag to reorder sets stock order", async (p) => {
  await sample(p);
  const grip = await p.locator("#grid-stock [data-grab]").nth(0).boundingBox(), last = await p.locator("#grid-stock tbody tr").nth(1).boundingBox();
  await p.mouse.move(grip.x + 8, grip.y + 10); await p.mouse.down(); await p.mouse.move(grip.x + 8, last.y + last.height - 4, { steps: 5 }); await p.mouse.up();
  const s = await state(p); assert.deepEqual(s.stock.map((r) => [r.name, r.usageOrder]), [["Cedar 4x4 post", 1], ["Cedar 2x6", 2]]);
});
test("spreadsheet: ranges, copy, cut, paste with new rows, clear, locked rows", async (p) => {
  await sample(p);
  await cell(p, "component", 0, "name").click(); await p.keyboard.press("Control+a");
  await p.keyboard.press("Shift+ArrowDown"); await p.keyboard.press("Shift+ArrowRight");
  assert.equal(await p.locator(".in-range").count(), 4);
  await p.keyboard.press("Control+c"); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), "Long side board\tCedar 2x6\nShort end board\tCedar 2x6");
  await p.keyboard.press("Control+x"); assert.equal(await cell(p, "component", 1, "name").inputValue(), "");
  await p.keyboard.press("Control+z"); assert.equal(await cell(p, "component", 1, "name").inputValue(), "Short end board");
  await p.evaluate(() => navigator.clipboard.writeText("A\tCedar 2x6\t10\t1\nB\tCedar 2x6\t11\t2\nC\tCedar 2x6\tbad\t3"));
  await cell(p, "component", 2, "name").click(); await p.keyboard.press("Control+v");
  assert.equal(await rows(p, "component"), 5); assert.equal(await cell(p, "component", 3, "length").inputValue(), "11"); assert.equal(await cell(p, "component", 4, "length").getAttribute("aria-invalid"), "true");
  await cell(p, "component", 0, "quantity").click(); await cell(p, "component", 2, "quantity").click({ modifiers: ["Shift"] }); await p.keyboard.press("Delete"); assert.equal(await cell(p, "component", 1, "quantity").inputValue(), "");
  await p.evaluate(() => navigator.clipboard.writeText("7")); await p.keyboard.press("Control+v"); assert.deepEqual((await state(p)).components.slice(0, 3).map((r) => r.quantity), [7, 7, 7], "one value fills the selection");
});
test("arrow keys move between cells", async (p) => {
  await sample(p); await cell(p, "component", 0, "name").focus(); await p.keyboard.press("ArrowDown"); await p.keyboard.press("End"); await p.keyboard.press("ArrowRight");
  assert.equal(await p.evaluate(() => document.activeElement.id), "component-sample-component-short-end-profile");
  await p.keyboard.press("Shift+Enter"); assert.match(await p.evaluate(() => document.activeElement.id), /name$/);
});
test("material suggestions and mismatch warning", async (p) => {
  await sample(p); const c = cell(p, "component", 0, "profile");
  await c.click(); assert.equal(await p.locator(".listbox [role=option]").count(), 2); await c.fill("4x4"); assert.equal(await p.locator(".listbox [role=option]").count(), 1);
  await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter"); assert.equal(await c.inputValue(), "Cedar 4x4");
  await c.fill("Oak"); await c.press("Tab"); assert.match(await p.textContent("#grid-component tbody tr:first-child .is-warning"), /Not in your stock/);
  assert.match(await answer(p), /4 parts didn't fit/); await plan(p); assert.match(await p.textContent("#plan .banner-critical"), /No board in your stock has the material “Oak”/);
});
test("colours and markers carry to the plan", async (p) => {
  await sample(p);
  await p.locator("#grid-component [data-do=color]").first().click(); await p.locator("dialog [data-swatch]").nth(8).click(); await wait(p, 100); const a = (await state(p)).components[0].colorHsl; assert.equal(a.h, 244);
  await p.locator("#grid-component [data-do=color]").first().click(); await p.locator("#own-colour").fill("#ff0000"); await press(p, "dialog .btn-primary"); assert.equal((await state(p)).components[0].colorHsl.h, 0);
  await p.locator("#grid-stock [data-do=marker]").first().click(); assert.equal(await p.locator("[data-marker]").count(), 18); await p.locator("#own-marker").fill("AB"); await press(p, "dialog .btn-primary");
  await answer(p); await plan(p);
  assert.match(await p.locator(".bar .piece", { hasText: "Long side" }).first().getAttribute("style"), /hsl\(0 95% 50%\)/); assert.match(await p.textContent("#plan .table"), /AB/);
});
test("paste a list, with header, commas, no material, bad lines", async (p) => {
  await sample(p); await p.click("[data-paste-list=component]");
  await p.locator("dialog .btn-primary").click(); assert.match(await p.textContent("#list-preview"), /No parts found/);
  await p.fill("#list-text", "Name\tProfile\tLength\tQuantity\nRail\tCedar 2x6\t24 1/2\t2\nPeg,3,10\nnope\nLong, Cedar 2x6, 1,220mm, 1"); assert.match(await p.textContent("#list-preview"), /3 parts ready to add.*Can't read line 4/s);
  await press(p, "dialog .btn-primary"); const s = await state(p); assert.deepEqual(s.components.slice(3).map((r) => [r.name, r.profile, Math.round(r.length * 10) / 10, r.quantity]), [["Rail", "Cedar 2x6", 24.5, 2], ["Peg", "", 3, 10], ["Long", "Cedar 2x6", 48, 1]]);
});
test("when to use, price symbol, kerf unit, notes", async (p) => {
  await sample(p);
  await p.click("[data-extra=stock]"); await cell(p, "stock", 0, "stockPreference").selectOption("offcut"); assert.equal((await state(p)).stock[0].stockPreference, "offcut");
  await p.selectOption("#price", "£"); assert.match(await answer(p), /£109\.00/);
  await p.selectOption("#kerfUnit", "mm"); assert.equal(await p.inputValue("#kerf"), "3.175"); await p.selectOption("#kerfUnit", "in"); assert.equal(await p.inputValue("#kerf"), "1/8");
  await p.fill("#kerf", "x"); await p.press("#kerf", "Tab"); assert.equal(await p.getAttribute("#kerf", "aria-invalid"), "true"); await p.click("#answer-go"); assert.equal(await p.evaluate(() => document.activeElement.id), "kerf");
  await p.fill("#kerf", "0"); await p.press("#kerf", "Tab"); await p.fill("#headNotes", "Top note"); await p.fill("#footNotes", "End note"); await p.press("#footNotes", "Tab");
  await answer(p); await plan(p); const t = await p.textContent("#plan"); assert.match(t, /Top note/); assert.match(t, /End note/);
});
test("units convert lists and plan in place; undo brings them back", async (p) => {
  await sample(p); await plan(p); const before = await p.locator("#plan .card").count();
  await p.selectOption("#units", "mm"); assert.match(await p.textContent("#plan .table"), /2,438\.4\s*mm/); assert.equal(await p.locator("#plan .card").count(), before);
  await p.keyboard.press("Control+z"); assert.equal(await p.inputValue("#units"), "in"); await p.waitForSelector("#plan .stats"); assert.match(await p.textContent("#plan .table"), /96\s*in/);
  await p.click("[data-view=lists]"); await p.selectOption("#fractions", "no"); await type(p, "component", 0, "length", "24 1/2"); assert.equal(await cell(p, "component", 0, "length").inputValue(), "24.5");
});
test("board plan answers: buy, cut, left over, cost, didn't fit", async (p) => {
  await load(p, lin([{ name: "Pine", profile: "2x4", length: 96, cost: 4, quantity: 2 }, { name: "Spare", profile: "2x4", length: 40, quantity: 3 }], [{ name: "Leg", profile: "2x4", length: 30, quantity: 6 }, { name: "Beam", profile: "2x4", length: 120, quantity: 1 }, { name: "No qty", profile: "2x4", length: 10, quantity: "" }]));
  await answer(p); await plan(p); const t = await p.textContent("#plan");
  assert.match(t, /1 part didn't fit/); assert.match(t, /longer than your longest matching board \(96/); assert.match(t, /No qty is left out/); assert.match(t, /What to buy/); assert.match(t, /Left over/); assert.match(t, /How this plan was chosen/);
  for (const s of await p.locator("#plan .more > details > summary").all()) await s.click();
  assert.match(await p.textContent("#plan"), /came out best of 27 plans/); assert.match(await p.textContent("#plan"), /Lost to the saw/);
});
test("out of stock, and nothing at all fits", async (p) => {
  await load(p, lin([{ name: "Pine", profile: "2x4", length: 96, quantity: 1 }], [{ name: "Leg", profile: "2x4", length: 90, quantity: 3 }])); await answer(p); await plan(p); assert.match(await p.textContent("#plan"), /run out of matching boards/);
  await load(p, lin([{ name: "Pine", profile: "2x4", length: 20, quantity: 1 }], [{ name: "Leg", profile: "2x4", length: 90, quantity: 3 }])); await p.waitForSelector("#plan .banner-critical"); assert.match(await p.textContent("#plan"), /3 parts didn't fit/);
});
test("a very big list stops, asks, shows progress and can be cancelled", async (p) => {
  await load(p, lin([{ name: "Long", profile: "", length: 240, quantity: "" }], [{ name: "Small", profile: "", length: 7.3, quantity: 60 }, { name: "Odd", profile: "", length: 5.1, quantity: 40 }]));
  await p.waitForFunction(() => /big list/.test(document.querySelector("#answer-line").textContent), null, { timeout: 6000 });
  await p.click("#answer-go"); await p.waitForSelector("[data-cancel]"); await p.click("[data-cancel]"); assert.match(await p.textContent("#notice"), /Cancelled/); assert.match(await p.textContent("#plan"), /big list/);
});

// ---------- projects ----------
test("save, rename, open, delete, replace, new", async (p) => {
  await sample(p); await menu(p, "#more", "Save as"); await p.fill("#save-name", "Bed one"); await p.locator("dialog .btn-primary").click();
  await p.waitForFunction(() => document.querySelector("#save-state").textContent === "Saved");
  await type(p, "component", 0, "name", "Changed"); assert.equal(await p.textContent("#save-state"), "Changes not saved"); await p.keyboard.press("Control+s"); await wait(p); assert.equal(await p.textContent("#save-state"), "Saved");
  await menu(p, "#more", "Save as"); await p.fill("#save-name", "raised garden bed"); await p.locator("dialog .btn-primary").click(); await p.getByText("Replace saved project?").waitFor(); await p.locator("dialog").getByRole("button", { name: "Cancel" }).click();
  await p.click("#new"); assert.equal(await rows(p, "stock"), 0); assert.equal(await p.textContent("#project-name"), "Untitled project");
  await p.click("#open"); assert.equal(await p.locator(".project-list li").count(), 2);
  await menu(p, "[aria-label='More actions for Bed one']", "Rename"); await p.fill("#new-name", "Raised garden bed"); await p.locator("dialog").last().locator(".btn-primary").click(); assert.match(await p.textContent("#new-name-error"), /Another project/);
  await p.fill("#new-name", "Bed two"); await p.locator("dialog").last().locator(".btn-primary").click(); await p.getByText("Bed two").waitFor();
  await p.locator(".project-open", { hasText: "Bed two" }).click(); await wait(p, 100); assert.equal(await p.textContent("#project-name"), "Bed two"); assert.equal(await p.textContent("#save-state"), "Saved"); assert.equal(await cell(p, "component", 0, "name").inputValue(), "Changed");
  await p.click("#open"); await menu(p, "[aria-label='More actions for Bed two']", "Delete"); await p.locator("dialog").last().locator(".btn-danger").click(); await wait(p, 100); assert.equal(await p.locator(".project-list li").count(), 1);
});
test("unsaved work is protected", async (p) => {
  await sample(p); await type(p, "component", 0, "name", "X"); await p.click("#new"); await p.getByText("Start a new project?").waitFor(); await p.keyboard.press("Escape"); assert.equal(await rows(p, "component"), 3);
});
test("work comes back after closing the page", async (p) => { await sample(p); await type(p, "component", 0, "name", "Kept"); await p.reload(); assert.equal(await cell(p, "component", 0, "name").inputValue(), "Kept"); });
test("export and import a file; bad file", async (p) => {
  await sample(p); const [d] = await Promise.all([p.waitForEvent("download"), menu(p, "#more", "Export this project")]); assert.match(d.suggestedFilename(), /Raised garden bed\.cutstack\.json/); const file = await d.path();
  await p.setInputFiles("#file", file); await p.getByText("Imported “Raised garden bed (2)”").waitFor(); assert.equal(await rows(p, "component"), 3);
  await p.setInputFiles("#file", { name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") }); await p.getByText("no CutStack projects").waitFor(); assert.equal(await rows(p, "component"), 3);
  const [all] = await Promise.all([p.waitForEvent("download"), menu(p, "#more", "Export all")]); assert.equal(JSON.parse(fs.readFileSync(await all.path(), "utf8")).projects.length, 2);
});

// ---------- sheets ----------
test("sheet plan: steps, sizes, reasons, buy list, positions", async (p) => {
  await load(p, bookcase); assert.match(await answer(p), /2 sheets · \$159\.98 · 1 part didn't fit/); await plan(p); const t = (await p.textContent("#plan")).replace(/\u00a0/g, " ");
  assert.match(t, /too big for your sheets/); assert.match(t, /First trim 1\/4 in/); assert.match(t, /Cut across the 47 1\/2 × 95 1\/2 piece, 72 in from the top/);
  await p.getByText("Where every part sits").first().click(); assert.equal(await p.locator("[aria-label='Where every part sits'] tbody tr").count(), 11);
});
test("sheet settings: turning, goal, trim, kerf, grain, hint", async (p) => {
  await load(p, bookcase);
  await p.uncheck("#turning"); await p.selectOption("#goal", "minimize-sheets"); await p.fill("#flatTrim", "0"); await p.press("#flatTrim", "Tab"); await p.selectOption("#flatKerfUnit", "mm");
  const s = (await state(p)).flat.settings; assert.deepEqual([s.allowRotation, s.optimizationGoal, s.trimMargin, s.kerf, s.kerfUnit], [false, "minimize-sheets", "0", "3.175", "mm"]);
  await p.click("[data-extra=flatPart]"); await cell(p, "flatPart", 0, "grain").selectOption("fixed"); await cell(p, "flatPart", 1, "rotate").uncheck(); await p.click("[data-extra=flatSheet]"); await cell(p, "flatSheet", 0, "stockPreference").selectOption("use-first");
  const f = (await state(p)).flat; assert.deepEqual([f.partRows[0].grain, f.partRows[1].rotate, f.sheetRows[0].stockPreference], ["fixed", false, "use-first"]); await answer(p); await plan(p); assert.equal(await p.locator("#plan .cuts .label", { hasText: "Turned" }).count(), 0);
});
test("sheet problems block the plan and say where", async (p) => {
  const d = JSON.parse(JSON.stringify(bookcase)); d.flat.partRows[0].profile = "Oak"; d.flat.partRows[1].width = ""; await load(p, d); await p.click("[data-view=plan]"); const t = await p.textContent("#plan"); assert.match(t, /2 things to fix/); assert.match(t, /no sheet has the material "Oak"/);
  await p.getByRole("button", { name: "Shelf: add a width." }).click(); assert.equal(await p.evaluate(() => document.activeElement.dataset.col), "width");
});
test("labels: every layer, one sheet on its own, reset, kept", async (p) => {
  await load(p, bookcase); await answer(p); await plan(p);
  await p.click("[data-labels]"); assert.equal(await p.locator("[data-layer]").count(), 12);
  for (const k of ["rotationLabels", "stackDimensions", "repeatSummaries", "gridBackground"]) await p.check(`[data-layer=${k}]`);
  for (const k of ["stockDimensions", "partIds", "partNames", "partDimensions", "kerfLines", "cutOrderNumbers", "wasteLabels", "leaderCallouts"]) await p.uncheck(`[data-layer=${k}]`);
  await p.locator("dialog .btn-primary").click();
  for (const gone of [".dim-w", ".rect b", ".on-name", ".on-size", ".cut-lines line", ".cut-no", ".callouts"]) assert.equal(await p.locator(`#plan ${gone}`).count(), 0, gone);
  for (const there of [".on-turn", ".run", ".grid-lines"]) assert.ok(await p.locator(`#plan ${there}`).count() > 0, there); assert.match(await p.textContent("#plan"), /Repeat cuts/);
  await p.locator("[data-sheet-labels]").first().click(); await p.selectOption("[data-own=partNames]", "on"); await p.locator("dialog .btn-primary").click(); assert.ok(await p.locator("#plan .card").nth(0).locator(".on-name").count() > 0); assert.equal(await p.locator("#plan .card").nth(1).locator(".on-name").count(), 0);
  await p.reload(); await p.waitForSelector("#plan .on-name"); await p.click("[data-labels]"); await p.locator("dialog").getByRole("button", { name: "Reset" }).click(); await p.waitForSelector("#plan .cut-no"); assert.deepEqual((await state(p)).flat.documentation.sheetOverrides, {});
});
test("paste a list of sheet parts; common row actions on sheets", async (p) => {
  await load(p, bookcase); await p.click("[data-paste-list=flatPart]"); await p.fill("#list-text", "Door\tBirch\t10\t20\t2\nLid\t5\t6\t1"); await press(p, "dialog .btn-primary"); assert.equal(await rows(p, "flatPart"), 7); const s = await state(p); assert.deepEqual([s.flat.partRows[6].width, s.flat.partRows[6].height], [5, 6]);
  await p.locator("#grid-flatSheet [data-do=lock]").first().click(); assert.equal((await state(p)).flat.sheetRows[0].locked, true); await cell(p, "flatPart", 0, "name").focus(); await p.keyboard.press("Alt+ArrowDown"); assert.equal((await state(p)).flat.partRows[1].name, "Side");
});

// ---------- framing ----------
test("wall framing to parts and back", async (p) => {
  await p.click("[data-mode=framing]"); await p.getByText("Add a board first").waitFor(); await p.click("#lists [data-mode=linear]"); await p.click("[data-lengths]"); await p.locator(".menu [role=menuitem]").nth(2).click(); await type(p, "stock", 0, "profile", "2x4"); await type(p, "stock", 0, "length", "94");
  await p.click("#modes [data-mode=framing]"); await cell(p, "framingSection", 0, "stockId").selectOption({ index: 1 }); await wait(p, 100);
  let t = await p.textContent("#framing"); assert.match(t, /Stud length/); assert.match(t, /Splice studs at/);
  await p.click("[data-add=framingSection]"); await p.keyboard.type("North"); await type(p, "framingSection", 1, "length", "10ft"); await type(p, "framingSection", 1, "endStudsPerEnd", "2");
  await p.fill("#wallHeight", "8ft"); await p.press("#wallHeight", "Tab"); await p.selectOption("#studSpacing", "24"); await p.fill("#topPlateCount", "1"); await p.press("#topPlateCount", "Tab"); await p.fill("#bottomPlateCount", "99"); await p.press("#bottomPlateCount", "Tab"); assert.equal(await p.getAttribute("#bottomPlateCount", "aria-invalid"), "true"); await p.fill("#bottomPlateCount", "1"); await p.press("#bottomPlateCount", "Tab"); await p.uncheck("#addSpliceSupport"); await wait(p, 100);
  t = (await p.textContent("#framing")).replace(/\u00a0/g, " "); assert.match(t, /93 in/); assert.match(t, /North/); assert.doesNotMatch(t, /Splice studs at/);
  await p.click("[data-add-framing]"); const n = (await state(p)).components.length; assert.ok(n > 4); await p.click("[data-add-framing]"); assert.equal((await state(p)).components.length, n, "replaced, not doubled");
  await p.uncheck("#replaceGenerated"); await p.click("[data-add-framing]"); assert.equal((await state(p)).components.length, 2 * n); await p.click("#notice [data-act]"); assert.match(await answer(p), /boards/);
});

// ---------- output, help, theme ----------
test("copy as text, fraction chart, column help", async (p) => {
  await sample(p); await menu(p, "[data-section=stock]", "What goes in each column"); await p.getByText("Leave it blank if you can buy").waitFor(); await p.keyboard.press("Escape");
  await plan(p); await p.click("[data-copy]"); const t = (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, ""); assert.match(t, /WHAT TO BUY\n- 6 x Cedar 2x6, 96 in, \$87\.00/); assert.match(t, /Boards 3–6: Cedar 2x6, 96 in \(cut 4 the same way\)\n {2}- 1 x #1 Long side board, 72 in\n {2}Left over: 23 7\/8 in/);
  await p.click("[data-fractions]"); await p.getByRole("rowheader", { name: "3/32" }).waitFor();
  await load(p, bookcase); await p.waitForSelector("#plan .stats"); await p.click("[data-copy]"); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /1\. Cut across the 47 1\/2 × 95 1\/2 piece/);
});
const pdfPages = async (p) => ((await p.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
test("print preview: page count, paper size, ink, Escape", async (p) => {
  await sample(p); await plan(p); await p.evaluate(() => { window.print = () => { window.printed = document.querySelectorAll(".p-page").length; }; }); await menu(p, "#more", "Dark");
  await p.click("[data-print]");
  assert.equal(await p.getAttribute("html", "data-color-mode"), "light"); assert.equal(await p.isVisible(".top"), false); assert.equal(await p.textContent("#paper-count"), "1 page");
  await p.getByRole("button", { name: "A4" }).or(p.locator("#paper-options").getByText("A4")).first().click(); assert.match(await p.getAttribute(".p-page", "style"), /width:210mm/);
  await p.locator("#paper-options").getByText("Black and white").click(); assert.equal(await p.locator(".p-doc.is-grey").count(), 1);
  await p.click("#paper-print"); assert.equal(await p.evaluate(() => window.printed), 1);
  await p.keyboard.press("Escape"); assert.equal(await p.getAttribute("html", "data-color-mode"), "dark"); assert.equal(await p.locator(".p-page").count(), 0); assert.ok(await p.evaluate(() => document.activeElement.matches("[data-print]")));
  await p.click("[data-print]"); assert.match(await p.getAttribute(".p-page", "style"), /width:210mm/); assert.equal(await p.locator(".p-doc.is-grey").count(), 1); await p.click("#paper-close");
});
test("printed pages: every part once in the key, nothing cut off, page count true", async (p) => {
  const many = { ...bookcase, flat: { ...bookcase.flat, sheetRows: [{ ...bookcase.flat.sheetRows[0], quantity: 9 }], partRows: [["Side", 23.25, 30.5, 9], ["Rail", 4, 28.5, 12], ["Door", 14.875, 29.875, 8], ["Tiny", 3, 3, 40]].map(([name, width, height, quantity], i) => ({ id: `q${i}`, name, profile: "Birch", width, height, quantity })) } };
  for (const data of [bookcase, many]) { // the app reopens on the view it was left on
    await load(p, data); await plan(p); await wait(p, 300); await p.click("[data-print]");
    const r = await p.evaluate(() => {
      const pages = [...document.querySelectorAll(".p-page")];
      const out = pages.filter((g) => { const b = g.getBoundingClientRect(); return [...g.querySelectorAll("*")].some((e) => { const q = e.getBoundingClientRect(); return q.width && (q.right > b.right + 1 || q.bottom > b.bottom + 1); }); }).length;
      const rows = [...document.querySelectorAll(".p-steps tr")].map((t) => t.getBoundingClientRect()), draws = [...document.querySelectorAll(".d-box")].map((t) => t.getBoundingClientRect());
      const hit = rows.some((a) => draws.some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom > b.top + 1));
      return { count: pages.length, said: document.querySelector("#paper-count").textContent, out, hit, keys: document.querySelectorAll(".p-list .part-tag").length };
    });
    assert.equal(r.out, 0, "past the page edge"); assert.equal(r.hit, false, "steps over a drawing"); assert.equal(parseInt(r.said, 10), r.count); assert.equal(r.keys, data === many ? 4 : 4);
    assert.equal(await pdfPages(p), r.count); await p.click("#paper-close");
    assert.equal(await pdfPages(p), r.count, "Ctrl+P prints the same pages");
  }
});
test("printing when nothing fits says so, without empty numbers", async (p) => {
  await load(p, lin([{ name: "2x4", profile: "x", length: 96, quantity: "" }], [{ name: "Beam", profile: "x", length: 120, quantity: 3 }])); await answer(p); await p.click("[data-view=plan]"); await p.click("[data-print]");
  const t = await p.textContent(".p-page"); assert.match(t, /3 parts didn't fit/); assert.doesNotMatch(t, /NaN|undefined|0 boards/);
});
test("printed sheet has the logo on every page and a heading for each section and kind of board", async (p) => {
  const many = Array.from({ length: 60 }, (_, i) => ({ name: `P${i}`, profile: i < 50 ? "x" : "y", length: 50 + i / 2, quantity: 1 }));
  await load(p, lin([{ name: "2x4", profile: "x", length: 96, quantity: "" }, { name: "2x6", profile: "y", length: 120, quantity: "" }], many)); await wait(p, 500); await plan(p); await p.click("[data-print]");
  const r = await p.evaluate(() => [...document.querySelectorAll(".p-page")].map((g) => ({ logo: g.querySelectorAll(".p-logo").length, h2: [...g.querySelectorAll("h2")].map((x) => x.textContent), first: g.querySelector(".p-block").textContent, kinds: [...g.querySelectorAll(".p-kind")].map((x) => x.textContent) })));
  assert.ok(r.length > 1); assert.ok(r.every((x) => x.logo === 1)); assert.deepEqual(r[0].h2.slice(0, 3), ["Buy", "Parts", "Cut"]);
  assert.match(r[1].first, /continued/, "a page that starts in the middle of a kind names it again"); assert.equal(new Set(r.flatMap((x) => x.kinds).filter((k) => !/continued/.test(k))).size, 2);
});
test("the job list on paper makes exactly the parts in the plan", async (p) => {
  await load(p, bookcase); await ready(p); await plan(p); await p.click("[data-print]");
  const r = await p.evaluate(() => [...document.querySelectorAll(".p-sheet")].map((s) => {
    const sum = {}; let block = [];
    s.querySelectorAll(".p-steps tbody tr").forEach((t) => {
      const again = t.querySelector(".p-again");
      if (again) { const [from, to] = again.querySelector("b").textContent.split("–").map(Number), n = /once/.test(again.textContent) ? 1 : Number(again.textContent.match(/, (\d+) more/)[1]); block.filter((b) => b.n >= from && b.n <= to).forEach((b) => b.gives.forEach(([k, c]) => { sum[k] += c * n; })); return; }
      const gives = [...t.querySelectorAll(".p-gives")].map((g) => [g.querySelector(".part-tag").textContent.trim(), Number((g.textContent.match(/^(\d+) × /) || [0, 1])[1])]);
      block.push({ n: Number(t.querySelector(".p-no").textContent), gives }); gives.forEach(([k, c]) => { sum[k] = (sum[k] || 0) + c; });
    });
    return { sum, drawn: s.querySelectorAll(".d-rect:not(.is-rest)").length };
  }));
  r.forEach((x) => assert.equal(Object.values(x.sum).reduce((a, b) => a + b, 0), x.drawn));
});
test("theme is remembered and set before drawing", async (p) => { await menu(p, "#more", "Dark"); await p.goto(`${URL_}privacy.html`); assert.equal(await p.getAttribute("html", "data-color-mode"), "dark"); });
test("other pages open, and lead back", async (p) => {
  for (const s of ["how-it-works", "changelog", "privacy", "support", "thanks"]) { await p.goto(`${URL_}${s}.html`); assert.equal(await p.locator("h1").count(), 1); await p.getByRole("link", { name: "Back to CutStack" }).first().click(); await p.waitForSelector("#answer"); }
  await p.goto(`${URL_}support.html`); assert.equal(await p.textContent("#tips"), "", "no tip section until there are links");
});
test("install button shows when the browser offers it", async (p) => { await p.evaluate(() => { const e = new Event("beforeinstallprompt"); e.prompt = () => { window.asked = true; }; e.userChoice = Promise.resolve(); dispatchEvent(e); }); await p.click("#install"); assert.equal(await p.evaluate(() => window.asked), true); });
test("offline after one visit, and other sites' caches are left alone", async (p, c) => {
  await p.evaluate(async () => { await caches.open("better-words-v1"); await caches.open("cutstack-old"); await navigator.serviceWorker.ready; });
  await p.waitForFunction(async () => { const k = await caches.keys(); return k.includes("better-words-v1") && !k.includes("cutstack-old"); });
  await c.setOffline(true); await p.goto(`${URL_}?mode=flat`); assert.equal(await p.getAttribute("[data-mode=flat]", "aria-current"), "page"); await p.goto(URL_); await sample(p); await plan(p);
  assert.ok(await p.evaluate(() => document.fonts.ready.then(() => document.fonts.check("14px 'Mona Sans VF'")))); await p.goto(`${URL_}how-it-works.html`); assert.match(await p.textContent("h1"), /How it works/); await p.goto(`${URL_}index.html`); await p.waitForSelector("#plan .stats");
}, { sw: true });
test("nothing is loaded from anywhere else", async (p, c) => { const out = []; p.on("request", (r) => { if (!r.url().startsWith(new URL(URL_).origin) && !r.url().startsWith("blob:")) out.push(r.url()); }); await p.reload(); await sample(p); await plan(p); for (const s of ["how-it-works", "support"]) await p.goto(`${URL_}${s}.html`); assert.deepEqual(out, []); });

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const list = tests.filter((t) => !only || t.name.includes(only)); let failed = 0;
  const one = async ({ name, fn, options }) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: options.sw ? "allow" : "block", acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] }), p = await c.newPage(), errors = [];
    p.setDefaultTimeout(6000); p.on("pageerror", (e) => errors.push(e.stack));
    try { await p.goto(URL_); await fn(p, c); assert.deepEqual(errors, []); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.stack).split("\n").slice(0, 9).join("\n     ")}`); }
    await c.close();
  };
  // Clipboard tests share the computer's clipboard, so they run one after another.
  const shared = list.filter((t) => /clipboard/.test(t.fn.toString())), rest = list.filter((t) => !shared.includes(t));
  const queue = rest.slice(); await Promise.all([...Array(4)].map(async () => { while (queue.length) await one(queue.shift()); })); for (const t of shared) await one(t);
  console.log(`${list.length - failed} of ${list.length} passed`); await browser.close(); process.exitCode = failed ? 1 : 0;
})();
