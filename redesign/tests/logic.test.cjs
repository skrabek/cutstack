/* Run with: node --test redesign/tests/logic.test.cjs   (needs only Node) */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const site = path.join(__dirname, "..", "site");
const old = path.join(__dirname, "..", "..");

const memory = {};
globalThis.localStorage = { getItem: (k) => (k in memory ? memory[k] : null), setItem: (k, v) => { memory[k] = String(v); }, removeItem: (k) => { delete memory[k]; } };
const CS = require(path.join(site, "js/core.js"));
["model", "plan", "framing"].forEach((f) => require(path.join(site, `js/${f}.js`)));
const S = CS.state;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m || ""} ${a} != ${b}`);

// The old app's own code, lifted out of app.js, so parity is checked against the real thing.
const oldApp = fs.readFileSync(path.join(old, "app.js"), "utf8");
function lift(names, params = "") {
  const parts = names.map((name) => {
    const at = oldApp.search(new RegExp(`^(?:async )?(?:function|class) ${name}\\b`, "m"));
    assert.ok(at >= 0, name);
    return oldApp.slice(at, oldApp.indexOf("\n}\n", at) + 2);
  });
  return Function(...params.split(",").filter(Boolean), `${parts.join("\n")}; return { ${names.join(",")} };`);
}
const els = { units: { value: "in" }, kerf: { value: "1/8" }, kerfUnit: { value: "in" } };
const oldParse = lift(["parseLength", "LengthFormulaParser", "normalizeLengthFormula", "convertUnits", "parseNumberOrFraction"], "els")(els);

test("anything the old app could read gives the same length", () => {
  const inputs = ["24", "24.5", ".5", "1/2", "24 1/2", "24+1/2", "24+1/2in", "8ft", "8'", "8' + 6\"", "96\"", "=3*(24+1/2)", "12*10", "1000mm", "2.4m", "30 cm", "(1+2)*3", "10-2", "1/2in", "3/4 in", "24 1/2", "1ft - 1/8in", "2*24 1/2", "48/2", "", "abc", "5/0", "-4", "1+", "12 13", "3*8ft", "10mm*2", "7 3/16", "1/2+1/4", "0"];
  const changed = [];
  for (const unit of ["in", "ft", "mm", "cm", "m"]) {
    els.units.value = unit;
    for (const text of inputs) {
      const was = oldParse.parseLength(text), now = CS.parseLength(text, unit);
      if (Number.isNaN(was) && Number.isNaN(now)) continue;
      if (Math.abs(was - now) > 1e-9 || Number.isNaN(was) !== Number.isNaN(now)) changed.push([unit, text, was, now]);
    }
  }
  // Typing inches as a fraction in a project measured in something else: the old app read "1/2in" in a
  // mm project as 1 divided by 2 inches (0.0197). Half an inch is the only sensible reading.
  const fixed = new Set(["1/2in", "3/4 in", "24+1/2in", "1ft - 1/8in"]);
  assert.deepEqual(changed.filter(([unit, text]) => unit === "in" || !fixed.has(text)), []);
});

test("new ways to type a length", () => {
  near(CS.parseLength("8' 6\"", "in"), 102);
  near(CS.parseLength("8ft 6in", "in"), 102);
  near(CS.parseLength("8’ 6 1/2”", "in"), 102.5);
  near(CS.parseLength("1,220", "mm"), 1220);
  near(CS.parseLength("1,220.5", "mm"), 1220.5);
  near(CS.parseLength("24 1/2in", "mm"), 622.3);
  near(CS.parseLength("1/2in", "mm"), 12.7);
  near(CS.parseLength("2 × 12", "in"), 24);
  ["", "x", "1/0", "-3", "12 13", "8' 6\" 2"].forEach((t) => assert.ok(Number.isNaN(CS.parseLength(t, "in")), t));
  ["1/8", "0", "3/32", "1 1/8", "3mm", "3.2", "x", "", "1/0"].forEach((t) => assert.deepEqual(CS.parseFraction(t), oldParse.parseNumberOrFraction(t), t));
});

test("lengths show as fractions only when exact, and read back the same", () => {
  assert.equal(CS.length(92.625, "in"), "92\u00a05/8");
  assert.equal(CS.length(0.5, "in"), "1/2");
  assert.equal(CS.length(33.333, "in"), "33.333");
  assert.equal(CS.length(92.625, "in", { fractions: false }), "92.625");
  assert.equal(CS.lengthForInput(1220.5, "mm"), "1220.5");
  assert.equal(CS.lengthForInput(1200.25, "in"), "1200 1/4");
  for (let i = 1; i < 6400; i += 7) near(CS.parseLength(CS.lengthForInput(i / 64, "in"), "in"), i / 64);
});

test("text on a colour chip always has 4.5:1 contrast", () => {
  for (let h = 0; h < 360; h += 7) for (const s of [30, 72, 95]) for (const l of [25, 40, 58, 80]) {
    const hex = CS.colorHex({ h, s, l }), ink = CS.inkOn({ h, s, l });
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    assert.ok((ink === "#fff" ? 1.05 / (y + 0.05) : (y + 0.05) / 0.05) >= 4.5, `${h} ${s} ${l}`);
  }
});

// ---------- projects from the old app ----------

const v1 = { projectName: "Old one", units: "mm", priceSymbol: "£", kerf: "3mm", stock: [{ id: "a", icon: "x", emoji: "ðŸªµ", name: "Pine", profile: "2x4", length: 2400, cost: 4, quantity: "", usageOrder: 2 }, { id: "b", name: "Short", profile: "2x4", length: 1200, quantity: 1, usageOrder: 1, stockType: "awkward" }], components: [{ id: "c", name: "Leg", profile: "2x4", length: 700, quantity: 4, colorHsl: { h: 400, s: 10, l: 58 } }] };

test("first-format projects open, with broken emoji repaired", () => {
  CS.setProject(v1);
  assert.deepEqual([S.projectName, S.units, S.priceSymbol, S.kerf, S.kerfUnit, S.mode], ["Old one", "mm", "£", "3", "mm", "linear"]);
  assert.deepEqual(S.stock.map((r) => r.id), ["b", "a"]);
  assert.equal(S.stock[1].emoji, "🪵");
  assert.equal(S.stock[0].stockPreference, "offcut");
  assert.deepEqual(S.components[0].colorHsl, { h: 359, s: 30, l: 58 });
});

test("a project survives save, export, import and undo", () => {
  Object.keys(memory).forEach((k) => delete memory[k]);
  CS.setProject(CS.sampleProject().data);
  S.projectName = "Bed";
  CS.saveAs("Bed");
  assert.ok(CS.isSaved());
  S.kerf = "3/32";
  assert.ok(!CS.isSaved());
  const text = CS.exportFile(CS.savedProjects());
  const [read] = CS.readProjectFile(text);
  assert.equal(read.name, "Bed");
  assert.deepEqual(read.data.components, CS.sampleProject().data.components);
  assert.equal(CS.addImported([read])[0].name, "Bed (2)");
  CS.history.clear();
  CS.history.push("units");
  CS.convertProject("mm");
  near(S.stock[0].length, 2438.4);
  assert.equal(CS.history.undo(), "units");
  assert.equal(S.units, "in");
  near(S.stock[0].length, 96);
  assert.equal(CS.history.redo(), "units");
  assert.equal(S.units, "mm");
});

test("old browser storage can be imported in every shape", () => {
  const saved = JSON.stringify([{ id: "1", name: "Deck", updatedAt: "2026-05-01T00:00:00Z", data: v1 }]);
  assert.equal(CS.readProjectFile(saved)[0].name, "Deck");
  assert.equal(CS.readProjectFile(JSON.stringify(saved))[0].name, "Deck");
  assert.equal(CS.readProjectFile(JSON.stringify(v1))[0].name, "Old one");
  const dump = CS.readProjectFile(JSON.stringify({ "cutlist-pwa-saved-projects-v1": saved, "cutlist-pwa-project-v1": JSON.stringify({ ...v1, projectName: "" }) }));
  assert.deepEqual(dump.map((p) => p.name), ["Deck", "Last open project"]);
  ["", "{}", "[]", "nope", "4", "null"].forEach((t) => assert.deepEqual(CS.readProjectFile(t), [], t));
});

test("what the new app saves, the old app's reader accepts", () => {
  CS.setProject(v1);
  const saved = JSON.parse(JSON.stringify(CS.getProject()));
  assert.equal(saved.version, 2);
  ["mode", "projectName", "units", "priceSymbol", "linear", "flat", "framing", "stock", "components", "kerf", "kerfUnit", "headNotes", "footNotes"].forEach((k) => assert.ok(k in saved, k));
  ["stockRows", "componentRows", "settings"].forEach((k) => assert.ok(k in saved.linear, k));
  ["sheetRows", "partRows", "settings", "documentation"].forEach((k) => assert.ok(k in saved.flat, k));
});

// ---------- optimizers ----------

test("the optimizer files are the old ones, byte for byte", () => {
  ["optimizer-worker.js", "flat-stock-worker.js"].forEach((f) => assert.ok(fs.readFileSync(path.join(old, f)).equals(fs.readFileSync(path.join(site, f))), f));
});

const linear = require(path.join(site, "optimizer-worker.js")).optimizeCutlist;
const flat = require(path.join(site, "flat-stock-worker.js")).optimizeFlatStock;
const oldLinear = require(path.join(old, "optimizer-worker.js")).optimizeCutlist;
const oldFlat = require(path.join(old, "flat-stock-worker.js")).optimizeFlatStock;
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const pick = (list) => list[rnd(list.length)];
const attempt = (fn) => { try { return fn(); } catch (e) { return { successful: false, reason: e.message }; } };
const plain = (v) => JSON.parse(JSON.stringify(v));

function randomLinear() {
  return {
    version: 2, mode: "linear", units: pick(["in", "mm"]), priceSymbol: "$", flat: {},
    linear: {
      settings: { kerf: pick(["1/8", "0", "3", "3/32"]), kerfUnit: pick(["in", "mm"]) },
      stockRows: Array.from({ length: 1 + rnd(3) }, (_, i) => ({ id: `s${i}`, name: `S${i}`, profile: pick(["2x4", "2X4 ", "1x6"]), length: pick([48, 72, 92.625, 96, 120]), cost: pick(["", 3.5, 8]), quantity: pick(["", 0, 1, 2, 6]), stockPreference: pick(["auto", "auto", "use-first", "offcut", "full-sheet", "use-last"]), usageOrder: i + 1 })),
      componentRows: Array.from({ length: 1 + rnd(4) }, (_, i) => ({ id: `c${i}`, name: `C${i}`, profile: pick(["2x4", "1x6"]), length: pick([12, 14.5, 22.25, 36, 47, 100]), quantity: 1 + rnd(3) })),
    },
  };
}
const oldKerf = lift(["parseKerfLength", "parseNumberOrFraction", "convertUnits"], "els");
test("150 random board projects: same input to the optimizer, same plan, and the plan adds up", () => {
  let solved = 0;
  for (let i = 0; i < 150; i++) {
    const project = randomLinear();
    els.units.value = project.units; els.kerf.value = project.linear.settings.kerf; els.kerfUnit.value = project.linear.settings.kerfUnit;
    const was = attempt(() => oldLinear(project.linear.stockRows, project.linear.componentRows, oldKerf(els).parseKerfLength()));
    CS.setProject(plain(project));
    const { payload } = CS.checkLinear(S);
    const now = attempt(() => linear(payload.stock, payload.components, payload.kerf));
    // colours and emoji are filled in when a project opens (the old app did that too), so compare without them
    const strip = (r) => { const c = plain(r); (c.usedStock || []).forEach((b) => { delete b.emoji; b.components.forEach((x) => delete x.colorHsl); }); return c; };
    assert.deepEqual(strip(now), strip(was));
    const view = CS.readLinear(now, S);
    const wanted = S.components.reduce((n, r) => n + r.quantity, 0);
    assert.equal(view.placed + view.missingCount, wanted);
    if (!now.successful) { assert.equal(view.placed, 0); continue; }
    solved++;
    assert.equal(view.buy.count, now.usedStock.length);
    assert.equal(view.groups.reduce((n, g) => n + g.count, 0), now.usedStock.length);
    near(view.buy.cost, now.usedStock.reduce((n, b) => n + Number(b.cost || 0), 0));
    view.groups.forEach((g) => near(g.cuts.reduce((n, c) => n + c.count * c.part.length, 0) + g.board.waste + g.leftover, g.board.length, "board adds up"));
    view.missing.forEach((m) => assert.ok(["material", "size", "quantity"].includes(m.reason)));
  }
  assert.ok(solved > 80, `only ${solved} solved`);
});

function randomFlat() {
  return {
    version: 2, mode: "flat", units: "in", priceSymbol: "$", linear: {},
    flat: {
      settings: { kerf: pick(["1/8", "0", "3/32"]), kerfUnit: "in", trimMargin: pick(["0", "1/4", "1"]), allowRotation: rnd(3) > 0, guillotineOnly: true, optimizationGoal: pick(["minimize-waste", "minimize-sheets", "minimize-cost", "preserve-leftovers"]) },
      sheetRows: Array.from({ length: 1 + rnd(3) }, (_, i) => ({ id: `s${i}`, name: `S${i}`, profile: pick(["Ply", "ply", "MDF"]), width: pick([48, 24, 60]), height: pick([96, 48]), cost: pick(["", 40, 65]), quantity: 1 + rnd(3), stockPreference: pick(["auto", "auto", "offcut", "full-sheet"]), usageOrder: i + 1, rotate: true })),
      partRows: Array.from({ length: 1 + rnd(5) }, (_, i) => ({ id: `p${i}`, name: `P${i}`, profile: "Ply", width: pick([48, 11.25, 24, 5, 50, 12]), height: pick([72, 30.5, 12, 48, 3, 96]), quantity: 1 + rnd(6), rotate: rnd(4) > 0, grain: pick(["none", "grain", "fixed"]) })),
    },
  };
}
const overlap = (a, b) => a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6;
test("200 random sheet projects: same plan, nothing overlaps, and every cut order is real", () => {
  let checked = 0, withSteps = 0;
  for (let i = 0; i < 200; i++) {
    const project = randomFlat();
    CS.setProject(plain(project));
    const { problems, payload } = CS.checkFlat(S);
    if (problems.length) continue;
    checked++;
    els.units.value = "in";
    const n = (r, k) => ({ ...r, rowNumber: k + 1 });
    const set = project.flat.settings;
    const was = oldFlat({ units: "in", priceSymbol: "$", settings: { ...set, kerf: oldParse.convertUnits(oldParse.parseNumberOrFraction(set.kerf), "in", "in"), trimMargin: oldParse.parseLength(set.trimMargin) }, sheets: project.flat.sheetRows.map(n), parts: project.flat.partRows.map(n) });
    const now = flat(payload);
    const strip = (r) => { const c = plain(r); c.sheets.forEach((sh) => sh.placements.forEach((p) => delete p.colorHsl)); return c; };
    assert.deepEqual(strip(now), strip(was));
    const view = CS.readFlat(now, S);
    assert.equal(view.placed + view.missingCount, view.pieces);
    near(view.buy.cost, now.summary.totalCost);
    view.groups.forEach((g) => {
      const { placements } = g.sheet;
      placements.forEach((a, x) => placements.slice(x + 1).forEach((b) => assert.ok(!overlap(a, b))));
      assert.ok(g.steps, "cut order found");
      withSteps++;
      const freed = g.steps.reduce((n, s) => n + (s.part ? 1 : 0) + (s.restPart ? 1 : 0), 0);
      assert.equal(freed, placements.length, "each part is freed once");
      // every step starts from a piece that exists at that point and runs edge to edge across it
      g.steps.filter((s) => s.line).forEach((s) => near(s.dir === "across" ? s.line.x2 - s.line.x1 : s.line.y2 - s.line.y1, s.dir === "across" ? s.piece.w : s.piece.h));
      // no cut passes through a part
      g.steps.filter((s) => s.line).forEach((s) => placements.forEach((p) => assert.ok(!(s.dir === "across"
        ? s.line.y1 > p.y + 1e-6 && s.line.y1 < p.y + p.height - 1e-6 && s.line.x1 < p.x + p.width - 1e-6 && s.line.x2 > p.x + 1e-6
        : s.line.x1 > p.x + 1e-6 && s.line.x1 < p.x + p.width - 1e-6 && s.line.y1 < p.y + p.height - 1e-6 && s.line.y2 > p.y + 1e-6))));
    });
    view.missing.forEach((m) => { assert.ok(["material", "size", "quantity", "turn"].includes(m.reason)); });
  }
  assert.ok(checked > 100 && withSteps > 100, `${checked} ${withSteps}`);
});

test("changing units changes the plan on screen without changing the plan", () => {
  CS.setProject(CS.sampleProject().data);
  const { payload } = CS.checkLinear(S);
  const result = plain(linear(payload.stock, payload.components, payload.kerf));
  const before = CS.readLinear(result, S);
  const waste = before.strategies[0].materialWaste;
  CS.convertResult(result, "linear", "in", "mm");
  CS.convertProject("mm");
  const after = CS.readLinear(result, S);
  near(after.totals.stock, before.totals.stock * 25.4);
  near(after.totals.leftover / 25.4, before.totals.leftover);
  near(after.strategies[0].materialWaste, waste * 25.4);
  assert.equal(after.groups.length, before.groups.length);
});

// ---------- wall framing ----------

test("wall framing gives the same pieces as the old app", () => {
  const names = ["normalizeFramingSettings", "defaultFramingSettings", "framingComponentColor", "defaultComponentColor", "ensureFramingSectionStockSources", "parseLength", "buildFramingPlan", "buildFramingSection", "framingPieceName", "splitFramingPlateSegments", "framingSplicePositions", "positionMatchesStud", "aggregateFramingPieces", "roundForKey", "parseLengthInUnit", "clampInteger", "convertUnits", "framingStockForSection", "resolveFramingStockId", "framingStockLabel", "defaultFramingStockId", "normalizeProfile", "formatNumber", "LengthFormulaParser", "normalizeLengthFormula"];
  let compared = 0;
  for (let i = 0; i < 60; i++) {
    CS.setProject({
      version: 2, units: "in", linear: { stockRows: [{ id: "s1", name: "8 ft", profile: "2x4", length: 96 }, { id: "s2", name: "12 ft", profile: "2x4", length: 144 }], componentRows: [], settings: {} }, flat: {},
      framing: {
        settings: { wallHeight: pick(["96", "92 5/8", "108"]), studSpacing: pick(["16", "24"]), plateThickness: "1.5", bottomPlateCount: pick([1, 2]), topPlateCount: pick([1, 2]), addSpliceSupport: rnd(2) === 0 },
        sections: Array.from({ length: 1 + rnd(3) }, (_, k) => ({ id: `w${k}`, name: pick(["", "North"]), length: pick([120, 100, 192, 97.5, 300]), stockId: pick(["s1", "s2"]), endStudsPerEnd: pick([0, 1, 2]) })),
      },
    });
    const now = CS.buildFraming(S);
    els.units.value = "in";
    const oldPlan = lift(names, "els,state")(els, { ...S, stock: S.stock, framing: S.framing }).buildFramingPlan();
    const shape = (p) => [p.name, p.profile, p.length, p.quantity, p.role].join("|");
    if (oldPlan.pieces && oldPlan.pieces.length) compared++;
    assert.deepEqual((now.pieces || []).map(shape).sort(), (oldPlan.pieces || []).map(shape).sort());
  }
  assert.ok(compared > 25, `${compared}`);
  S.components = [];
  const plan = CS.buildFraming(S);
  if (plan.ok) { CS.addFramingParts(S, plan); const n = S.components.length; CS.addFramingParts(S, plan); assert.equal(S.components.length, n, "replaces earlier framing rows"); }
});
