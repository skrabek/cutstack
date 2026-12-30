/* CutStack: pages, project actions and running the plan. */
(function () {
  "use strict";
  const CS = window.CS, S = CS.state, h = CS.escape, { $, $$ } = CS;
  const MODES = { linear: ["stock", "component"], flat: ["flatSheet", "flatPart"], framing: ["framingSection"] };
  const modeOf = (sheet) => Object.keys(MODES).find((m) => MODES[m].includes(sheet));
  // One plan per kind of stock. status: none | working | ready | old | error | long
  const plans = { linear: { status: "none" }, flat: { status: "none" } };
  let view = CS.prefs.view === "plan" ? "plan" : "lists";
  let paper = false;

  // ---------- making the plan ----------

  const QUICK_LIMIT = 3000;
  const check = (mode) => (mode === "flat" ? CS.checkFlat(S) : CS.checkLinear(S));
  function stop(mode) {
    const p = plans[mode];
    clearTimeout(p.wait); clearTimeout(p.limit);
    if (p.worker) { p.worker.terminate(); p.worker = null; }
  }
  // After an edit the plan is made again quietly. If that takes too long it stops and waits to be asked.
  function replan(mode, wait = 400) {
    if (mode === "framing") return;
    stop(mode);
    const p = plans[mode];
    p.status = p.result ? "old" : "working"; p.quick = true;
    drawPlanState();
    p.wait = setTimeout(() => run(mode, true), wait);
  }
  function run(mode, quick) {
    const p = plans[mode], { problems, notes, payload } = check(mode);
    stop(mode);
    p.problems = problems; p.notes = notes;
    if (problems.length) { p.status = p.result ? "old" : "none"; drawPlanState(); return false; }
    p.quick = quick; p.progress = 0; p.status = "working";
    drawPlanState();
    const worker = p.worker = new Worker(mode === "flat" ? "flat-stock-worker.js" : "optimizer-worker.js");
    const finish = (result) => {
      stop(mode);
      p.result = result; p.status = "ready";
      p.view = mode === "flat" ? CS.readFlat(result, S) : CS.readLinear(result, S);
      drawPlanState();
      if (S.mode === mode && view === "plan") drawPlan();
      if (!quick) CS.announce(`Cut plan ready. ${CS.planLine(p.view, mode === "flat")}`);
    };
    worker.onmessage = ({ data }) => {
      if (data.type === "progress") { p.progress = data.bestBoards || data.states || data.sheets || 0; if (!quick) drawProgress(p); return; }
      if (data.type === "result") finish(data.result);
      // The board optimizer reports an error when nothing at all can be cut. That is an answer, not a crash.
      else if (mode === "linear") finish({ successful: false, reason: data.reason });
      else { stop(mode); p.status = "error"; p.reason = data.reason; drawPlanState(); if (view === "plan") drawPlan(); }
    };
    worker.onerror = (event) => { event.preventDefault(); stop(mode); p.status = "error"; p.reason = event.message; drawPlanState(); if (view === "plan") drawPlan(); };
    worker.postMessage(payload);
    if (quick) p.limit = setTimeout(() => { stop(mode); p.status = "long"; drawPlanState(); if (view === "plan") drawPlan(); }, QUICK_LIMIT);
    return true;
  }
  function drawProgress(p) { const el = $("#progress"); if (el) el.textContent = p.progress ? `${CS.plural(p.progress, S.mode === "flat" ? "sheet" : "board")} filled so far` : "Trying different orders"; }

  // ---------- the page ----------

  const field = (id, label, control, caption = "", extra = "") => `<div class="field" ${extra}><label for="${id}">${label}</label>${control}<p class="field-note is-error" id="${id}-error" hidden></p>${caption ? `<p class="caption" id="${id}-caption">${caption}</p>` : ""}</div>`;
  const text = (id, value, { number = false, cap = true, list = "" } = {}) => `<input class="input${number ? " is-number" : ""}" type="text" id="${id}" value="${h(value)}" autocomplete="off" ${cap ? `aria-describedby="${id}-caption"` : ""} ${list ? `list="${list}"` : ""}>`;
  const select = (id, options, value, cap = true) => `<select class="select" id="${id}" ${cap ? `aria-describedby="${id}-caption"` : ""}>${options.map(([v, l]) => `<option value="${h(v)}" ${String(v) === String(value) ? "selected" : ""}>${h(l)}</option>`).join("")}</select>`;
  const tick = (id, label, on, caption) => `<div class="field-check"><input type="checkbox" class="checkbox" id="${id}" ${on ? "checked" : ""} aria-describedby="${id}-caption"><div><label for="${id}">${label}</label><p class="caption" id="${id}-caption">${caption}</p></div></div>`;
  const kerfField = (id, value, unit) => `<div class="field"><label for="${id}">Blade width (kerf)</label><div class="joined">${text(id, value, { number: true, list: `${id}-list` })}<select class="select" id="${id}Unit" aria-label="Blade width unit"><option ${unit === "in" ? "selected" : ""}>in</option><option ${unit === "mm" ? "selected" : ""}>mm</option></select></div><datalist id="${id}-list">${(unit === "mm" ? ["0", "3", "4", "5", "6"] : ["0", "1/16", "3/32", "1/8", "3/16", "1/4"]).map((v) => `<option value="${v}">`).join("")}</datalist><p class="field-note is-error" id="${id}-error" hidden></p><p class="caption" id="${id}-caption">The wood each cut turns to dust. Most table saws take ${unit === "mm" ? "3 mm" : "1/8 in"}.</p></div>`;
  const moneyField = () => field("price", "Currency", select("price", CS.PRICE_SYMBOLS.includes(S.priceSymbol) ? CS.PRICE_SYMBOLS.map((p) => [p, p]) : [[S.priceSymbol, S.priceSymbol], ...CS.PRICE_SYMBOLS.map((p) => [p, p])], S.priceSymbol), "Shown beside every price.");
  const fractionField = () => (S.units === "in" ? field("fractions", "Show inches as", select("fractions", [["yes", "Fractions (24 1/2)"], ["no", "Decimals (24.5)"]], CS.prefs.fractions ? "yes" : "no"), "Sizes that aren't an exact 64th stay as decimals.") : "");
  const settingsHead = (n, title, sub) => `<div class="section-head"><div><h2 id="head-settings">${n ? `<span class="step">${n}</span>` : ""}${title}</h2><p>${sub}</p></div></div>`;
  const pasteButton = (sheet) => `<button type="button" class="btn" data-paste-list="${sheet}">${CS.icon("paste")}<span>Paste a list</span></button>`;

  function listsHtml() {
    if (S.mode === "linear") {
      return `${CS.gridSection("stock", 1, `<button type="button" class="btn" data-lengths aria-haspopup="menu" aria-expanded="false"><span>Add a common length</span>${CS.icon("triangle-down")}</button>`)}
        ${CS.gridSection("component", 2, pasteButton("component"))}
        <section class="section" aria-labelledby="head-settings">${settingsHead(3, "Saw and settings", "Check the blade width. The rest can stay as it is.")}
          <div class="fields">${kerfField("kerf", S.kerf, S.kerfUnit)}${moneyField()}${fractionField()}</div>
          <details class="details" ${S.headNotes || S.footNotes ? "open" : ""}><summary>${CS.icon("chevron-right")}<span>Notes on the cut plan</span></summary><div class="details-body fields is-wide">
            ${field("headNotes", "Note at the top", `<textarea class="input" id="headNotes" rows="3">${h(S.headNotes)}</textarea>`)}${field("footNotes", "Note at the end", `<textarea class="input" id="footNotes" rows="3">${h(S.footNotes)}</textarea>`)}</div></details></section>`;
    }
    if (S.mode === "flat") {
      const f = S.flat.settings;
      return `${CS.gridSection("flatSheet", 1, "")}${CS.gridSection("flatPart", 2, pasteButton("flatPart"))}
        <section class="section" aria-labelledby="head-settings">${settingsHead(3, "Saw and settings", "Check the blade width. The rest can stay as it is.")}
          <div class="fields">${kerfField("flatKerf", f.kerf, f.kerfUnit)}${field("flatTrim", `Edge trim (${S.units})`, text("flatTrim", f.trimMargin, { number: true }), "Cut off all four edges first, to remove damage.")}
            ${field("goal", "Aim for", select("goal", CS.GOALS, f.optimizationGoal), S.flat.sheets.some((r) => r.stockPreference !== "auto") ? "Not used now, because a sheet has “When to use” set." : "What matters most when there's a choice.")}${moneyField()}${fractionField()}</div>
          ${tick("turning", "Let parts turn to fit", f.allowRotation, "Turn this off to keep every part the way you typed it. You can also decide for each part.")}</section>`;
    }
    const w = S.framing.settings;
    return `<section class="section" aria-labelledby="head-settings">${settingsHead(1, "Wall", "Sizes that are the same for every section.")}
        <div class="fields">${field("wallHeight", `Finished wall height (${S.units})`, text("wallHeight", w.wallHeight, { number: true }), "Floor to top, with all the plates.")}${field("studSpacing", "Stud spacing", select("studSpacing", [[16, "16 in apart"], [24, "24 in apart"]], w.studSpacing), "Measured centre to centre.")}
        ${field("plateThickness", `Plate thickness (${S.units})`, text("plateThickness", w.plateThickness, { number: true }), "A 2x4 is 1 1/2 in thick.")}${field("bottomPlateCount", "Bottom plates", text("bottomPlateCount", w.bottomPlateCount, { number: true }), "Usually 1.")}${field("topPlateCount", "Top plates", text("topPlateCount", w.topPlateCount, { number: true }), "Usually 2.")}
        ${field("framingProfile", "Usual stud material", text("framingProfile", w.profile), "New sections use the first board with this material.")}</div>
        ${tick("addSpliceSupport", "Add a stud under every plate joint", w.addSpliceSupport !== false, "Only where a joint doesn't already land on a stud.")}</section>
      ${S.stock.length ? "" : CS.bannerHtml({ kind: "info", title: "Add a board first", body: "<p>Studs and plates are cut from your Boards list. Add the length you'll buy, then come back.</p>", actions: "<button type=\"button\" class=\"btn btn-sm\" data-mode=\"linear\">Go to Boards</button>" })}
      ${CS.gridSection("framingSection", 2, "")}
      <section class="section" aria-labelledby="head-pieces"><div class="section-head"><div><h2 id="head-pieces"><span class="step">3</span>Pieces</h2><p>What these walls need. Add them to your parts, then make the cut plan under Boards.</p></div></div><div id="framing"></div>
        <div class="grid-foot"><button type="button" class="btn btn-primary" data-add-framing>Add to parts</button></div>
        ${tick("replaceGenerated", "Replace the framing pieces I added before", w.replaceGenerated !== false, "Turn this off to add these to them instead.")}</section>`;
  }

  function draw() {
    document.title = S.projectName ? `${S.projectName} – CutStack` : "CutStack: cut lists for boards and sheets";
    $$("[data-mode]", $("#modes")).forEach((a) => { if (a.dataset.mode === S.mode) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    $("#units").innerHTML = CS.UNITS.map(([u, l]) => `<option value="${u}" ${u === S.units ? "selected" : ""}>${l}</option>`).join("");
    const showing = S.mode === "framing" ? "lists" : view;
    $("#views").innerHTML = S.mode === "framing" ? "" : CS.segmented("view", [["lists", "Lists"], ["plan", "Cut plan"]], showing, "Show");
    $("#lists").hidden = showing !== "lists"; $("#plan").hidden = showing !== "plan";
    if (showing === "lists") {
      $("#lists").innerHTML = listsHtml();
      MODES[S.mode].forEach((sheet) => { CS.drawGrid(sheet); CS.drawExtraButton(sheet); });
      if (S.mode === "framing") drawFraming();
      $("#plan").innerHTML = "";
    } else { $("#lists").innerHTML = ""; drawPlan(); }
    drawWelcome();
    drawHeader();
    drawPlanState();
  }
  function drawWelcome() {
    const empty = !S.stock.length && !S.components.length && !S.flat.sheets.length && !S.flat.parts.length && S.mode !== "framing" && view === "lists";
    $("#welcome").innerHTML = empty ? `<div class="welcome"><div><h2>Turn what you have into what you need</h2><p>List your ${S.mode === "flat" ? "sheets" : "boards"} and the parts you want. CutStack works out what to buy and how to cut it.</p></div><button type="button" class="btn" data-sample>Try the sample project</button></div>` : "";
  }
  function drawHeader() {
    const saved = CS.isSaved(), blank = !S.projectName && !S.stock.length && !S.components.length && !S.flat.sheets.length && !S.flat.parts.length;
    $("#project-name").textContent = S.projectName || "Untitled project";
    $("#save-state").textContent = blank ? "" : saved ? "Saved" : CS.prefs.projectId && S.projectName ? "Changes not saved" : "Draft, kept in this browser";
    $("#undo").disabled = !CS.history.canUndo; $("#redo").disabled = !CS.history.canRedo;
  }

  // The bar at the bottom of the lists: the answer so far, or what is missing.
  function drawPlanState() {
    const bar = $("#answer");
    const p = plans[S.mode];
    bar.hidden = S.mode === "framing" || view !== "lists";
    if (bar.hidden) { if (p && view === "plan") drawOldNote(p); return; }
    const flat = S.mode === "flat", { problems } = check(S.mode);
    const empty = problems.length && problems.every((x) => x.add);
    let line, kind = "";
    if (problems.length) line = empty ? (problems.length === 2 ? `Add ${flat ? "sheets" : "boards"} and parts to see the plan` : problems[0].text) : `${CS.plural(problems.length, "thing")} to fix. ${problems[0].text}`;
    else if (p.status === "ready") { line = CS.planLine(p.view, flat); kind = p.view.missingCount || !p.view.ok ? "critical" : "success"; }
    else if (p.status === "long") line = "This is a big list. Make the plan when you're ready.";
    else if (p.status === "error") { line = "The plan couldn't be made."; kind = "critical"; }
    else line = "Working out the plan…";
    if (problems.length && !empty) kind = "warning";
    const icon = { critical: "stop", warning: "alert", success: "check-circle" }[kind];
    bar.className = `answer ${kind ? `is-${kind}` : ""}`;
    const htmlLine = `${icon ? CS.icon(icon) : ""}<span>${h(line)}</span>`;
    if ($("#answer-line").innerHTML !== htmlLine) $("#answer-line").innerHTML = htmlLine;
    const button = $("#answer-go");
    button.textContent = problems.length && !empty ? "Show me" : p.status === "ready" ? "View cut plan" : "Make cut plan";
    button.disabled = false;
  }

  function problemsHtml(problems) {
    const word = S.mode === "flat" ? "sheets" : "boards";
    if (problems.length && problems.every((x) => x.add)) return `<div class="blankslate is-boxed"><span class="blankslate-icon">${CS.icon("tools", 24)}</span><h2>No cut plan yet</h2><p>Add your ${word} and the parts you need. The plan makes itself.</p><button type="button" class="btn btn-primary" data-go-lists>Go to lists</button></div>`;
    return CS.bannerHtml({ kind: "warning", title: problems.length === 1 ? "One thing to fix before there's a plan" : `${problems.length} things to fix before there's a plan`, body: `<ul class="plain-list">${problems.map((x) => `<li>${x.sheet ? `<button type="button" class="link" data-cell="${x.sheet}|${h(x.rowId)}|${x.col}">${h(x.text)}</button>` : x.field ? `<button type="button" class="link" data-field="${x.field}">${h(x.text)}</button>` : h(x.text)}</li>`).join("")}</ul>` });
  }
  function drawPlan() {
    const p = plans[S.mode], flat = S.mode === "flat", box = $("#plan");
    if (!p) return;
    const { problems, notes } = check(S.mode);
    if (problems.length) { box.innerHTML = problemsHtml(problems); return; }
    if (p.status === "working" && !(p.quick && p.view)) {
      box.innerHTML = `<div class="blankslate is-boxed"><span class="spinner" aria-hidden="true"></span><h2>Working out your cut plan</h2><p id="progress">Trying different orders</p><button type="button" class="btn" data-cancel>Cancel</button></div>`;
      return;
    }
    if (p.status === "error") { box.innerHTML = CS.bannerHtml({ kind: "critical", title: "The plan couldn't be made", body: `<p>${h(p.reason || "Something went wrong.")} Your lists are safe.</p>`, actions: "<button type=\"button\" class=\"btn btn-sm\" data-run>Try again</button>" }); return; }
    if (!p.view || (p.status === "long" && !p.result)) {
      box.innerHTML = `<div class="blankslate is-boxed"><span class="blankslate-icon">${CS.icon("tools", 24)}</span><h2>${p.status === "long" ? "This is a big list" : "No cut plan yet"}</h2><p>${p.status === "long" ? "Working it out may take a while. You can cancel at any time." : "Make a plan from your lists."}</p><button type="button" class="btn btn-primary" data-run>Make cut plan</button></div>`;
      return;
    }
    const layers = flat ? `<button type="button" class="btn" data-labels>${CS.icon("eye")}<span>Labels on the drawing</span></button>` : "";
    const open = $$("details[open] > summary", box).map((s) => s.textContent);
    box.innerHTML = `<div class="plan-actions no-print"><button type="button" class="btn" data-print>${CS.icon("file")}<span>Print</span></button><button type="button" class="btn" data-copy>${CS.icon("copy")}<span>Copy as text</span></button>${layers}<button type="button" class="btn btn-invisible" data-fractions>Fraction chart</button></div>
      <div id="old-note"></div>
      ${flat ? CS.flatHtml(p.view) : CS.linearHtml(p.view, notes)}`;
    $$("details > summary", box).forEach((s) => { if (open.includes(s.textContent)) s.parentElement.open = true; });
    drawOldNote(p);
    if (flat) CS.fitLabels(box);
  }
  new ResizeObserver(() => { if (S.mode === "flat" && view === "plan" && !paper) CS.fitLabels($("#plan")); }).observe($("#plan"));
  function drawOldNote(p) {
    const note = $("#old-note");
    if (!note) return;
    const old = p.status === "old" || p.status === "long";
    const html = old ? CS.bannerHtml({ kind: "warning", title: "Your lists have changed since this plan", body: "<p>It may not match what you need now.</p>", actions: "<button type=\"button\" class=\"btn btn-sm\" data-run>Update plan</button>" }) : "";
    if (note.dataset.old !== String(old)) { note.dataset.old = String(old); note.innerHTML = html; }
  }

  let framing = null;
  function drawFraming() {
    framing = CS.buildFraming(S);
    ["wallHeight", "plateThickness"].forEach((id) => setFieldError(id, framing.problems.find((x) => x.field === id)?.text));
    $("#framing").innerHTML = CS.framingHtml(framing);
    const button = $("[data-add-framing]");
    button.disabled = !framing.ok;
    button.textContent = framing.ok ? `Add ${CS.plural(framing.pieces.length, "part")} to Boards` : "Add to parts";
  }

  // ---------- keeping up with edits ----------

  let settle;
  CS.onEdit = (sheet, { replan: again = true, recolor = false } = {}) => {
    CS.autosave();
    drawHeader(); drawWelcome();
    if (sheet) CS.drawExtraButton(sheet);
    // A change to stock materials can fix or break the match on parts.
    if (sheet === "stock") CS.patchNotes("component");
    if (sheet === "flatSheet") CS.patchNotes("flatPart");
    if (S.mode === "framing") { clearTimeout(settle); settle = setTimeout(drawFraming, 0); }
    const mode = sheet ? modeOf(sheet) : S.mode;
    if (recolor && view === "plan") drawPlan();
    if (again && mode !== "framing") replan(mode);
  };
  function restored(message) {
    ["linear", "flat"].forEach((m) => { plans[m].result = plans[m].view = null; replan(m, 0); });
    draw();
    CS.autosave();
    if (message) CS.announce(message);
  }
  // A result belongs to the units it was made in, so undo and unit changes redraw everything.
  CS.undo = () => { const what = CS.history.undo(); if (what) { CS.clearNotice(); restored(`Undone: ${what}`); } };
  CS.redo = () => { const what = CS.history.redo(); if (what) { CS.clearNotice(); restored(`Redone: ${what}`); } };

  // ---------- settings ----------

  function setFieldError(id, message) {
    const el = $(`#${id}`), note = $(`#${id}-error`);
    if (!el || !note) return;
    note.hidden = !message;
    note.innerHTML = message ? `${CS.icon("alert", 12)}${h(message)}` : "";
    if (message) { el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", `${id}-error ${id}-caption`); } else { el.removeAttribute("aria-invalid"); el.setAttribute("aria-describedby", `${id}-caption`); }
  }
  const kerfOk = (v) => { const n = CS.parseFraction(v); return Number.isFinite(n) && n >= 0; };
  // Changing the unit keeps the blade the same: 1/8 in becomes 3.175 mm, not 0.
  function convertKerf(value, from, to) {
    const n = CS.parseFraction(value);
    if (!Number.isFinite(n) || from === to) return value;
    const v = CS.convert(n, from, to);
    return to === "in" ? CS.toFraction(v) || String(Math.round(v * 1e4) / 1e4) : String(Math.round(v * 1e4) / 1e4);
  }
  const set = {
    kerf: (v) => { S.kerf = v.trim(); setFieldError("kerf", kerfOk(v) ? "" : "Enter a number or fraction, such as 1/8."); },
    kerfUnit: (v) => { S.kerf = convertKerf(S.kerf, S.kerfUnit, v); S.kerfUnit = v; return "draw"; },
    flatKerf: (v) => { S.flat.settings.kerf = v.trim(); setFieldError("flatKerf", kerfOk(v) ? "" : "Enter a number or fraction, such as 1/8."); },
    flatKerfUnit: (v) => { const f = S.flat.settings; f.kerf = convertKerf(f.kerf, f.kerfUnit, v); f.kerfUnit = v; return "draw"; },
    flatTrim: (v) => { S.flat.settings.trimMargin = v.trim() || "0"; setFieldError("flatTrim", Number.isFinite(CS.parseLength(v.trim() || "0", S.units)) ? "" : "Enter a length, or 0 for none."); },
    turning: (v) => { S.flat.settings.allowRotation = v; },
    goal: (v) => { S.flat.settings.optimizationGoal = v; },
    price: (v) => { S.priceSymbol = v; return "draw"; },
    headNotes: (v) => { S.headNotes = v; }, footNotes: (v) => { S.footNotes = v; },
    wallHeight: (v) => { S.framing.settings.wallHeight = v.trim(); }, plateThickness: (v) => { S.framing.settings.plateThickness = v.trim(); },
    studSpacing: (v) => { S.framing.settings.studSpacing = v; }, framingProfile: (v) => { S.framing.settings.profile = v.trim(); },
    bottomPlateCount: (v) => plates("bottomPlateCount", v), topPlateCount: (v) => plates("topPlateCount", v),
    addSpliceSupport: (v) => { S.framing.settings.addSpliceSupport = v; }, replaceGenerated: (v) => { S.framing.settings.replaceGenerated = v; },
  };
  function plates(id, v) {
    const n = Number(v);
    const ok = /^\s*\d+\s*$/.test(v) && n <= 20;
    setFieldError(id, ok ? "" : "Use a whole number from 0 to 20.");
    if (ok) S.framing.settings[id] = n;
  }

  function changeUnits(to) {
    const from = S.units;
    if (from === to) return;
    CS.history.push("change units");
    ["linear", "flat"].forEach((m) => stop(m));
    CS.convertProject(to);
    ["linear", "flat"].forEach((mode) => {
      const p = plans[mode];
      if (!p.result || p.status !== "ready") { p.result = p.view = null; replan(mode, 0); return; }
      CS.convertResult(p.result, mode, from, to);
      p.view = mode === "flat" ? CS.readFlat(p.result, S) : CS.readLinear(p.result, S);
    });
    CS.autosave();
    draw();
    CS.announce(`Now in ${CS.UNITS.find(([u]) => u === to)[1].toLowerCase()}. Every length was converted.`);
  }

  // ---------- projects ----------

  function open(data, id, message, name) {
    CS.setProject(name ? { ...data, projectName: name } : data);
    CS.setPref("projectId", id || null);
    if (id) CS.markSaved();
    CS.history.clear(); CS.clearSelected();
    CS.autosave();
    view = "lists";
    restored();
    if (message) CS.notice("success", message);
  }
  const isEmpty = () => !S.stock.length && !S.components.length && !S.flat.sheets.length && !S.flat.parts.length;

  async function save() {
    const current = CS.savedProjects().find((p) => p.id === CS.prefs.projectId);
    if (current && CS.key(current.name) === CS.key(S.projectName)) { store(S.projectName); return; }
    saveAs();
  }
  async function saveAs() {
    let name = "";
    const ok = await CS.dialog({
      title: "Save project",
      body: `<div class="field"><label for="save-name">Project name</label><input class="input" id="save-name" value="${h(S.projectName)}" maxlength="120" autocomplete="off" aria-describedby="save-caption save-error"><p class="field-note is-error" id="save-error" hidden></p><p class="caption" id="save-caption">Saved in this browser, on this device. Leave it blank for “Untitled Project”.</p></div>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Save", kind: "primary", value: true, run: (form) => { name = $("#save-name", form).value.trim() || "Untitled Project"; } }],
    });
    if (!ok) return;
    const other = CS.findSaved(name, CS.prefs.projectId);
    if (other && !(await CS.confirm({ title: "Replace saved project?", body: `You already have a project called “${other.name}”. Saving replaces it with this one.`, confirm: "Replace" }))) return;
    store(name);
  }
  function store(name) {
    if (!CS.saveAs(name)) { CS.notice("critical", "The project couldn't be saved", { body: "This browser's storage is full or turned off. Export the project to a file instead.", action: { label: "Export", run: exportOne } }); return; }
    draw();
    CS.notice("success", `Saved “${name}”`, { body: "It's in this browser. Open it any time from Open." });
  }
  async function startNew() {
    if (!isEmpty() && !CS.isSaved() && !(await CS.confirm({ title: "Start a new project?", body: "This project has changes that aren't saved. They will be lost.", confirm: "Start new" }))) return;
    open({ ...CS.blankProject(), mode: S.mode, units: S.units, priceSymbol: S.priceSymbol }, null);
    CS.clearNotice();
    CS.announce("New project");
    $("#main").focus({ preventScroll: true });
  }

  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); };
  const summary = (d) => { const l = d.linear || {}, f = d.flat || {}, parts = (l.componentRows || d.components || []).length, flat = (f.partRows || []).filter((r) => r.name || r.width).length; return [parts && `${CS.plural(parts, "board part")}`, flat && `${CS.plural(flat, "sheet part")}`].filter(Boolean).join(", ") || "No parts yet"; };
  function openDialog() {
    const body = () => { const list = CS.savedProjects(); return list.length ? `<ul class="project-list">${list.map((p) => `<li data-id="${h(p.id)}"><button type="button" class="project-open" data-open><strong>${h(p.name)}</strong><span>${summary(p.data)}. ${when(p.updatedAt)}</span></button><button type="button" class="btn btn-invisible btn-icon" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More actions for ${h(p.name)}">${CS.icon("kebab-horizontal")}</button></li>`).join("")}</ul>` : "<div class=\"blankslate\"><h3>No saved projects</h3><p>Save a project and it shows up here.</p></div>"; };
    CS.dialog({
      title: "Open a project", body: `<div id="projects">${body()}</div>`, wide: true,
      buttons: [{ label: "Import a file", value: "import" }, { label: "Close", value: null }],
      onOpen: (el, close) => {
        const redraw = (id) => { $("#projects", el).innerHTML = body(); const back = id && $(`[data-id="${CSS.escape(id)}"] [data-more]`, el); (back || $(".project-open", el) || $("[data-close]", el)).focus(); };
        el.addEventListener("click", async (event) => {
          const li = event.target.closest("li[data-id]");
          if (!li) return;
          const project = CS.savedProjects().find((p) => p.id === li.dataset.id);
          if (event.target.closest("[data-open]")) {
            if (!isEmpty() && !CS.isSaved() && !(await CS.confirm({ title: "Open without saving?", body: "This project has changes that aren't saved. They will be lost.", confirm: "Open anyway" }))) return;
            close(null);
            open(project.data, project.id, `Opened “${project.name}”`, project.name);
          } else if (event.target.closest("[data-more]")) {
            CS.menu(event.target.closest("[data-more]"), [
              { label: "Rename", icon: "pencil", run: async () => { await rename(project); redraw(project.id); } },
              { label: "Export to a file", icon: "download", run: () => download([project], project.name) },
              "-",
              { label: "Delete", icon: "trash", danger: true, run: async () => {
                if (!(await CS.confirm({ title: "Delete project?", body: `“${project.name}” will be deleted from this browser. You can't undo this.`, confirm: "Delete" }))) return;
                CS.setSavedProjects(CS.savedProjects().filter((p) => p.id !== project.id));
                if (CS.prefs.projectId === project.id) CS.setPref("projectId", null);
                drawHeader(); redraw(); CS.announce("Project deleted");
              } },
            ]);
          }
        });
      },
    }).then((value) => { if (value === "import") pickFile(); });
  }
  function rename(project) {
    return CS.dialog({
      title: "Rename project",
      body: `<div class="field"><label for="new-name">Project name</label><input class="input" id="new-name" value="${h(project.name)}" maxlength="120" autocomplete="off" aria-describedby="new-name-error"><p class="field-note is-error" id="new-name-error" hidden></p></div>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Rename", kind: "primary", run: (form) => {
        const el = $("#new-name", form), name = el.value.trim(), clash = CS.findSaved(name, project.id), note = $("#new-name-error", form);
        if (!name || clash) { note.hidden = false; note.innerHTML = `${CS.icon("alert", 12)}${name ? "Another project has this name." : "Enter a name."}`; el.setAttribute("aria-invalid", "true"); el.focus(); return false; }
        CS.setSavedProjects(CS.savedProjects().map((p) => (p.id === project.id ? { ...p, name, updatedAt: new Date().toISOString(), data: { ...p.data, projectName: name } } : p)));
        if (CS.prefs.projectId === project.id) { const was = CS.isSaved(); S.projectName = name; if (was) CS.markSaved(); CS.autosave(); draw(); }
        return true;
      } }],
    });
  }

  function download(projects, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([CS.exportFile(projects)], { type: "application/json" }));
    a.download = `${String(name).replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "cutstack"}.cutstack.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    CS.announce("Exported");
  }
  const exportOne = () => download([{ name: S.projectName || "Untitled Project", updatedAt: new Date().toISOString(), data: CS.getProject() }], S.projectName || "Untitled project");
  function exportAll() { const all = CS.savedProjects(); if (all.length) download(all, "CutStack projects"); else CS.notice("info", "No saved projects to export"); }
  const pickFile = () => $("#file").click();
  async function importFile(file) {
    const found = file ? CS.readProjectFile(await file.text()) : [];
    if (!found.length) { CS.notice("critical", "That file has no CutStack projects in it", { body: "Choose a file exported from CutStack. Your current project hasn't changed." }); return; }
    const added = CS.addImported(found);
    if (added.length === 1 && (isEmpty() || CS.isSaved())) { open(added[0].data, added[0].id, `Imported “${added[0].name}”`); return; }
    CS.notice("success", `Imported ${CS.plural(added.length, "project")}`, { body: "Added to your saved projects. Your current project hasn't changed.", action: { label: "Open", run: openDialog } });
  }

  // ---------- pasting a list of parts ----------

  function readList(sheet, raw) {
    const flat = sheet === "flatPart", bad = [], rows = [];
    raw.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const cells = (line.includes("\t") ? line.split("\t") : line.split(/,\s/.test(line) ? /,\s+/ : ",")).map((c) => c.trim());
      if (/^(name|part)$/i.test(cells[0])) return;
      const sizes = flat ? 2 : 1, withMaterial = cells.length >= sizes + 3;
      const at = withMaterial ? 2 : 1;
      const numbers = cells.slice(at, at + sizes).map((c) => CS.parseLength(c, S.units)), quantity = parseInt(cells[at + sizes], 10);
      if (numbers.length < sizes || numbers.some((n) => !(n > 0)) || !(quantity > 0)) { bad.push(i + 1); return; }
      const values = { name: cells[0], profile: withMaterial ? cells[1] : "", quantity };
      rows.push(flat ? { ...values, width: numbers[0], height: numbers[1] } : { ...values, length: numbers[0] });
    });
    return { rows, bad };
  }
  async function pasteList(sheet) {
    const flat = sheet === "flatPart", dims = flat ? "Width, Height" : "Length";
    let result = { rows: [], bad: [] };
    const ok = await CS.dialog({
      title: "Paste a list of parts", wide: true,
      body: `<div class="field"><label for="list-text">Parts, one on each line</label><textarea class="input is-code" id="list-text" rows="8" aria-describedby="list-caption" spellcheck="false"></textarea><p class="caption" id="list-caption">Copy the cells from a spreadsheet in this order: Name, Material, ${dims}, Quantity. You can leave Material out. Commas work too.</p></div><div id="list-preview" aria-live="polite"></div>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Add parts", kind: "primary", value: true, run: (form) => {
        if (result.rows.length) return true;
        $("#list-preview", form).innerHTML = CS.bannerHtml({ kind: "critical", title: "No parts found", body: `<p>Each line needs a name, ${flat ? "a width, a height" : "a length"} and a quantity.</p>` });
        $("#list-text", form).focus();
        return false;
      } }],
      onOpen: (el) => {
        const box = $("#list-text", el);
        const preview = () => {
          result = readList(sheet, box.value);
          const shown = result.rows.slice(0, 5);
          $("#list-preview", el).innerHTML = !box.value.trim() ? "" : `<p><strong>${CS.plural(result.rows.length, "part")} ready to add.</strong>${result.bad.length ? ` <span class="field-note is-error">${CS.icon("alert", 12)}Can't read line ${result.bad.slice(0, 8).join(", ")}.</span>` : ""}</p>${shown.length ? `<ul class="plain-list">${shown.map((r) => `<li>${r.quantity} × ${h(r.name || "Unnamed part")}${r.profile ? ` (${h(r.profile)})` : ""}, ${flat ? `${CS.length(r.width, S.units, CS.prefs)} × ${CS.length(r.height, S.units, CS.prefs)}` : CS.length(r.length, S.units, CS.prefs)} ${S.units}</li>`).join("")}${result.rows.length > 5 ? `<li>and ${result.rows.length - 5} more</li>` : ""}</ul>` : ""}`;
        };
        box.addEventListener("input", preview);
      },
    });
    if (!ok) return;
    CS.history.push("paste list");
    result.rows.forEach((r) => CS.rows(sheet).push(CS.makeRow[sheet](r)));
    CS.drawGrid(sheet);
    CS.onEdit(sheet);
    CS.notice("success", `Added ${CS.plural(result.rows.length, "part")}`, { body: result.bad.length ? `${CS.plural(result.bad.length, "line")} couldn't be read and ${result.bad.length === 1 ? "was" : "were"} left out.` : "", action: { label: "Undo", run: CS.undo } });
  }

  // ---------- small dialogs ----------

  const fractionChart = () => CS.dialog({
    title: "Fraction chart",
    body: `<table class="table" aria-label="Inch fractions"><thead><tr><th scope="col">Inches</th><th scope="col" class="is-number">Decimal</th><th scope="col" class="is-number">Millimetres</th></tr></thead><tbody>${Array.from({ length: 31 }, (_, i) => (i + 1) / 32).filter((v) => v * 16 % 1 === 0 || v < 0.2).map((v) => `<tr><th scope="row">${CS.toFraction(v)}</th><td class="is-number">${v}</td><td class="is-number">${CS.number(v * 25.4, 2)}</td></tr>`).join("")}</tbody></table>`,
  });
  function layerDialog() {
    const doc = S.flat.documentation;
    CS.dialog({
      title: "Labels on the drawing", body: `<fieldset class="ticks"><legend class="caption">Applies to every sheet, unless you change one sheet on its own.</legend>${CS.LAYERS.map(([k, l]) => `<label class="tick"><input type="checkbox" class="checkbox" data-layer="${k}" ${doc.layers[k] ? "checked" : ""}><span>${l}</span></label>`).join("")}</fieldset>`,
      buttons: [{ label: "Reset", value: "reset" }, { label: "Done", kind: "primary", value: null }],
      onOpen: (el) => el.addEventListener("change", (e) => { doc.layers[e.target.dataset.layer] = e.target.checked; CS.autosave(); drawPlan(); }),
    }).then((v) => { if (v !== "reset") return; S.flat.documentation = CS.defaultDocumentation(); CS.autosave(); drawPlan(); drawHeader(); CS.announce("Labels reset for every sheet"); });
  }
  function sheetLayerDialog(id, name) {
    const all = S.flat.documentation.sheetOverrides;
    CS.dialog({
      title: `Labels for ${name}`, body: `<div class="layer-list">${CS.LAYERS.map(([k, l]) => { const v = all[id]?.[k]; return `<div class="layer-row"><label for="own-${k}">${l}</label><select class="select" id="own-${k}" data-own="${k}"><option value="">Same as the rest (${S.flat.documentation.layers[k] ? "shown" : "hidden"})</option><option value="on" ${v === true ? "selected" : ""}>Show</option><option value="off" ${v === false ? "selected" : ""}>Hide</option></select></div>`; }).join("")}</div>`,
      buttons: [{ label: "Reset", value: "reset" }, { label: "Done", kind: "primary", value: null }],
      onOpen: (el) => el.addEventListener("change", (e) => {
        const own = all[id] || (all[id] = {}), k = e.target.dataset.own;
        if (e.target.value) own[k] = e.target.value === "on"; else delete own[k];
        if (!Object.keys(own).length) delete all[id];
        CS.autosave(); drawPlan();
      }),
    }).then((v) => { if (v === "reset") { delete all[id]; CS.autosave(); drawPlan(); } const back = $(`[data-sheet-labels="${CSS.escape(id)}"]`); if (back) back.focus(); });
  }

  // ---------- printing ----------

  const root = document.documentElement;
  const paperSize = () => (CS.PAPERS[CS.prefs.paper] ? CS.prefs.paper : CS.defaultPaper());
  const pageRule = document.head.appendChild(document.createElement("style"));
  // Lays out the pages. Paper is always light, whatever the screen shows.
  function makePages() {
    const p = plans[S.mode], box = $("#paper");
    if (!p || !p.view) return 0;
    root.setAttribute("data-color-mode", "light");
    const { el, count } = CS.printPages(p.view, S.mode === "flat", { paper: paperSize(), grey: CS.prefs.printColour === false, notes: p.notes, old: p.status === "old" || p.status === "long" });
    box.replaceChildren(el);
    pageRule.textContent = `@page { size: ${CS.PAPERS[paperSize()].w}mm ${CS.PAPERS[paperSize()].h}mm; margin: 0; }`;
    document.body.classList.add("has-pages");
    return count;
  }
  function dropPages() {
    if (paper) return;
    document.body.classList.remove("has-pages");
    $("#paper").replaceChildren(); pageRule.textContent = "";
    root.setAttribute("data-color-mode", CS.prefs.theme);
  }
  // Ctrl+P prints the same pages from anywhere in the app.
  window.addEventListener("beforeprint", () => { if (!paper) makePages(); });
  window.addEventListener("afterprint", dropPages);
  function fitPaper() { if (paper) $("#paper").style.setProperty("--paper-zoom", Math.min(1, (root.clientWidth - 32) / ((CS.PAPERS[paperSize()].w * 96) / 25.4))); }
  window.addEventListener("resize", fitPaper);
  function drawPaper() {
    const count = makePages();
    $("#paper-count").textContent = CS.plural(count, "page");
    $("#paper-options").innerHTML = CS.segmented("paper", Object.entries(CS.PAPERS).map(([k, v]) => [k, v.name]), paperSize(), "Paper size") + CS.segmented("ink", [["colour", "Colour"], ["grey", "Black and white"]], CS.prefs.printColour === false ? "grey" : "colour", "Ink");
    fitPaper();
  }
  function preview(on) {
    paper = on;
    document.body.classList.toggle("is-paper", on);
    $("#paper-bar").hidden = !on;
    if (on) { drawPaper(); $("#paper-print").focus(); window.scrollTo(0, 0); } else { dropPages(); const b = $("[data-print]"); if (b) b.focus(); }
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && paper) preview(false); });
  async function copyText() {
    const p = plans[S.mode], textOut = CS.planText(p.view, S.mode === "flat");
    try { await navigator.clipboard.writeText(textOut); CS.notice("success", "Copied the cut plan"); } catch {
      CS.dialog({ title: "Copy the cut plan", wide: true, body: `<div class="field"><label for="copy-text">Your browser didn't allow copying. Select the text and copy it.</label><textarea class="input is-code" id="copy-text" rows="14" readonly>${h(textOut)}</textarea></div>` });
    }
  }

  // ---------- more menu, theme, install ----------

  function setTheme(theme) { CS.setPref("theme", theme); root.setAttribute("data-color-mode", theme); themeColor(); }
  function themeColor() { const meta = $("meta[name=theme-color]"); if (meta) meta.content = getComputedStyle(document.body).backgroundColor; }
  function moreMenu(button) {
    CS.menu(button, [
      { label: "Save as", icon: "file", run: saveAs },
      { label: "Export this project", icon: "download", run: exportOne },
      { label: "Export all saved projects", icon: "download", run: exportAll },
      { label: "Import a file", icon: "upload", run: pickFile },
      "-", { heading: "Appearance" },
      ...[["auto", "Same as device"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => ({ label: l, checked: CS.prefs.theme === v, run: () => setTheme(v) })),
      "-",
      { label: "Fraction chart", icon: "table", run: fractionChart },
      { label: "How it works", icon: "light-bulb", href: "how-it-works.html" },
      { label: "Support CutStack", icon: "heart", href: "support.html" },
      { label: "What's new", icon: "note", href: "changelog.html" },
      { label: "Privacy", icon: "lock", href: "privacy.html" },
      { label: "Send feedback", icon: "mail", href: "mailto:hello@skrabek.com?subject=CutStack%20feedback" },
    ]);
  }
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); installPrompt = event; $("#install").hidden = false; });
  window.addEventListener("appinstalled", () => { $("#install").hidden = true; });

  // ---------- going places ----------

  function setMode(mode) { if (mode === S.mode) return; S.mode = mode; CS.autosave(); CS.clearNotice(); draw(); window.scrollTo(0, 0); }
  function setView(next, focus = true) {
    if (paper) preview(false);
    view = next; CS.setPref("view", next);
    CS.clearNotice();
    draw();
    window.scrollTo(0, 0);
    if (focus) { const b = $(`[data-view="${next}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  function goToCell(sheet, id, col) { if (S.mode !== modeOf(sheet)) S.mode = modeOf(sheet); if (view !== "lists") setView("lists", false); CS.goToCell(sheet, id, col); }
  function goToField(id) { if (view !== "lists") setView("lists", false); const el = $(`#${id}`); if (el) { el.focus(); el.scrollIntoView({ block: "center" }); } }
  function answer() {
    const { problems } = check(S.mode), first = problems[0];
    if (first && !problems.every((x) => x.add)) { const p = problems.find((x) => x.sheet || x.field); if (p.sheet) goToCell(p.sheet, p.rowId, p.col); else goToField(p.field); return; }
    if (first) { const b = $(`[data-add="${first.add}"]`); b.scrollIntoView({ block: "center" }); b.focus(); CS.announce(first.text); return; }
    if (plans[S.mode].status !== "ready") run(S.mode, false);
    setView("plan");
  }

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("button, a");
    if (!el) return;
    const d = el.dataset;
    if (d.mode) { event.preventDefault(); setMode(d.mode); const tab = $(`#modes [data-mode="${d.mode}"]`); if (tab) tab.focus({ preventScroll: true }); }
    else if (d.view) setView(d.view);
    else if ("goLists" in d) setView("lists");
    else if (d.add) CS.addRow(d.add);
    else if (d.delete) CS.deleteSelected(d.delete);
    else if (d.extra) CS.toggleExtra(d.extra);
    else if (d.pasteList) pasteList(d.pasteList);
    else if (d.cell) { const [sheet, id, col] = d.cell.split("|"); goToCell(sheet, id, col); }
    else if (d.field) goToField(d.field);
    else if ("sample" in d) open(CS.sampleProject().data, CS.savedProjects().find((p) => p.id === CS.sampleProject().id)?.id, "Opened the sample project");
    else if ("lengths" in d) CS.menu(el, CS.COMMON_LENGTHS.map(([name, inches]) => { const value = CS.convert(inches, "in", S.units); return { label: name, note: `${CS.length(value, S.units, CS.prefs)} ${S.units}`, run: () => CS.addRow("stock", { name, length: value }) }; }));
    else if (d.section) sectionMenu(d.section, el);
    else if ("run" in d) { run(S.mode, false); drawPlan(); }
    else if ("cancel" in d) { stop(S.mode); const p = plans[S.mode]; p.status = p.result ? "old" : "long"; drawPlanState(); drawPlan(); CS.notice("info", "Cancelled", { body: "Your lists haven't changed." }); }
    else if ("print" in d) preview(true);
    else if (d.paper) { CS.setPref("paper", d.paper); drawPaper(); $(`[data-paper="${d.paper}"]`).focus(); }
    else if (d.ink) { CS.setPref("printColour", d.ink === "colour"); drawPaper(); $(`[data-ink="${d.ink}"]`).focus(); }
    else if ("copy" in d) copyText();
    else if ("fractions" in d) fractionChart();
    else if ("labels" in d) layerDialog();
    else if (d.sheetLabels) sheetLayerDialog(d.sheetLabels, d.name);
    else if ("addFraming" in d) addFraming();
  });
  function sectionMenu(sheet, button) {
    const g = CS.GRIDS[sheet], rows = CS.rows(sheet);
    CS.menu(button, [
      { label: "What goes in each column", icon: "question", run: () => CS.explainColumns(sheet) },
      "-",
      { label: `Clear all ${g.word}s`, icon: "trash", danger: true, disabled: !rows.length, run: async () => {
        const kept = rows.filter((r) => r.locked).length;
        if (!(await CS.confirm({ title: `Clear all ${g.word}s?`, body: `This removes ${kept ? "every row that isn't locked" : `all ${CS.plural(rows.length, g.word)}`}. You can undo it.`, confirm: "Clear" }))) return;
        CS.deleteRows(sheet, rows.map((r) => r.id));
      } },
    ]);
  }
  function addFraming() {
    CS.history.push("add framing pieces");
    const n = CS.addFramingParts(S, framing);
    CS.autosave(); drawHeader(); replan("linear", 0);
    CS.notice("success", `Added ${CS.plural(n, "part")} to Boards`, { body: "Go to Boards for the cut plan.", action: { label: "Go to Boards", run: () => setMode("linear") } });
    window.scrollTo(0, 0);
  }

  document.addEventListener("change", (event) => {
    const el = event.target, id = el.id;
    if (id === "units") { changeUnits(el.value); return; }
    if (id === "fractions") { CS.setPref("fractions", el.value === "yes"); draw(); $("#fractions").focus(); return; }
    if (id === "file") { const [file] = el.files; importFile(file).finally(() => { el.value = ""; }); return; }
    if (!set[id]) return;
    CS.history.push("change setting");
    const redraw = set[id](el.type === "checkbox" ? el.checked : el.value);
    if (redraw) { draw(); $(`#${id}`).focus(); }
    CS.onEdit(null, { replan: !["headNotes", "footNotes", "price"].includes(id) });
  });

  document.addEventListener("keydown", (event) => {
    const command = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
    if ($("dialog[open]") || !command) return;
    if (key === "s") { event.preventDefault(); if (document.activeElement.blur) document.activeElement.blur(); save(); return; }
    if (key !== "z" && key !== "y") return;
    const el = document.activeElement;
    // While text is half typed, undo belongs to the text box.
    const typing = el && el.matches("input[type=text], textarea") && el.value !== el.defaultValue && !el.dataset.col;
    const cell = el && el.dataset && el.dataset.col && el.type === "text" && CS.cellDirty(el);
    if (typing || cell) return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) CS.redo(); else CS.undo();
  });

  // ---------- start ----------

  CS.fillIcons();
  $("#undo").onclick = CS.undo; $("#redo").onclick = CS.redo;
  $("#save").onclick = save; $("#open").onclick = openDialog; $("#new").onclick = startNew;
  $("#project-name").onclick = saveAs;
  $("#more").onclick = (event) => moreMenu(event.currentTarget);
  $("#answer-go").onclick = answer;
  $("#paper-print").onclick = () => window.print(); $("#paper-close").onclick = () => preview(false);
  $("#install").onclick = async () => { if (!installPrompt) return; installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; $("#install").hidden = true; };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", themeColor);

  if (!CS.hasSavedList()) CS.setSavedProjects([CS.sampleProject()]);
  if (!CS.loadAutosave()) CS.setProject(CS.blankProject());
  const wanted = new URLSearchParams(location.search).get("mode");
  if (MODES[wanted]) S.mode = wanted;
  draw();
  themeColor();
  ["linear", "flat"].forEach((m) => replan(m, 0));

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => { /* works without it, just not offline */ });
}());
