/* CutStack plan reading: checks the lists, builds what the optimizers need, and turns
   their answers into what a person needs to know. The optimizers themselves
   (optimizer-worker.js, flat-stock-worker.js) are the old app's files, unchanged. */
(function (root) {
  "use strict";
  const CS = root.CS = root.CS || {};
  const EPS = 1e-6;
  const label = (row, index, word) => row.name || `${word} ${index + 1}`;
  const has = (value) => Number(value) > 0;

  // ---------- checking the lists ----------

  // Problems stop the plan. Notes don't, but the person should know (a part left out, say).
  CS.checkLinear = (s) => {
    const problems = [], notes = [];
    const at = (sheet, row, col) => ({ sheet, rowId: row.id, col });
    Object.keys(s.errors).forEach((key) => {
      const [sheet, col, id] = key.split(":");
      if (sheet !== "stock" && sheet !== "component") return;
      const i = CS.rows(sheet).findIndex((r) => r.id === id);
      if (i >= 0) problems.push({ text: `${label(CS.rows(sheet)[i], i, sheet === "stock" ? "Board" : "Part")}: fix the ${CS.COLUMN_WORDS[col] || col}.`, ...at(sheet, { id }, col) });
    });
    const kerf = CS.convert(CS.parseFraction(s.kerf), s.kerfUnit, s.units);
    if (!Number.isFinite(kerf) || kerf < 0) problems.push({ text: "Enter a blade width, such as 1/8.", field: "kerf" });
    const stock = s.stock.filter((r) => has(r.length) && (r.quantity === "" || r.quantity == null || r.quantity > 0));
    const parts = s.components.filter((r) => has(r.length) && has(r.quantity));
    if (!s.stock.length) problems.push({ text: "Add at least one board.", add: "stock" });
    else if (!stock.length) problems.push({ text: "None of your boards can be used. Each needs a length, and a quantity above 0.", ...at("stock", s.stock[0], "length") });
    if (!s.components.length) problems.push({ text: "Add at least one part.", add: "component" });
    else if (!parts.length) problems.push({ text: "None of your parts can be cut yet. Each needs a length and a quantity.", ...at("component", s.components[0], "length") });
    s.components.forEach((r, i) => {
      if (parts.includes(r) || !(r.name || r.profile || r.length)) return;
      notes.push({ text: `${label(r, i, "Part")} is left out: it has no ${has(r.length) ? "quantity" : "length"}.`, ...at("component", r, has(r.length) ? "quantity" : "length") });
    });
    s.stock.forEach((r, i) => {
      if (stock.includes(r) || !(r.name || r.profile || r.length)) return;
      notes.push({ text: `${label(r, i, "Board")} isn't used: ${has(r.length) ? "its quantity is 0" : "it has no length"}.`, ...at("stock", r, has(r.length) ? "quantity" : "length") });
    });
    return { problems, notes, payload: { stock: s.stock, components: s.components, kerf } };
  };

  CS.checkFlat = (s) => {
    const problems = [], notes = [], settings = s.flat.settings;
    const kerf = CS.convert(CS.parseFraction(settings.kerf), settings.kerfUnit || "in", s.units);
    const trimMargin = CS.parseLength(settings.trimMargin || "0", s.units);
    if (!Number.isFinite(kerf) || kerf < 0) problems.push({ text: "Enter a blade width, such as 1/8.", field: "flatKerf" });
    if (!Number.isFinite(trimMargin)) problems.push({ text: "Enter an edge trim, or 0 for none.", field: "flatTrim" });
    const used = (r) => r.name || r.profile || r.width || r.height;
    const sheets = s.flat.sheets.map((r, i) => ({ ...r, rowNumber: i + 1 })).filter(used);
    const parts = s.flat.parts.map((r, i) => ({ ...r, rowNumber: i + 1 })).filter(used);
    const materials = new Set(sheets.map((r) => CS.key(r.profile)).filter(Boolean));
    if (!sheets.length) problems.push({ text: "Add at least one sheet.", add: "flatSheet" });
    if (!parts.length) problems.push({ text: "Add at least one part.", add: "flatPart" });
    const need = (sheet, r, col, text) => problems.push({ text: `${label(r, r.rowNumber - 1, sheet === "flatSheet" ? "Sheet" : "Part")}: ${text}`, sheet, rowId: r.id, col });
    const size = (sheet, r) => {
      ["width", "height"].forEach((col) => {
        if (s.errors[`${sheet}:${col}:${r.id}`]) need(sheet, r, col, `fix the ${col}.`);
        else if (!has(r[col])) need(sheet, r, col, `add a ${col}.`);
      });
      if (s.errors[`${sheet}:quantity:${r.id}`]) need(sheet, r, "quantity", "fix the quantity.");
      else if (!has(r.quantity)) need(sheet, r, "quantity", "needs a quantity of 1 or more.");
      if (s.errors[`${sheet}:cost:${r.id}`]) need(sheet, r, "cost", "fix the price.");
    };
    sheets.forEach((r) => {
      size("flatSheet", r);
      if (!CS.key(r.profile)) need("flatSheet", r, "profile", "add a material, so parts can be matched to it.");
      if (has(r.width) && has(r.height) && (trimMargin * 2 >= r.width || trimMargin * 2 >= r.height)) need("flatSheet", r, "width", "the edge trim leaves nothing to cut from.");
    });
    parts.forEach((r) => {
      if (!CS.key(r.profile)) need("flatPart", r, "profile", "choose a material.");
      else if (!materials.has(CS.key(r.profile))) need("flatPart", r, "profile", `no sheet has the material "${r.profile}".`);
      size("flatPart", r);
    });
    return {
      problems, notes,
      payload: { units: s.units, priceSymbol: s.priceSymbol, settings: { ...settings, kerf, trimMargin }, sheets, parts },
    };
  };
  CS.COLUMN_WORDS = { length: "length", width: "width", height: "height", cost: "price", quantity: "quantity", endStudsPerEnd: "end studs" };

  // ---------- reading a board plan ----------

  function group(items, keyOf) {
    const groups = new Map();
    items.forEach((item) => {
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });
    return [...groups.values()];
  }
  const runs = (items, same) => items.reduce((out, item) => {
    const last = out[out.length - 1];
    if (last && same(last.item, item)) last.count++;
    else out.push({ item, count: 1 });
    return out;
  }, []);
  function numberGroups(groups) {
    let next = 1;
    return groups.map((g) => { const from = next; next += g.length; return { from, to: next - 1, count: g.length, first: g[0] }; });
  }
  const priceOf = (cost) => (cost === "" || cost == null || Number.isNaN(Number(cost)) ? null : Number(cost));

  function buyList(groups) {
    const rows = groups.map((g) => {
      const price = priceOf(g[0].cost);
      return { ...g[0], count: g.length, price, total: price == null ? null : price * g.length };
    });
    return {
      rows,
      count: rows.reduce((n, r) => n + r.count, 0),
      cost: rows.reduce((n, r) => n + (r.total || 0), 0),
      unpriced: rows.filter((r) => r.price == null).length,
    };
  }

  CS.readLinear = (result, s) => {
    const boards = result.successful ? result.usedStock : [];
    const rowOf = (id) => s.components.findIndex((r) => r.id === id);
    const wanted = s.components.filter((r) => has(r.length) && has(r.quantity));
    const pieces = wanted.reduce((n, r) => n + Math.ceil(Number(r.quantity)), 0);
    const placed = boards.reduce((n, b) => n + b.components.length, 0);

    const groups = numberGroups(group(boards, (b) => `${b.sourceStockId}|${b.components.map((c) => c.id).join(",")}`)).map((g) => {
      const b = g.first;
      const leftover = Math.max(0, b.length - b.used - b.waste);
      return {
        ...g, board: b, leftover: leftover > EPS ? leftover : 0,
        cuts: runs(b.components, (x, y) => x.id === y.id && Math.abs(x.length - y.length) < EPS).map((r) => ({ ...r, part: r.item, number: r.item.number })),
      };
    });

    // The optimizer reports what it couldn't place but not always why, so work it out from the lists.
    const missing = (result.successful ? result.unassigned : wanted.map((r) => ({ name: r.name, profile: r.profile, length: Number(r.length), quantity: Math.ceil(Number(r.quantity)), id: r.id }))).map((u) => {
      const rows = u.id ? [rowOf(u.id)] : s.components.map((r, i) => i).filter((i) => {
        const r = s.components[i];
        return has(r.quantity) && String(r.name || "") === u.name && String(r.profile || "") === u.profile && Math.abs(Number(r.length) - u.length) < 1e-4;
      });
      const match = s.stock.filter((b) => CS.key(b.profile) === CS.key(u.profile) && has(b.length) && (b.quantity === "" || b.quantity == null || b.quantity > 0));
      const longest = Math.max(0, ...match.map((b) => Number(b.length)));
      const reason = !match.length ? "material" : u.length > longest + EPS ? "size" : "quantity";
      return { ...u, rows, reason, longest };
    });

    const stockLength = boards.reduce((n, b) => n + b.length, 0);
    const usedLength = boards.reduce((n, b) => n + b.used, 0);
    const kerfLength = boards.reduce((n, b) => n + b.waste, 0);
    const offcuts = groups.filter((g) => g.leftover > 0);
    return {
      ok: result.successful, reason: result.reason, groups, missing, pieces, placed,
      missingCount: missing.reduce((n, u) => n + u.quantity, 0),
      buy: buyList(group(boards, (b) => b.sourceStockId)),
      offcuts: group(offcuts, (g) => `${g.board.sourceStockId}|${g.leftover.toFixed(5)}`).map((l) => ({ board: l[0].board, length: l[0].leftover, count: l.reduce((n, g) => n + g.count, 0) })).sort((a, b) => b.length - a.length),
      unusedStock: (result.stockLeftovers || []).filter((r) => r.remaining > 0),
      openStock: (result.stockLeftovers || []).filter((r) => r.remaining === null && !r.used),
      totals: { stock: stockLength, used: usedLength, kerf: kerfLength, leftover: Math.max(0, stockLength - usedLength - kerfLength) },
      strategies: result.strategySummary || [],
      tested: result.strategyReports || [],
    };
  };

  // ---------- reading a sheet plan ----------

  // The order to cut a sheet in. The optimizer places each part in the corner of a free
  // rectangle and splits what is left with one cut across and one cut down, so the same
  // walk gives saw cuts that always run edge to edge. Returns null if the result doesn't
  // match the optimizer's own leftovers, so a wrong order can never be shown.
  CS.sheetSteps = (sheet, settings) => {
    const { kerf, trimMargin: trim } = settings;
    const tol = Math.max(sheet.width, sheet.height) * 1e-6;
    const rootNode = { x: trim, y: trim, w: sheet.width - trim * 2, h: sheet.height - trim * 2 };
    let open = [rootNode];
    for (const [index, part] of sheet.placements.entries()) {
      const node = open.find((n) => Math.abs(n.x - part.x) < tol && Math.abs(n.y - part.y) < tol && n.w >= part.width - tol && n.h >= part.height - tol);
      if (!node) return null;
      node.part = part; node.index = index;
      node.right = { x: node.x + part.width + kerf, y: node.y, w: node.w - part.width - kerf, h: part.height };
      node.bottom = { x: node.x, y: node.y + part.height + kerf, w: node.w, h: node.h - part.height - kerf };
      const real = (n) => n.w > EPS && n.h > EPS;
      if (!real(node.right)) node.right = null;
      if (!real(node.bottom)) node.bottom = null;
      open = open.filter((n) => n !== node).concat([node.right, node.bottom].filter(Boolean));
    }
    const left = sheet.leftovers || [];
    if (open.length !== left.length || !open.every((n) => left.some((r) => Math.abs(r.x - n.x) < tol && Math.abs(r.y - n.y) < tol && Math.abs(r.width - n.w) < tol && Math.abs(r.height - n.h) < tol))) return null;

    const steps = [];
    const usable = (n) => (n ? n.w * n.h : 0);
    (function walk(node) {
      if (!node || !node.part) return;
      const { part } = node;
      const needsAcross = node.h - part.height > EPS;
      const needsDown = node.w - part.width > EPS;
      const strip = { w: node.w, h: part.height };
      if (needsAcross) {
        steps.push({
          dir: "across", node, at: part.height, piece: { w: node.w, h: node.h }, line: { x1: node.x, y1: node.y + part.height, x2: node.x + node.w, y2: node.y + part.height },
          part: needsDown ? null : part, strip: needsDown ? strip : null, rest: node.bottom, restUsed: Boolean(node.bottom && node.bottom.part), restArea: usable(node.bottom),
        });
      }
      if (needsDown) {
        steps.push({
          dir: "down", node, at: part.width, piece: strip, line: { x1: node.x + part.width, y1: node.y, x2: node.x + part.width, y2: node.y + part.height },
          part, strip: null, rest: node.right, restUsed: Boolean(node.right && node.right.part), restArea: usable(node.right),
        });
      }
      if (!needsAcross && !needsDown) steps.push({ dir: "none", node, part, piece: strip });
      walk(node.right);
      walk(node.bottom);
    }(rootNode));
    // A leftover piece that is exactly a part needs no cut of its own.
    steps.slice().forEach((s) => {
      const done = s.dir === "none" && steps.find((o) => o.rest === s.node);
      if (done) { done.restPart = s.part; steps.splice(steps.indexOf(s), 1); }
    });
    steps.forEach((s) => { s.restStep = s.restUsed ? steps.findIndex((o) => o.node === s.rest) + 1 : 0; });
    return steps;
  };

  CS.readFlat = (result, s) => {
    const rowOf = (id) => s.flat.parts.findIndex((r) => r.id === id);
    const sheets = result.successful ? result.sheets : [];
    const settings = result.settings || { kerf: 0, trimMargin: 0 };
    const signature = (sh) => `${sh.sourceId}|${sh.placements.map((p) => [p.id, p.x.toFixed(4), p.y.toFixed(4), p.width.toFixed(4)].join(":")).join(",")}`;
    const groups = numberGroups(group(sheets, signature)).map((g) => {
      const sheet = g.first;
      const parts = group(sheet.placements, (p) => `${p.id}|${p.rotated}`).map((l) => ({ part: l[0], count: l.length, number: rowOf(l[0].id) + 1 }));
      return { ...g, sheet, parts, steps: CS.sheetSteps(sheet, settings) };
    });
    const missing = (result.unplaced || []).map((u) => {
      const row = s.flat.parts[rowOf(u.id)];
      const match = s.flat.sheets.filter((r) => CS.key(r.profile) === CS.key(u.profile) && has(r.width) && has(r.height));
      const fits = (w, h) => match.some((r) => w <= r.width - settings.trimMargin * 2 + EPS && h <= r.height - settings.trimMargin * 2 + EPS);
      const mayTurn = settings.allowRotation && row && row.rotate !== false && row.grain !== "fixed";
      const reason = !match.length ? "material" : fits(u.width, u.height) || (mayTurn && fits(u.height, u.width)) ? "quantity" : fits(u.height, u.width) ? "turn" : "size";
      const biggest = match.slice().sort((a, b) => b.width * b.height - a.width * a.height)[0];
      return { ...u, rows: [rowOf(u.id)], reason, usable: biggest && { w: biggest.width - settings.trimMargin * 2, h: biggest.height - settings.trimMargin * 2 } };
    });
    const pieces = s.flat.parts.reduce((n, r) => n + (has(r.width) && has(r.height) ? Math.floor(Number(r.quantity) || 0) : 0), 0);
    // Strips too thin to be worth keeping are counted, not listed.
    const thin = CS.convert(2, "in", s.units);
    const rects = groups.flatMap((g) => (g.sheet.leftovers || []).map((r) => ({ ...r, sheet: g.sheet, count: g.count })));
    const offcuts = group(rects.filter((r) => Math.min(r.width, r.height) >= thin), (r) => `${r.sheet.sourceId}|${r.width.toFixed(3)}|${r.height.toFixed(3)}`)
      .map((l) => ({ ...l[0], count: l.reduce((n, r) => n + r.count, 0) })).sort((a, b) => b.area - a.area);
    const usedByRow = new Map();
    sheets.forEach((sh) => usedByRow.set(sh.sourceId, (usedByRow.get(sh.sourceId) || 0) + 1));
    return {
      ok: result.successful, reason: result.reason, groups, missing, pieces,
      placed: sheets.reduce((n, sh) => n + sh.placements.length, 0),
      missingCount: missing.reduce((n, u) => n + u.quantity, 0),
      buy: buyList(group(sheets, (sh) => sh.sourceId)),
      offcuts, thinStrips: rects.filter((r) => Math.min(r.width, r.height) < thin).reduce((n, r) => n + r.count, 0),
      unusedStock: s.flat.sheets.map((r) => ({ ...r, used: usedByRow.get(r.id) || 0, remaining: Math.floor(Number(r.quantity) || 0) - (usedByRow.get(r.id) || 0) })).filter((r) => r.remaining > 0 && has(r.width) && has(r.height)),
      totals: result.summary || {}, settings, strategy: result.strategy || "",
      hints: Boolean(result.summary && result.summary.hasExplicitPreferences),
    };
  };

  // Equal parts that touch in a line, for the "totals in a row" layer.
  CS.equalRuns = (sheet, kerf) => {
    const tol = Math.max(kerf * 1.5, Math.min(sheet.width, sheet.height) * 0.002);
    const out = [];
    [["horizontal", "x", "y", "width", "height"], ["vertical", "y", "x", "height", "width"]].forEach(([axis, along, across, size, depth]) => {
      group(sheet.placements, (p) => [p.id, p[across].toFixed(3), p[size].toFixed(3), p[depth].toFixed(3)].join("|")).forEach((items) => {
        let run = [];
        const close = () => { if (run.length > 1) out.push({ axis, from: run[0][along], to: run[run.length - 1][along] + run[0][size], across: run[0][across], depth: run[0][depth], count: run.length, each: run[0][size], part: run[0] }); run = []; };
        items.sort((a, b) => a[along] - b[along]).forEach((p) => {
          const last = run[run.length - 1];
          if (last && p[along] - (last[along] + last[size]) > tol) close();
          run.push(p);
        });
        close();
      });
    });
    return out;
  };

  // When the units change, the plan on screen changes with them.
  CS.convertResult = (result, mode, from, to) => {
    if (!result || !result.successful || from === to) return;
    const f = CS.convert(1, from, to);
    const scale = (item, keys, by = f) => keys.forEach((k) => { if (item && Number.isFinite(Number(item[k])) && item[k] !== "" && item[k] !== null) item[k] = Number(item[k]) * by; });
    if (mode === "linear") {
      result.usedStock.forEach((b) => { scale(b, ["length", "used", "waste"]); new Set(b.components).forEach((c) => scale(c, ["length"])); });
      (result.unassigned || []).forEach((u) => scale(u, ["length"]));
      (result.stockLeftovers || []).forEach((u) => scale(u, ["length"]));
      (result.strategyReports || []).forEach((r) => scale(r, ["materialWaste", "scrap", "kerfWaste"]));
      // runnerUp is one of the reports above, copied by the worker, so it needs its own change
      (result.strategySummary || []).forEach((r) => { scale(r, ["materialWaste", "scrap"]); if (r.runnerUp && !(result.strategyReports || []).includes(r.runnerUp)) scale(r.runnerUp, ["materialWaste", "scrap", "kerfWaste"]); });
      scale(result.stats, ["totalWaste"]);
      return;
    }
    scale(result.settings, ["kerf", "trimMargin"]);
    result.sheets.forEach((sh) => {
      scale(sh, ["width", "height"]); scale(sh, ["sheetArea", "placedArea", "wasteArea"], f * f);
      sh.placements.forEach((p) => { scale(p, ["x", "y", "width", "height", "originalWidth", "originalHeight"]); scale(p, ["area"], f * f); });
      sh.leftovers.forEach((r) => { scale(r, ["x", "y", "width", "height"]); scale(r, ["area"], f * f); });
    });
    result.unplaced.forEach((u) => scale(u, ["width", "height"]));
    scale(result.summary, ["totalArea", "placedArea", "totalWaste"], f * f);
  };

  if (typeof module !== "undefined") module.exports = CS;
}(typeof window !== "undefined" ? window : globalThis));
