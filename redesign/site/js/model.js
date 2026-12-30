/* CutStack project model: rows, saved-project format, browser storage, undo.
   Reads and writes the same data format and the same storage keys as the old app. */
(function (root) {
  "use strict";
  const CS = root.CS = root.CS || {};
  const STORAGE_KEY = "cutlist-pwa-project-v1";
  const SAVED_KEY = "cutlist-pwa-saved-projects-v1";
  const PREFS_KEY = "cutstack-prefs";
  const uid = () => (root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`);

  CS.COMMON_LENGTHS = [
    ["4'", 48], ["6'", 72], ["standard 8' stud", 92.625], ["8'", 96], ["standard 9' stud", 104.625], ["standard 10' stud", 116.625],
    ["10'", 120], ["12'", 144], ["14'", 168], ["16'", 192], ["18'", 216], ["20'", 240],
  ];
  CS.MARKERS = ["🪵", "🧱", "🔩", "🔧", "📦", "🏗️", "🪚", "🛠️", "📏", "🏷️", "⚙️", "⬛", "🟫", "🟧", "🟨", "🟩", "🟦", "🟪"];
  CS.PRICE_SYMBOLS = ["$", "C$", "A$", "NZ$", "€", "£", "¥", "₹", "₩", "CHF"];
  CS.USE_HINTS = [["auto", "No preference"], ["use-first", "Use first"], ["use-last", "Use last"], ["offcut", "Offcut: use it up"], ["full-sheet", "Full size: keep whole"]];
  CS.GRAIN = [["none", "None"], ["grain", "Has grain (note only)"], ["fixed", "Fixed: never turn"]];
  CS.GOALS = [["minimize-waste", "Least waste"], ["minimize-sheets", "Fewest sheets"], ["minimize-cost", "Lowest cost"], ["preserve-leftovers", "Biggest leftovers"]];
  CS.LAYERS = [
    ["stockDimensions", "Sheet size"], ["partIds", "Part numbers"], ["partNames", "Part names"], ["partDimensions", "Part sizes"],
    ["kerfLines", "Cut lines"], ["cutOrderNumbers", "Cut order numbers"], ["wasteLabels", "Leftover sizes"], ["leaderCallouts", "Labels beside small parts"],
    ["rotationLabels", "Turned or not turned"], ["stackDimensions", "Totals for equal parts in a row"], ["repeatSummaries", "Repeat cut notes"], ["gridBackground", "Grid"],
  ];

  CS.defaultDocumentation = () => ({
    layers: {
      stockDimensions: true, partDimensions: true, partNames: true, partIds: true, rotationLabels: false, kerfLines: true,
      wasteLabels: true, stackDimensions: false, repeatSummaries: false, leaderCallouts: true, gridBackground: false, cutOrderNumbers: true,
    },
    sheetOverrides: {}, selectedSheetId: null, printPreviewMode: false,
  });
  const defaultFlatSettings = () => ({ kerf: "1/8", kerfUnit: "in", trimMargin: "0", allowRotation: true, guillotineOnly: true, optimizationGoal: "minimize-waste" });
  const defaultFramingSettings = () => ({
    wallLength: "120", wallHeight: "96", studSpacing: "16", profile: "2x4", plateThickness: "1.5",
    bottomPlateCount: 1, topPlateCount: 2, endStudsPerEnd: 1, addSpliceSupport: true, replaceGenerated: true,
  });

  const state = CS.state = {};

  // ---------- rows ----------

  CS.SHEETS = {
    stock: { rows: () => state.stock, set: (rows) => { state.stock = rows; } },
    component: { rows: () => state.components, set: (rows) => { state.components = rows; } },
    flatSheet: { rows: () => state.flat.sheets, set: (rows) => { state.flat.sheets = rows; } },
    flatPart: { rows: () => state.flat.parts, set: (rows) => { state.flat.parts = rows; } },
    framingSection: { rows: () => state.framing.sections, set: (rows) => { state.framing.sections = rows; } },
  };
  CS.rows = (sheet) => CS.SHEETS[sheet].rows();

  CS.hint = (value) => {
    const key = CS.key(value || "auto");
    if (["priority", "use first", "use-first", "prefer", "preferred", "first"].includes(key)) return "use-first";
    if (["deprioritize", "de-prioritize", "use last", "use-last", "avoid", "last"].includes(key)) return "use-last";
    if (["awkward", "awkward offcut", "offcut", "leftover", "scrap", "offcut: use it up"].includes(key)) return "offcut";
    if (["full", "full sheet", "full-sheet", "sheet", "large sheet", "large-sheet", "full size: keep whole"].includes(key)) return "full-sheet";
    return "auto";
  };

  // The July 2026 build stored its emoji as broken text (UTF-8 bytes read as Windows-1252). Put them back.
  const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
  CS.repairText = (text) => {
    if (typeof text !== "string" || !/[ðâ]/.test(text)) return text;
    const bytes = [];
    for (const char of text) {
      const code = char.codePointAt(0);
      const special = CP1252.indexOf(char);
      if (special >= 0) bytes.push(0x80 + special);
      else if (code < 256) bytes.push(code);
      else return text;
    }
    try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)); } catch { return text; }
  };

  const make = CS.makeRow = {
    stock: (o) => ({ id: uid(), emoji: CS.MARKERS[(state.stock?.length || 0) % CS.MARKERS.length], name: "", profile: "", stockPreference: "auto", length: "", cost: "", quantity: "", usageOrder: (state.stock?.length || 0) + 1, locked: false, ...o }),
    component: (o) => ({ id: uid(), colorHsl: CS.defaultColor(state.components?.length || 0), name: "", profile: "", length: "", quantity: 1, locked: false, ...o }),
    flatSheet: (o) => ({ id: uid(), name: "", profile: "", width: "", height: "", cost: "", quantity: 1, stockPreference: "auto", usageOrder: (state.flat?.sheets?.length || 0) + 1, locked: false, ...o }),
    flatPart: (o) => ({ id: uid(), colorHsl: CS.defaultColor(state.flat?.parts?.length || 0), name: "", profile: "", width: "", height: "", quantity: 1, rotate: true, grain: "none", usageOrder: (state.flat?.parts?.length || 0) + 1, locked: false, ...o }),
    framingSection: (o) => ({ id: uid(), name: "", length: "", stockId: "", endStudsPerEnd: 1, usageOrder: (state.framing?.sections?.length || 0) + 1, locked: false, ...o }),
  };

  const order = (item, index) => (Number.isFinite(Number(item.usageOrder)) ? Number(item.usageOrder) : index + 1);
  const list = (rows, fn) => (Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object").map(fn) : []);
  const readRow = {
    stock: (item, i) => {
      const { icon, ...rest } = item;
      const emoji = typeof item.emoji === "string" ? CS.repairText(item.emoji.trim()) : "";
      return { ...make.stock(), ...rest, emoji: emoji || CS.MARKERS[i % CS.MARKERS.length], stockPreference: CS.hint(item.stockPreference || item.stockType || item.priorityMode), usageOrder: order(item, i), locked: item.locked === true };
    },
    component: (item, i) => ({ ...make.component(), ...item, colorHsl: CS.normalizeColor(item.colorHsl, i), locked: item.locked === true }),
    flatSheet: (item, i) => ({ ...make.flatSheet(), ...item, stockPreference: CS.hint(item.stockPreference || item.stockType || item.priorityMode), usageOrder: order(item, i), locked: item.locked === true }),
    flatPart: (item, i) => ({ ...make.flatPart(), ...item, colorHsl: CS.normalizeColor(item.colorHsl, i), rotate: item.rotate !== false, grain: ["none", "grain", "fixed"].includes(item.grain) ? item.grain : "none", usageOrder: order(item, i), locked: item.locked === true }),
    framingSection: (item, i) => ({ ...make.framingSection(), ...item, stockId: item.stockId || item.plateStockId || "", usageOrder: order(item, i), locked: item.locked === true }),
  };
  // Rows the old app kept as blank placeholders are dropped; empty lists get a proper empty state instead.
  const sheetUsed = (r) => r.name || r.profile || r.width || r.height || r.cost;

  CS.renumber = () => { ["stock", "flatSheet", "flatPart", "framingSection"].forEach((s) => CS.rows(s).forEach((row, i) => { row.usageOrder = i + 1; })); };

  // ---------- project data ----------

  CS.blankProject = () => ({ version: 2, mode: "linear", units: "in", priceSymbol: "$", linear: { stockRows: [], componentRows: [], settings: {} }, flat: {}, framing: {} });

  function readKerf(value, unit) {
    const raw = String(value == null || value === "" ? "1/8" : value).trim().toLowerCase();
    if (unit === "in" || unit === "mm") return { value: raw.replace(/\s*(in|mm)\s*$/i, ""), unit };
    if (raw.endsWith("mm")) return { value: raw.replace(/\s*mm$/i, ""), unit: "mm" };
    return { value: raw.replace(/\s*in$/i, ""), unit: "in" };
  }

  CS.setProject = (input, options = {}) => {
    const data = input && typeof input === "object" ? input : {};
    const v2 = data.version === 2 && data.linear && data.flat;
    const linear = v2 ? data.linear : { stockRows: data.stock, componentRows: data.components, settings: data };
    const settings = linear.settings || {};
    const kerf = readKerf(settings.kerf ?? data.kerf, settings.kerfUnit ?? data.kerfUnit);
    const units = CS.UNITS.some(([u]) => u === data.units) ? data.units : "in";
    state.mode = ["linear", "flat", "framing"].includes(data.mode) ? data.mode : "linear";
    state.projectName = String(data.projectName || "");
    state.units = units;
    state.priceSymbol = data.priceSymbol || "$";
    state.kerf = kerf.value;
    state.kerfUnit = kerf.unit;
    state.headNotes = settings.headNotes ?? data.headNotes ?? "";
    state.footNotes = settings.footNotes ?? data.footNotes ?? "";
    state.stock = []; state.components = [];
    state.stock = list(linear.stockRows, readRow.stock).sort((a, b) => a.usageOrder - b.usageOrder);
    state.components = list(linear.componentRows, readRow.component);
    const flat = v2 ? data.flat : {};
    const doc = flat.documentation || {};
    const base = CS.defaultDocumentation();
    state.flat = {
      sheets: [], parts: [],
      settings: { ...defaultFlatSettings(), ...(flat.settings || {}) },
      documentation: {
        layers: { ...base.layers, ...(doc.layers || {}) },
        sheetOverrides: doc.sheetOverrides && typeof doc.sheetOverrides === "object" ? doc.sheetOverrides : {},
        selectedSheetId: null,
        printPreviewMode: false,
      },
    };
    const keep = (row) => options.keepBlank || sheetUsed(row);
    state.flat.sheets = list(flat.sheetRows, readRow.flatSheet).filter(keep);
    state.flat.parts = list(flat.partRows, readRow.flatPart).filter(keep);
    const framing = v2 ? data.framing || {} : {};
    state.framing = { settings: { ...defaultFramingSettings(), ...(framing.settings || {}) }, sections: [], lastGeneratedAt: framing.lastGeneratedAt || null };
    const sections = list(framing.sections, readRow.framingSection);
    state.framing.sections = sections.length ? sections : [make.framingSection({ name: "Section 1", length: state.framing.settings.wallLength, endStudsPerEnd: state.framing.settings.endStudsPerEnd })];
    state.framing.sections.forEach((s) => {
      const number = CS.parseLength(s.length, units);
      s.length = Number.isFinite(number) && number > 0 ? number : "";
    });
    state.errors = {};
    CS.renumber();
  };

  CS.getProject = () => {
    CS.renumber();
    const settings = { kerf: state.kerf, kerfUnit: state.kerfUnit, algorithm: "profile-usage-order", headNotes: state.headNotes, footNotes: state.footNotes };
    return {
      version: 2, mode: state.mode, projectName: state.projectName, units: state.units, priceSymbol: state.priceSymbol,
      ...settings, stock: state.stock, components: state.components,
      linear: { stockRows: state.stock, componentRows: state.components, settings },
      flat: { sheetRows: state.flat.sheets, partRows: state.flat.parts, settings: { ...state.flat.settings }, documentation: state.flat.documentation },
      framing: { settings: { ...state.framing.settings }, sections: state.framing.sections, lastGeneratedAt: state.framing.lastGeneratedAt },
    };
  };

  // Everything measured in project units changes together. Blade width keeps its own unit.
  CS.convertProject = (to) => {
    const from = state.units;
    if (from === to) return;
    const change = (item, keys) => keys.forEach((key) => {
      const value = Number(item[key]);
      if (Number.isFinite(value) && value > 0) item[key] = CS.convert(value, from, to);
    });
    [...state.stock, ...state.components, ...state.framing.sections].forEach((row) => change(row, ["length"]));
    [...state.flat.sheets, ...state.flat.parts].forEach((row) => change(row, ["width", "height"]));
    const text = (holder, key) => {
      const value = CS.parseLength(holder[key], from);
      if (Number.isFinite(value)) holder[key] = String(Math.round(CS.convert(value, from, to) * 1e4) / 1e4);
    };
    ["wallLength", "wallHeight", "plateThickness"].forEach((key) => text(state.framing.settings, key));
    text(state.flat.settings, "trimMargin");
    state.units = to;
    state.errors = {};
  };

  // ---------- storage ----------

  const read = (key, fallback) => { try { const v = JSON.parse(root.localStorage.getItem(key)); return v == null ? fallback : v; } catch { return fallback; } };
  const write = (key, value) => { try { root.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

  CS.prefs = { fractions: true, theme: "auto", projectId: null, view: "lists", ...(root.localStorage ? read(PREFS_KEY, {}) : {}) };
  CS.setPref = (key, value) => { CS.prefs[key] = value; write(PREFS_KEY, CS.prefs); };

  CS.autosave = () => write(STORAGE_KEY, CS.getProject());
  CS.loadAutosave = () => {
    const data = read(STORAGE_KEY, null);
    if (!data) return false;
    try { CS.setProject(data); return true; } catch { return false; }
  };
  CS.savedProjects = () => { const l = read(SAVED_KEY, []); return Array.isArray(l) ? l.filter((p) => p && p.data) : []; };
  CS.hasSavedList = () => root.localStorage.getItem(SAVED_KEY) !== null;
  CS.setSavedProjects = (projects) => write(SAVED_KEY, projects.slice().sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)));
  CS.findSaved = (name, exceptId) => CS.savedProjects().find((p) => p.id !== exceptId && CS.key(p.name) === CS.key(name));

  CS.saveAs = (name) => {
    const projects = CS.savedProjects();
    state.projectName = name;
    const existing = projects.find((p) => CS.key(p.name) === CS.key(name));
    const saved = { id: existing ? existing.id : uid(), name, updatedAt: new Date().toISOString(), data: JSON.parse(JSON.stringify(CS.getProject())) };
    if (!CS.setSavedProjects([...projects.filter((p) => p !== existing), saved])) return null;
    CS.setPref("projectId", saved.id);
    CS.markSaved();
    CS.autosave();
    return saved;
  };

  // Same content as the saved copy? Which tab is open doesn't count as a change.
  const comparable = (data) => { const { mode, ...rest } = data; const copy = JSON.parse(JSON.stringify(rest)); if (copy.flat?.documentation) { delete copy.flat.documentation.selectedSheetId; } return JSON.stringify(copy); };
  const mark = () => { let n = 2166136261; const text = comparable(CS.getProject()); for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619); return `${text.length}-${n >>> 0}`; };
  // Call when what is on screen is the same as the saved copy: after saving and after opening.
  CS.markSaved = () => CS.setPref("savedMark", mark());
  CS.isSaved = () => Boolean(CS.prefs.projectId) && CS.prefs.savedMark === mark() && CS.savedProjects().some((p) => p.id === CS.prefs.projectId);

  // ---------- project files ----------

  CS.exportFile = (projects) => JSON.stringify({ app: "cutstack", format: 1, exportedAt: new Date().toISOString(), projects }, null, 2);

  const looksLikeProject = (d) => d && typeof d === "object" && !Array.isArray(d) && ((d.linear && d.flat) || Array.isArray(d.stock) || Array.isArray(d.components));
  const asSaved = (data, name, extra = {}) => ({ id: uid(), updatedAt: new Date().toISOString(), ...extra, name: String(name || data.projectName || "Imported project"), data });
  // Reads a file from this version, or data copied out of the old app: a project, a saved list, or its whole browser storage.
  CS.readProjectFile = (text) => {
    let data;
    try { data = JSON.parse(text); } catch { return []; }
    if (typeof data === "string") { try { data = JSON.parse(data); } catch { return []; } }
    const unpack = (d) => {
      if (looksLikeProject(d)) return [asSaved(d)];
      if (Array.isArray(d)) return d.flatMap(unpack);
      if (!d || typeof d !== "object") return [];
      if (looksLikeProject(d.data)) return [asSaved(d.data, d.name, d.updatedAt ? { updatedAt: d.updatedAt } : {})];
      if (Array.isArray(d.projects)) return d.projects.flatMap(unpack);
      const stored = [SAVED_KEY, STORAGE_KEY].filter((key) => d[key]).map((key) => { try { return typeof d[key] === "string" ? JSON.parse(d[key]) : d[key]; } catch { return null; } });
      return stored.flatMap((value, i) => unpack(value).map((p) => (i === stored.length - 1 && !Array.isArray(value) && !p.data.projectName ? { ...p, name: "Last open project" } : p)));
    };
    return unpack(data);
  };

  CS.addImported = (projects) => {
    const all = CS.savedProjects();
    const added = projects.map((p) => {
      let name = p.name, n = 2;
      while (all.some((q) => CS.key(q.name) === CS.key(name))) name = `${p.name} (${n++})`;
      const entry = { ...p, name, data: { ...p.data, projectName: name } };
      all.push(entry);
      return entry;
    });
    CS.setSavedProjects(all);
    return added;
  };

  // ---------- undo ----------

  const undo = [], redo = [];
  const snapshot = () => JSON.stringify({ project: CS.getProject(), errors: state.errors });
  const restore = (text) => {
    const { mode } = state;
    const { project, errors } = JSON.parse(text);
    CS.setProject(project, { keepBlank: true });
    state.mode = mode;
    state.errors = errors;
  };
  CS.history = {
    push(label) { undo.push({ label, text: snapshot() }); if (undo.length > 80) undo.shift(); redo.length = 0; },
    drop() { undo.pop(); },
    undo() { const e = undo.pop(); if (!e) return ""; redo.push({ label: e.label, text: snapshot() }); restore(e.text); return e.label; },
    redo() { const e = redo.pop(); if (!e) return ""; undo.push({ label: e.label, text: snapshot() }); restore(e.text); return e.label; },
    clear() { undo.length = 0; redo.length = 0; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
  };

  // ---------- the sample ----------

  CS.sampleProject = () => {
    const stock = [
      { id: "sample-stock-cedar-2x6", emoji: "🪵", name: "Cedar 2x6", profile: "Cedar 2x6", length: 96, cost: 14.5, quantity: 6, usageOrder: 1, locked: false },
      { id: "sample-stock-cedar-4x4", emoji: "🌳", name: "Cedar 4x4 post", profile: "Cedar 4x4", length: 96, cost: 22, quantity: 2, usageOrder: 2, locked: false },
    ];
    const components = [
      { id: "sample-component-long-side", colorHsl: { h: 161, s: 72, l: 58 }, name: "Long side board", profile: "Cedar 2x6", length: 72, quantity: 4, locked: false },
      { id: "sample-component-short-end", colorHsl: { h: 34, s: 82, l: 58 }, name: "Short end board", profile: "Cedar 2x6", length: 36, quantity: 4, locked: false },
      { id: "sample-component-corner-post", colorHsl: { h: 257, s: 70, l: 62 }, name: "Corner post", profile: "Cedar 4x4", length: 18, quantity: 4, locked: false },
    ];
    return {
      id: "sample-raised-garden-bed", name: "Raised garden bed", updatedAt: new Date().toISOString(),
      data: {
        projectName: "Raised garden bed", units: "in", priceSymbol: "$", kerf: "1/8", kerfUnit: "in", algorithm: "profile-usage-order",
        headNotes: "Sample project: a simple raised garden bed in cedar.", footNotes: "Check your final dimensions before cutting.", stock, components,
      },
    };
  };

  if (typeof module !== "undefined") module.exports = CS;
}(typeof window !== "undefined" ? window : globalThis));
