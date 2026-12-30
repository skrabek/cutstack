/* The cut plan: what to buy, how to cut it, what is left over. Reads the views made by plan.js. */
(function () {
  "use strict";
  const CS = window.CS, h = CS.escape, S = CS.state;
  const len = (v) => CS.length(v, S.units, CS.prefs);
  const lenU = (v) => `${len(v)}\u00a0${S.units}`;
  const size = (w, hh) => `${len(w)}\u00a0× ${len(hh)}`;
  const sizeU = (w, hh) => `${size(w, hh)}\u00a0${S.units}`;
  const money = (v) => CS.money(v, S.priceSymbol);
  const named = (item, fallback) => h(item.name || fallback);
  const mat = (item) => (item.profile && CS.key(item.profile) !== CS.key(item.name) ? ` <span class="muted">(${h(item.profile)})</span>` : "");
  const span = (g) => (g.from === g.to ? `${g.from}` : `${g.from}–${g.to}`);
  const percent = (part, all) => (all > 0 ? `${Math.round((part / all) * 100)}%` : "0%");
  const section = (id, title, body, note = "") => `<section class="section" aria-labelledby="r-${id}"><div class="section-head"><div><h2 id="r-${id}">${title}</h2>${note ? `<p>${note}</p>` : ""}</div></div>${body}</section>`;
  const table = (label, head, rows, foot = "") => `<div class="table-box"><table class="table" aria-label="${label}"><thead><tr>${head.map(([t, num]) => `<th scope="col"${num ? " class=\"is-number\"" : ""}>${t}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table></div>`;
  const cell = (label, html, num = true) => `<td data-label="${label}"${num ? " class=\"is-number\"" : ""}><span>${html}</span></td>`;

  // Colours and markers come from the lists as they are now, so changing one never needs a new plan.
  const boardColor = (c) => (S.components.find((r) => r.id === c.part.id) || c.part).colorHsl || CS.defaultColor(c.number - 1);
  const partIndex = (p) => S.flat.parts.findIndex((r) => r.id === p.id);
  const partColor = (p) => (S.flat.parts[partIndex(p)] || p).colorHsl || CS.defaultColor(partIndex(p));
  const partTag = (p) => CS.tag(partIndex(p) + 1, partColor(p));
  const marker = (b) => { const e = (S.stock.find((r) => r.id === b.sourceStockId) || b).emoji; return e ? `<span class="marker" aria-hidden="true">${h(e)}</span> ` : ""; };

  // ---------- what didn't fit ----------

  function missingWhy(u, flat) {
    const stock = flat ? "sheet" : "board";
    const what = u.profile ? `“${h(u.profile)}”` : "a blank material";
    if (u.reason === "material") return `No ${stock} in your stock has ${u.profile ? `the material ${what}` : what}. Add one, or change the part's material.`;
    if (u.reason === "turn") return "It would fit if it could be turned. Allow turning, or use a bigger sheet.";
    if (u.reason === "size") return flat ? `It's too big for your sheets${u.usable ? `. The most you can cut from one is ${sizeU(u.usable.w, u.usable.h)}` : ""}.` : `It's longer than your longest matching board (${lenU(u.longest)}). Add a longer board.`;
    return `You've run out of matching ${stock}s. Increase the quantity${flat ? "" : ", or leave it blank for no limit"}.`;
  }
  function missingHtml(view, flat) {
    if (!view.missing.length) return "";
    const rows = flat ? S.flat.parts : S.components;
    const list = view.missing.map((u) => {
      const tags = u.rows.filter((i) => i >= 0).map((i) => CS.tag(i + 1, rows[i].colorHsl)).join(" ");
      return `<li>${tags} <strong>${CS.number(u.quantity)} × ${named(u, "Unnamed part")}</strong>, ${flat ? sizeU(u.width, u.height) : lenU(u.length)}. ${missingWhy(u, flat)}</li>`;
    }).join("");
    return CS.bannerHtml({ kind: "critical", title: `${CS.plural(view.missingCount, "part")} didn't fit`, body: `<ul class="plain-list">${list}</ul>`, actions: `<button type="button" class="btn btn-sm no-print" data-go-lists>Edit lists</button>` });
  }

  // ---------- the top line ----------

  function headline(view, flat) {
    const stock = flat ? "sheet" : "board", t = view.totals;
    const left = view.offcuts.reduce((n, o) => n + o.count, 0);
    const cost = view.buy.unpriced === view.buy.rows.length ? ["No prices", "Add prices to see the cost"] : [money(view.buy.cost), view.buy.unpriced ? `Without ${CS.plural(view.buy.unpriced, "item")} that has no price`.replace(/items that has/, "items that have") : "All prices included"];
    const waste = flat ? t.totalWaste : t.leftover;
    const stats = [
      ["You need", CS.plural(view.buy.count, stock), view.buy.rows.length > 1 ? `${view.buy.rows.length} kinds` : h(view.buy.rows[0]?.name || "")],
      ["Cost", ...cost],
      ["Parts that fit", `${CS.number(view.placed)} of ${CS.number(view.pieces)}`, view.missingCount ? `${CS.number(view.missingCount)} didn't fit` : "Everything fits"],
      ["Left over", flat ? `${percent(waste, t.totalArea)}` : lenU(waste), flat ? `${CS.area(waste, S.units)}, saw cuts included` : `${percent(waste, t.stock)} of the wood, in ${CS.plural(left, "piece")}`],
    ];
    return `<dl class="stats">${stats.map(([k, v, note]) => `<div class="stat"><dt>${k}</dt><dd><strong>${v}</strong><span>${note}</span></dd></div>`).join("")}</dl>`;
  }
  // One sentence for the bar at the bottom of the lists.
  CS.planLine = (view, flat) => {
    if (!view.ok || !view.buy.count) return "Nothing fits yet";
    const cost = view.buy.unpriced < view.buy.rows.length ? ` · ${money(view.buy.cost)}` : "";
    return `${CS.plural(view.buy.count, flat ? "sheet" : "board")}${cost} · ${view.missingCount ? `${CS.plural(view.missingCount, "part")} didn't fit` : view.pieces === 1 ? "the part fits" : `all ${CS.number(view.pieces)} parts fit`}`;
  };

  function buyHtml(view, flat) {
    const stock = flat ? "sheet" : "board";
    const rows = view.buy.rows.map((b) => `<tr><th scope="row">${flat ? "" : marker(b)}${named(b, `Unnamed ${stock}`)}${mat(b)}</th>${cell("Size", flat ? sizeU(b.width, b.height) : lenU(b.length))}${cell("Quantity", `<strong>${CS.number(b.count)}</strong>`)}${cell("Price each", b.price == null ? "<span class=\"muted\">No price</span>" : money(b.price))}${cell("Total", b.total == null ? "<span class=\"muted\">–</span>" : money(b.total))}</tr>`);
    const foot = `<tr><th scope="row">Total</th><td></td>${cell("Quantity", `<strong>${CS.number(view.buy.count)}</strong>`)}<td></td>${cell("Total", `<strong>${view.buy.unpriced === view.buy.rows.length ? "–" : money(view.buy.cost)}</strong>`)}</tr>`;
    return section("buy", "What to buy", table("What to buy", [[flat ? "Sheet" : "Board"], [flat ? "Size" : "Length", 1], ["Quantity", 1], ["Price each", 1], ["Total", 1]], rows, foot), view.buy.unpriced ? `${CS.plural(view.buy.unpriced, "item")} ${view.buy.unpriced === 1 ? "has" : "have"} no price, so the total is incomplete.` : "Take off any you already have.");
  }

  // ---------- boards ----------

  function boardHtml(g, total, longest) {
    const b = g.board, share = (v) => (v / b.length) * 100;
    const pieces = [];
    g.cuts.forEach((c) => { for (let i = 0; i < c.count; i++) pieces.push(c); });
    const bar = pieces.map((c) => `<span class="piece" style="flex-basis:${share(c.part.length)}%;${CS.partVars(boardColor(c))}"><span class="piece-in"><b>${c.number}</b><span class="piece-name">${h(c.part.name || "Part")}</span><span class="piece-size">${len(c.part.length)}</span></span></span>`).join("");
    const left = g.leftover ? `<span class="piece is-left" style="flex-basis:${share(g.leftover)}%"><span class="piece-in"><span class="piece-name">Left over</span><span class="piece-size">${len(g.leftover)}</span></span></span>` : "";
    const word = g.count === 1 ? "Board" : "Boards";
    return `<article class="card" aria-labelledby="board-${g.from}">
      <header class="card-head"><h3 id="board-${g.from}">${word} ${span(g)} <span class="muted">of ${total}</span></h3><p>${marker(b)}${named(b, "Unnamed board")}${mat(b)}, ${lenU(b.length)}</p>${g.count > 1 ? `<span class="label">Cut ${g.count} the same way</span>` : ""}</header>
      <div class="bar-track"><div class="bar" style="width:${(b.length / longest) * 100}%" aria-hidden="true">${bar}${left}</div></div>
      <ol class="cuts">${g.cuts.map((c) => `<li>${CS.tag(c.number, boardColor(c))}<span class="cut-name">${h(c.part.name || "Unnamed part")}</span><strong class="cut-size">${lenU(c.part.length)}</strong>${c.count > 1 ? `<span class="label">× ${c.count}</span>` : ""}</li>`).join("")}</ol>
      <p class="left-line"><span class="left-swatch" aria-hidden="true"></span>${g.leftover ? `Left over: <strong>${lenU(g.leftover)}</strong>${g.count > 1 ? " from each board" : ""}` : "Nothing left over"}</p>
    </article>`;
  }

  // ---------- sheets ----------

  const layerOn = (sheetId, key) => { const d = S.flat.documentation, own = d.sheetOverrides[sheetId]?.[key]; return own == null ? d.layers[key] : own; };
  const pct = (v, all) => `${((v / all) * 100).toFixed(4)}%`;

  function diagramHtml(g, steps, widest, kerf) {
    const sh = g.sheet, on = (key) => layerOn(sh.id, key), W = sh.width, H = sh.height;
    const at = (r) => `left:${pct(r.x, W)};top:${pct(r.y, H)};width:${pct(r.width, W)};height:${pct(r.height, H)}`;
    const long = Math.max(W, H);
    const small = (p) => Math.min(p.width, p.height) < long * 0.055 || (p.width / long) * (p.height / long) < 0.012;
    const parts = sh.placements.map((p) => {
      const labels = [
        on("partIds") ? `<b>${partIndex(p) + 1}</b>` : "", on("partNames") ? `<span class="on-name">${h(p.name || "Part")}</span>` : "",
        on("partDimensions") ? `<span class="on-size">${size(p.width, p.height)}</span>` : "", on("rotationLabels") ? `<span class="on-turn">${p.rotated ? "Turned" : "Not turned"}</span>` : "",
      ].join("");
      return `<div class="rect ${p.height > p.width * 1.6 ? "is-tall" : ""}" style="${at(p)};${CS.partVars(partColor(p))}"><div class="rect-in">${labels}</div></div>`;
    }).join("");
    const thin = CS.convert(2, "in", S.units);
    const waste = (sh.leftovers || []).map((r) => `<div class="rect is-left ${r.height > r.width * 1.6 ? "is-tall" : ""}" style="${at(r)}"><div class="rect-in">${on("wasteLabels") && Math.min(r.width, r.height) >= thin ? `<span class="on-name">Left over</span><span class="on-size">${size(r.width, r.height)}</span>` : ""}</div></div>`).join("");
    const lines = on("kerfLines") && steps ? steps.filter((s) => s.line).map((s) => `<line x1="${s.line.x1}" y1="${s.line.y1}" x2="${s.line.x2}" y2="${s.line.y2}"/>`).join("") : "";
    const orders = on("cutOrderNumbers") && steps ? steps.map((s, i) => (s.line ? `<span class="cut-no is-${s.dir}" style="left:${pct(s.dir === "across" ? s.line.x2 : s.line.x1, W)};top:${pct(s.dir === "across" ? s.line.y1 : s.line.y2, H)}">${i + 1}</span>` : "")).join("") : "";
    const runs = CS.equalRuns(sh, kerf);
    const stacks = on("stackDimensions") ? runs.map((r) => {
      const box = r.axis === "horizontal" ? { x: r.from, y: r.across + r.depth, width: r.to - r.from, height: 0 } : { x: r.across + r.depth, y: r.from, width: 0, height: r.to - r.from };
      return `<div class="run is-${r.axis}" style="${at(box)}"><span>${r.count} × ${len(r.each)} = ${len(r.count * r.each)}</span></div>`;
    }).join("") : "";
    // Small parts get their label at the side, joined by a line.
    const callouts = on("leaderCallouts") ? sh.placements.filter(small).sort((a, b) => a.y - b.y || a.x - b.x) : [];
    const gap = callouts.length ? Math.min(100 / callouts.length, 8) : 0;
    let y = -gap;
    const spots = callouts.map((p) => { y = Math.max(y + gap, ((p.y + p.height / 2) / H) * 100); return { p, y }; });
    const over = Math.max(0, y - 98);
    spots.forEach((s, i) => { s.y = Math.max(i * gap + 1, s.y - over); });
    const side = spots.length ? `<svg class="leaders" viewBox="0 0 100 100" preserveAspectRatio="none">${spots.map(({ p, y: ly }) => `<polyline points="${((p.x + p.width) / W) * 100},${((p.y + p.height / 2) / H) * 100} 100,${ly} 103,${ly}"/>`).join("")}</svg><ul class="callouts">${spots.map(({ p, y: ly }) => `<li style="top:${ly}%">${partTag(p)} <span>${on("partNames") ? h(p.name || "Part") : ""} ${on("partDimensions") ? size(p.width, p.height) : ""}</span></li>`).join("")}</ul>` : "";
    const step = CS.convert(12, "in", S.units), metric = S.units === "in" || S.units === "ft" ? step : CS.convert(100, "mm", S.units);
    const grid = on("gridBackground") ? `<div class="grid-lines" style="background-size:${pct(metric, W)} ${pct(metric, H)}"></div>` : "";
    const repeat = on("repeatSummaries") && runs.length ? `<p class="caption">Repeat cuts: ${[...new Set(runs.map((r) => `${r.count} × ${h(r.part.name || "part")} at ${lenU(r.each)}`))].join("; ")}.</p>` : "";
    const dims = on("stockDimensions");
    return `<div class="diagram ${dims ? "has-dims" : ""} ${spots.length ? "has-callouts" : ""} ${sh.placements.length < 3 ? "is-sparse" : ""}" style="--w:${W / widest};--ratio:${W} / ${H}" aria-hidden="true">
        ${dims ? `<span class="dim-w">${lenU(W)}</span><span class="dim-h">${lenU(H)}</span>` : ""}
        <div class="sheet-box">${grid}${waste}${parts}<svg class="cut-lines" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${lines}</svg>${stacks}${orders}${side}</div>
      </div>${repeat}`;
  }

  function stepText(s, tagOf) {
    const thin = CS.convert(2, "in", S.units);
    const rest = !s.rest ? "" : s.restPart ? ` The rest is ${tagOf(s.restPart)} <strong>${h(s.restPart.name || "Part")}</strong>.` : s.restUsed ? ` Keep the ${sizeU(s.rest.w, s.rest.h)} piece for step ${s.restStep}.` : Math.min(s.rest.w, s.rest.h) >= thin ? ` The ${sizeU(s.rest.w, s.rest.h)} piece is left over.` : "";
    if (s.dir === "none") return `${tagOf(s.part)} <strong>${h(s.part.name || "Part")}</strong> is already to size.`;
    const cut = `Cut <strong>${s.dir === "across" ? "across" : "down"}</strong> the ${size(s.piece.w, s.piece.h)} piece, <strong>${lenU(s.at)}</strong> from the ${s.dir === "across" ? "top" : "left"}.`;
    return `${cut} ${s.part ? `That's ${tagOf(s.part)} <strong>${h(s.part.name || "Part")}</strong>.` : "The top strip is for the next step."}${rest}`;
  }

  function sheetHtml(g, total, widest, settings) {
    const sh = g.sheet, id = `sheet-${g.from}`;
    const custom = Object.keys(S.flat.documentation.sheetOverrides[sh.id] || {}).length;
    const steps = g.steps;
    return `<article class="card" aria-labelledby="${id}">
      <header class="card-head"><h3 id="${id}">${g.count === 1 ? "Sheet" : "Sheets"} ${span(g)} <span class="muted">of ${total}</span></h3><p>${named(sh, "Unnamed sheet")}${mat(sh)}, ${sizeU(sh.width, sh.height)}, ${Math.round(100 - sh.wastePercent)}% used</p>${g.count > 1 ? `<span class="label">Cut ${g.count} the same way</span>` : ""}
        <button type="button" class="btn btn-invisible btn-sm no-print" data-sheet-labels="${h(sh.id)}" data-name="${g.count === 1 ? "sheet" : "sheets"} ${span(g)}">${CS.icon("eye")}<span>Labels${custom ? ` (${custom} changed)` : ""}<span class="vh"> for ${g.count === 1 ? "sheet" : "sheets"} ${span(g)}</span></span></button></header>
      <div class="sheet-cols"><div>${diagramHtml(g, steps, widest, settings.kerf)}</div>
        <div class="sheet-side"><h4>Parts on this sheet</h4><ul class="cuts">${g.parts.map((p) => `<li>${partTag(p.part)}<span class="cut-name">${h(p.part.name || "Unnamed part")}${p.part.rotated ? " <span class=\"label\">Turned</span>" : ""}</span><strong class="cut-size">${sizeU(p.part.originalWidth, p.part.originalHeight)}</strong>${p.count > 1 ? `<span class="label">× ${p.count}</span>` : ""}</li>`).join("")}</ul>
        ${steps ? `<h4>Cut in this order</h4>${settings.trimMargin > 0 ? `<p class="caption">First trim ${lenU(settings.trimMargin)} off all four edges.</p>` : ""}<ol class="steps">${steps.map((s, i) => `<li>${stepText(s, partTag)}</li>`).join("")}</ol>` : ""}</div></div>
    </article>`;
  }

  // ---------- left over ----------

  function leftoverHtml(view, flat) {
    const rows = view.offcuts.map((o) => { const b = flat ? o.sheet : o.board; return `<tr><th scope="row">${flat ? sizeU(o.width, o.height) : lenU(o.length)}</th>${cell("Pieces", CS.number(o.count))}${cell("From", `${named(b, flat ? "Unnamed sheet" : "Unnamed board")}${mat(b)}`, false)}</tr>`; });
    const pieces = rows.length ? table("Offcuts", [[flat ? "Size" : "Length"], ["Pieces", 1], ["Cut from"]], rows) : "<p class=\"muted\">No offcuts worth keeping.</p>";
    const unused = view.unusedStock.map((u) => `<li>${CS.number(u.remaining)} × ${named(u, flat ? "Unnamed sheet" : "Unnamed board")}${mat(u)}, ${flat ? sizeU(u.width, u.height) : lenU(u.length)}</li>`).join("");
    return section("left", "What's left over", `${pieces}${flat && view.thinStrips ? `<p class="caption">Plus ${CS.plural(view.thinStrips, "strip")} narrower than ${lenU(CS.convert(2, "in", S.units))}.</p>` : ""}${unused ? `<h3>Stock you won't need</h3><ul class="plain-list">${unused}</ul>` : ""}`, "Offcuts big enough to keep, largest first.");
  }

  // ---------- how the plan was chosen, and every number ----------

  const details = (title, body) => `<details class="details"><summary>${CS.icon("chevron-right")}<span>${title}</span></summary><div class="details-body">${body}</div></details>`;
  const facts = (list) => `<dl class="facts">${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;

  const PLAN_NAMES = { "user-order": "Your row order", "largest-first": "Longest boards first", "smallest-first": "Shortest boards first", "best-fit-first": "Best fit for each board", "awkward-offcuts-first": "Offcuts first", "full-sheets-last": "Full-size boards last", "priority-first": "“Use first” boards first", "priority-last": "“Use last” boards first", "mixed-priority": "Mix of best fit and your preferences", none: "No plan" };
  const planName = (r) => PLAN_NAMES[r.strategy || r.selectedStrategy] || (r.label || r.selectedLabel || "").replace("Random shuffle", "Random order");
  function whyLinear(view) {
    const body = view.strategies.map((s) => {
      const tried = view.tested.filter((t) => t.profile === s.profile);
      if (!tried.length) return "";
      const r = s.runnerUp, better = r ? [r.unassigned > 0 && !view.missingCount && "fits every part", r.boardsUsed > s.boardsUsed && `uses ${CS.plural(r.boardsUsed - s.boardsUsed, "board")} fewer`, r.materialWaste - s.materialWaste > 1e-6 && `wastes ${lenU(r.materialWaste - s.materialWaste)} less`].filter(Boolean) : [];
      return `<li><strong>${h(tried.length ? S.stock.find((b) => CS.key(b.profile) === s.profile)?.profile || "No material" : s.profile)}</strong>: “${h(planName(s))}” came out best of ${tried.length} plans, with ${CS.plural(s.boardsUsed, "board")}. ${r ? (better.length ? `It ${better.join(" and ")} than the next best, “${h(planName(r))}”.` : `It came out level with “${h(planName(r))}”.`) : ""}</li>`;
    }).join("");
    const top = view.strategies.map((s) => { const tried = view.tested.filter((t) => t.profile === s.profile); return tried.map((t) => `<tr><th scope="row">${h(planName(t))}${t.selected ? " <span class=\"label\">Chosen</span>" : ""}</th>${cell("Material", h(t.profile || "None"), false)}${cell("Boards", CS.number(t.boardsUsed))}${cell("Offcuts", lenU(t.scrap))}${cell("Didn't fit", CS.number(t.unassigned))}</tr>`); }).flat();
    return details("How this plan was chosen", `<p>CutStack fills boards in many different orders and keeps the plan that fits the most parts with the fewest boards and least waste. If you set “When to use” on a board, that comes first. It's a good plan, not always the best possible one.</p><ul class="plain-list">${body}</ul>${top.length ? details("Every plan it tried", table("Plans tried", [["Plan"], ["Material"], ["Boards", 1], ["Offcuts", 1], ["Didn't fit", 1]], top)) : ""}`);
  }
  function whyFlat(view) {
    const goal = CS.GOALS.find(([g]) => g === view.settings.optimizationGoal)?.[1] || "Least waste";
    return details("How this plan was chosen", `<p>CutStack lays the parts out in 35 different orders and keeps the best one${view.hints ? ". You set “When to use” on a sheet, so that decided it, not the goal" : ` for your goal, “${goal}”`}. It's a good plan, not always the best possible one.</p><p>Every cut runs straight from edge to edge, so you can make them all with a table saw, track saw or panel saw.</p>`);
  }
  function numbersLinear(view) {
    const t = view.totals;
    return details("All the numbers", facts([["Total board length", lenU(t.stock)], ["Total part length", lenU(t.used)], ["Lost to the saw", lenU(t.kerf)], ["Offcuts", lenU(t.leftover)], ["Blade width", `${h(S.kerf)} ${S.kerfUnit}`], ["Boards", CS.number(view.buy.count)], ["Parts cut", CS.number(view.placed)], ["Cost", money(view.buy.cost)]]));
  }
  function numbersFlat(view, groups) {
    const t = view.totals;
    const rows = groups.flatMap((g) => g.sheet.placements.map((p) => `<tr><th scope="row">${partTag(p)} ${named(p, "Unnamed part")}</th>${cell("Sheet", span(g))}${cell("Size as placed", sizeU(p.width, p.height))}${cell("From left", lenU(p.x))}${cell("From top", lenU(p.y))}${cell("Turned", p.rotated ? "Yes" : "No", false)}</tr>`));
    return details("All the numbers", facts([["Sheets", CS.number(t.sheetsUsed)], ["Parts cut", CS.number(t.partsPlaced)], ["Parts that didn't fit", CS.number(t.partsUnplaced)], ["Total sheet area", CS.area(t.totalArea, S.units)], ["Total part area", CS.area(t.placedArea, S.units)], ["Not used", `${CS.area(t.totalWaste, S.units)} (${CS.number(t.wastePercent, 1)}%)`], ["Cost", money(t.totalCost)], ["Blade width", lenU(view.settings.kerf)], ["Edge trim", lenU(view.settings.trimMargin)]]))
      + details("Where every part sits", table("Where every part sits", [["Part"], ["Sheet", 1], ["Size as placed", 1], ["From left", 1], ["From top", 1], ["Turned"]], rows));
  }
  const noteHtml = (text) => (text ? `<p class="note">${h(text)}</p>` : "");

  // The print sheet uses the same colours, labels and reasons.
  CS.draw = { layerOn, partIndex, boardColor, partColor, partTag, marker, missingWhy };

  // A size that is cut off reads as a different size, so a label that doesn't fit its part is
  // shortened to what does: without the name, then on two lines, then the number alone.
  CS.fitLabels = (root) => {
    const boxes = CS.$$(".rect-in", root);
    boxes.forEach((b) => b.classList.remove("no-name", "is-split", "no-size"));
    const spills = (b) => { const o = b.getBoundingClientRect(); return o.width > 0 && [...b.children].some((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && (r.left < o.left - 1 || r.right > o.right + 1 || r.top < o.top - 1 || r.bottom > o.bottom + 1); }); };
    ["no-name", "is-split", "no-size"].forEach((step) => boxes.filter(spills).forEach((b) => b.classList.add(step)));
  };

  // ---------- the pages ----------

  CS.linearHtml = (view, notes) => {
    const intro = noteHtml(S.headNotes) + missingHtml(view, false);
    if (!view.groups.length) return intro + leftOut(notes);
    const total = view.buy.count, longest = Math.max(...view.groups.map((g) => g.board.length));
    return `${intro}${headline(view, false)}${leftOut(notes)}${buyHtml(view, false)}
      ${section("cut", "How to cut each board", `<div class="cards">${view.groups.map((g) => boardHtml(g, total, longest)).join("")}</div>`, "Cut each board from left to right. Measure again after every cut, so the blade width never adds up.")}
      ${leftoverHtml(view, false)}<div class="more">${whyLinear(view)}${numbersLinear(view)}</div>${noteHtml(S.footNotes)}`;
  };
  CS.flatHtml = (view) => {
    const intro = missingHtml(view, true);
    if (!view.groups.length) return intro;
    const total = view.buy.count, widest = Math.max(...view.groups.map((g) => Math.max(g.sheet.width, g.sheet.height * 0.75)));
    return `${intro}${headline(view, true)}${buyHtml(view, true)}
      ${section("cut", "How to cut each sheet", `<div class="cards">${view.groups.map((g) => sheetHtml(g, total, widest, view.settings)).join("")}</div>`, "Every cut runs edge to edge. Dashed lines show the cuts.")}
      ${leftoverHtml(view, true)}<div class="more">${whyFlat(view)}${numbersFlat(view, view.groups)}</div>`;
  };
  const leftOut = (notes) => (notes && notes.length ? CS.bannerHtml({ kind: "warning", title: "Some rows aren't in this plan", body: `<ul class="plain-list">${notes.map((n) => `<li>${h(n.text)}</li>`).join("")}</ul>` }) : "");

  // ---------- the same plan as text, for a message or a note ----------

  CS.planText = (view, flat) => {
    const out = [S.projectName || "Cut plan", ""], stock = flat ? "Sheet" : "Board";
    const dims = (b) => (flat ? sizeU(b.width, b.height) : lenU(b.length));
    if (!flat && S.headNotes) out.push(S.headNotes, "");
    if (view.missing.length) { out.push("DIDN'T FIT"); view.missing.forEach((u) => out.push(`- ${u.quantity} x ${u.name || "Unnamed part"}, ${dims(u)}`)); out.push(""); }
    out.push("WHAT TO BUY");
    view.buy.rows.forEach((b) => out.push(`- ${b.count} x ${b.name || `Unnamed ${stock.toLowerCase()}`}${b.profile && CS.key(b.profile) !== CS.key(b.name) ? ` (${b.profile})` : ""}, ${dims(b)}${b.total == null ? "" : `, ${money(b.total)}`}`));
    if (view.buy.unpriced < view.buy.rows.length) out.push(`Total: ${money(view.buy.cost)}${view.buy.unpriced ? " (some prices missing)" : ""}`);
    out.push("", "HOW TO CUT");
    view.groups.forEach((g) => {
      const b = flat ? g.sheet : g.board;
      out.push(`${stock}${g.count > 1 ? "s" : ""} ${span(g)}: ${b.name || stock}, ${dims(b)}${g.count > 1 ? ` (cut ${g.count} the same way)` : ""}`);
      if (flat) g.parts.forEach((p) => out.push(`  - ${p.count} x #${p.number} ${p.part.name || "Part"}, ${sizeU(p.part.originalWidth, p.part.originalHeight)}${p.part.rotated ? ", turned" : ""}`));
      else { g.cuts.forEach((c) => out.push(`  - ${c.count} x #${c.number} ${c.part.name || "Part"}, ${lenU(c.part.length)}`)); out.push(`  Left over: ${g.leftover ? lenU(g.leftover) : "nothing"}`); }
      if (flat && g.steps) g.steps.forEach((s, i) => { const t = document.createElement("div"); t.innerHTML = stepText(s, (p) => `#${partIndex(p) + 1}`); out.push(`  ${i + 1}. ${t.textContent.replace(/\s+/g, " ").trim()}`); });
      out.push("");
    });
    if (!flat && S.footNotes) out.push(S.footNotes);
    return out.join("\n").replace(/\u00a0/g, " ").trim();
  };

  // ---------- wall framing ----------

  CS.framingHtml = (plan) => {
    const roles = CS.FRAMING_ROLES;
    const swatch = (role) => `<span class="part-tag is-dot" style="${CS.partVars(roles[role].color)}"></span>`;
    const walls = plan.sections.map((x, i) => {
      if (!x.valid) return CS.bannerHtml({ kind: "warning", title: `${h(x.name)}: ${h(x.error)}`, actions: `<button type="button" class="btn btn-sm" data-cell="framingSection|${h(x.id)}|${x.col}">Fix</button>` });
      const t = plan.plate || CS.convert(1.5, "in", S.units), H = plan.wallHeight, L = x.length, tops = plan.tops * plan.plate, top = Math.max(0, tops);
      const studH = H - (plan.tops + plan.bottoms) * plan.plate, sw = CS.convert(1.5, "in", S.units);
      const rect = (role, X, Y, w, hh) => `<rect x="${Math.max(0, Math.min(L - w, X))}" y="${Y}" width="${w}" height="${hh}" style="fill:${CS.colorCss(roles[role].color)}"/>`;
      const plates = (role, n, y0) => Array.from({ length: n }, (_, k) => { let at = 0; return x.plates.map((p) => { const r = rect(role, at, y0 + k * t, p, t); at += p; return r; }).join(""); }).join("");
      const ends = Array.from({ length: x.endStudsPerEnd }, (_, k) => rect("end-stud", k * sw, top, sw, studH) + rect("end-stud", L - sw * (k + 1), top, sw, studH)).join("");
      return `<article class="card"><header class="card-head"><h3>${h(x.name)}</h3><p>${lenU(L)} long, cut from ${named(x.stock, "Unnamed board")}${mat(x.stock)}, ${lenU(x.stockLength)}</p></header>
        <svg class="wall" viewBox="0 0 ${L} ${H}" style="aspect-ratio:${L} / ${H};max-width:${Math.min(100, (L / Math.max(...plan.valid.map((v) => v.length))) * 100)}%" role="img" aria-label="${h(x.name)}: ${x.commonStuds} common studs, ${x.endStuds} end studs, ${x.supports.length} splice studs">${plates("top-plate", plan.tops, 0)}${x.studs.slice(1, -1).map((s) => rect("common-stud", s - sw / 2, top, sw, studH)).join("")}${x.supports.map((s) => rect("plate-splice-stud", s - sw / 2, top, sw, studH)).join("")}${ends}${plates("bottom-plate", plan.bottoms, H - plan.bottoms * t)}</svg>
        <p class="caption">${CS.plural(x.commonStuds, "common stud")}, ${CS.plural(x.endStuds, "end stud")}, ${CS.plural(x.supports.length, "splice stud")}. Each plate: ${x.plates.map(lenU).join(" + ")}.${x.supports.length ? ` Splice studs at ${x.supports.map(lenU).join(", ")}.` : ""}</p></article>`;
    }).join("");
    if (!plan.ok) return walls || "";
    const pieces = plan.pieces.reduce((n, p) => n + p.quantity, 0);
    const stat = (k, v, n) => `<div class="stat"><dt>${k}</dt><dd><strong>${v}</strong><span>${n}</span></dd></div>`;
    return `<dl class="stats">${stat("Pieces to cut", CS.number(pieces), `${CS.plural(plan.pieces.length, "different part")}`)}${stat("Stud length", lenU(plan.studLength), "Wall height minus plates")}${stat("Studs", CS.number(plan.totals.common + plan.totals.end + plan.totals.splice), `${plan.totals.common} common, ${plan.totals.end} end, ${plan.totals.splice} splice`)}${stat("Wall length", lenU(plan.totals.length), `${CS.plural(plan.valid.length, "section")}, ${lenU(plan.wallHeight)} high`)}</dl>
      <ul class="legend">${Object.keys(roles).map((r) => `<li>${swatch(r)}${roles[r].name}</li>`).join("")}</ul><div class="cards">${walls}</div>
      ${table("Pieces", [["Piece"], ["Material"], ["Length", 1], ["Quantity", 1]], plan.pieces.map((p) => `<tr><th scope="row">${swatch(p.role)} ${h(p.name)}</th>${cell("Material", h(p.profile || "None"), false)}${cell("Length", lenU(p.length))}${cell("Quantity", `<strong>${CS.number(p.quantity)}</strong>`)}</tr>`))}
      <p class="caption">${CS.number(plan.bottoms)} bottom and ${CS.number(plan.tops)} top ${plan.tops === 1 ? "plate" : "plates"}, studs ${CS.number(plan.spacingIn)} in apart (centre to centre).</p>`;
  };
}());
