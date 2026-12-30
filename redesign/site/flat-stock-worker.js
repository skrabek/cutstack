const EPSILON = 0.000001;

function normalizeProfile(profile) {
  return String(profile || "").trim().toLowerCase();
}

function numberValue(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function cloneRect(rect) {
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  };
}

function rectArea(rect) {
  return Math.max(0, numberValue(rect.width)) * Math.max(0, numberValue(rect.height));
}

function partArea(part) {
  return Math.max(0, numberValue(part.width)) * Math.max(0, numberValue(part.height));
}

function canRotatePart(part, settings) {
  if (!settings.allowRotation) return false;
  if (part.rotate === false) return false;
  if (String(part.grain || "").toLowerCase() === "fixed") return false;
  return Math.abs(numberValue(part.width) - numberValue(part.height)) > EPSILON;
}

function expandParts(parts) {
  const expanded = [];
  parts.forEach((part) => {
    const quantity = Math.max(0, Math.floor(numberValue(part.quantity)));
    for (let index = 0; index < quantity; index += 1) {
      expanded.push({
        ...part,
        instance: index + 1,
        area: partArea(part),
      });
    }
  });
  return expanded;
}

function expandSheets(sheets, settings) {
  const trim = numberValue(settings.trimMargin);
  const expanded = [];
  sheets.forEach((sheet) => {
    const quantity = Math.max(0, Math.floor(numberValue(sheet.quantity)));
    for (let index = 0; index < quantity; index += 1) {
      const width = numberValue(sheet.width);
      const height = numberValue(sheet.height);
      expanded.push({
        id: `${sheet.id || sheet.rowNumber || "sheet"}-${index + 1}`,
        sourceId: sheet.id,
        rowNumber: sheet.rowNumber,
        name: sheet.name,
        profile: sheet.profile,
        stockPreference: normalizeStockPreference(sheet.stockPreference || sheet.stockType || sheet.priorityMode),
        width,
        height,
        cost: sheet.cost,
        placements: [],
        freeRects: [{
          x: trim,
          y: trim,
          width: Math.max(0, width - trim * 2),
          height: Math.max(0, height - trim * 2),
        }],
      });
    }
  });
  return expanded;
}

function sortParts(parts, strategy) {
  const sorted = [...parts];
  const longestSide = (part) => Math.max(numberValue(part.width), numberValue(part.height));
  const comparators = {
    area: (a, b) => b.area - a.area || longestSide(b) - longestSide(a),
    longest: (a, b) => longestSide(b) - longestSide(a) || b.area - a.area,
    width: (a, b) => numberValue(b.width) - numberValue(a.width) || b.area - a.area,
    height: (a, b) => numberValue(b.height) - numberValue(a.height) || b.area - a.area,
    quantityArea: (a, b) => b.area - a.area || String(a.name || "").localeCompare(String(b.name || "")),
  };
  return sorted.sort(comparators[strategy] || comparators.area);
}

function fitOptions(part, settings) {
  const width = numberValue(part.width);
  const height = numberValue(part.height);
  const options = [{ width, height, rotated: false }];
  if (canRotatePart(part, settings)) options.push({ width: height, height: width, rotated: true });
  return options;
}

function findPlacement(part, sheets, settings) {
  let best = null;
  const options = fitOptions(part, settings);
  sheets.forEach((sheet, sheetIndex) => {
    sheet.freeRects.forEach((rect, rectIndex) => {
      options.forEach((option) => {
        if (option.width > rect.width + EPSILON || option.height > rect.height + EPSILON) return;
        const leftoverArea = rectArea(rect) - option.width * option.height;
        const edgeGap = Math.min(Math.abs(rect.width - option.width), Math.abs(rect.height - option.height));
        const score = [
          sheetIndex,
          leftoverArea,
          edgeGap,
          option.rotated ? 1 : 0,
          Math.max(rect.width - option.width, rect.height - option.height),
          rectIndex,
        ];
        if (!best || compareScore(score, best.score) < 0) {
          best = { sheet, sheetIndex, rect, rectIndex, option, score };
        }
      });
    });
  });
  return best;
}

function compareScore(a, b) {
  for (let index = 0; index < a.length; index += 1) {
    if (Math.abs(a[index] - b[index]) > EPSILON) return a[index] - b[index];
  }
  return 0;
}

function splitFreeRect(sheet, rectIndex, placement, kerf) {
  const rect = sheet.freeRects[rectIndex];
  const right = {
    x: rect.x + placement.width + kerf,
    y: rect.y,
    width: rect.width - placement.width - kerf,
    height: placement.height,
  };
  const bottom = {
    x: rect.x,
    y: rect.y + placement.height + kerf,
    width: rect.width,
    height: rect.height - placement.height - kerf,
  };
  const replacements = [right, bottom].filter((candidate) => candidate.width > EPSILON && candidate.height > EPSILON);
  sheet.freeRects.splice(rectIndex, 1, ...replacements);
  pruneFreeRects(sheet);
}

function pruneFreeRects(sheet) {
  sheet.freeRects = sheet.freeRects
    .filter((rect) => rect.width > EPSILON && rect.height > EPSILON)
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

function placePart(part, placement, settings) {
  const placed = {
    id: part.id,
    name: part.name,
    profile: part.profile,
    colorHsl: part.colorHsl,
    number: part.number,
    instance: part.instance,
    x: placement.rect.x,
    y: placement.rect.y,
    width: placement.option.width,
    height: placement.option.height,
    originalWidth: numberValue(part.width),
    originalHeight: numberValue(part.height),
    rotated: placement.option.rotated,
    area: placement.option.width * placement.option.height,
  };
  placement.sheet.placements.push(placed);
  splitFreeRect(placement.sheet, placement.rectIndex, placed, numberValue(settings.kerf));
}

function partCouldFitAnySheet(part, sheets, settings) {
  const options = fitOptions(part, settings);
  return sheets.some((sheet) => options.some((option) => {
    const usableWidth = Math.max(...sheet.freeRects.map((rect) => rect.width), 0);
    const usableHeight = Math.max(...sheet.freeRects.map((rect) => rect.height), 0);
    return option.width <= usableWidth + EPSILON && option.height <= usableHeight + EPSILON;
  }));
}

function summarizeUnplaced(parts) {
  const map = new Map();
  parts.forEach((part) => {
    const key = `${part.id}|${part.name}|${part.profile}|${part.width}|${part.height}|${part.reason}`;
    const existing = map.get(key) || {
      id: part.id,
      name: part.name,
      profile: part.profile,
      width: numberValue(part.width),
      height: numberValue(part.height),
      quantity: 0,
      reason: part.reason,
    };
    existing.quantity += 1;
    map.set(key, existing);
  });
  return Array.from(map.values());
}

function buildResult(sheets, unplaced, settings, units, priceSymbol, warnings) {
  const usedSheets = sheets.filter((sheet) => sheet.placements.length);
  let totalArea = 0;
  let placedArea = 0;
  let totalCost = 0;
  const hasExplicitPreferences = sheets.some((sheet) => normalizeStockPreference(sheet.stockPreference) !== "auto");
  const offcutSheetsUsed = usedSheets.filter((sheet) => {
    const pref = normalizeStockPreference(sheet.stockPreference);
    return pref === "offcut" || pref === "use-first";
  }).length;
  const fullSheetsUsed = usedSheets.filter((sheet) => normalizeStockPreference(sheet.stockPreference) === "full-sheet").length;
  const untouchedFullSheets = sheets.filter((sheet) => normalizeStockPreference(sheet.stockPreference) === "full-sheet" && !sheet.placements.length).length;
  const resultSheets = usedSheets.map((sheet) => {
    const sheetArea = sheet.width * sheet.height;
    const sheetPlacedArea = sheet.placements.reduce((sum, part) => sum + part.area, 0);
    const wasteArea = Math.max(0, sheetArea - sheetPlacedArea);
    totalArea += sheetArea;
    placedArea += sheetPlacedArea;
    if (sheet.cost !== "" && sheet.cost != null) totalCost += numberValue(sheet.cost);
    return {
      id: sheet.id,
      sourceId: sheet.sourceId,
      rowNumber: sheet.rowNumber,
      name: sheet.name,
      profile: sheet.profile,
      stockPreference: sheet.stockPreference,
      width: sheet.width,
      height: sheet.height,
      cost: sheet.cost,
      sheetArea,
      placedArea: sheetPlacedArea,
      wasteArea,
      wastePercent: sheetArea > 0 ? (wasteArea / sheetArea) * 100 : 0,
      placements: sheet.placements,
      leftovers: sheet.freeRects.map((rect) => ({ ...cloneRect(rect), area: rectArea(rect) })),
    };
  });
  const totalWaste = Math.max(0, totalArea - placedArea);
  return {
    successful: true,
    heuristic: true,
    units,
    priceSymbol,
    settings: {
      kerf: numberValue(settings.kerf),
      trimMargin: numberValue(settings.trimMargin),
      allowRotation: !!settings.allowRotation,
      guillotineOnly: settings.guillotineOnly !== false,
      optimizationGoal: settings.optimizationGoal || "minimize-waste",
    },
    summary: {
      sheetsUsed: resultSheets.length,
      partsPlaced: resultSheets.reduce((sum, sheet) => sum + sheet.placements.length, 0),
      partsUnplaced: unplaced.length,
      totalArea,
      placedArea,
      totalWaste,
      wastePercent: totalArea > 0 ? (totalWaste / totalArea) * 100 : 0,
      totalCost,
      hasExplicitPreferences,
      offcutSheetsUsed,
      fullSheetsUsed,
      untouchedFullSheets,
    },
    sheets: resultSheets,
    unplaced: summarizeUnplaced(unplaced),
    warnings,
  };
}

function resultScore(result, settings) {
  const summary = result.summary || {};
  const goal = settings.optimizationGoal || "minimize-waste";
  if (summary.hasExplicitPreferences) {
    return [
      summary.partsUnplaced,
      -summary.offcutSheetsUsed,
      summary.fullSheetsUsed,
      -summary.untouchedFullSheets,
      summary.totalWaste,
      summary.sheetsUsed,
      summary.totalCost,
    ];
  }
  if (goal === "minimize-sheets") {
    return [summary.partsUnplaced, summary.sheetsUsed, summary.totalWaste, summary.totalCost];
  }
  if (goal === "minimize-cost") {
    return [summary.partsUnplaced, summary.totalCost, summary.totalWaste, summary.sheetsUsed];
  }
  if (goal === "preserve-leftovers") {
    return [summary.partsUnplaced, summary.sheetsUsed, summary.totalWaste, -largestLeftover(result)];
  }
  return [summary.partsUnplaced, summary.totalWaste, summary.sheetsUsed, summary.totalCost];
}

function largestLeftover(result) {
  return (result.sheets || []).reduce((max, sheet) => {
    return Math.max(max, ...(sheet.leftovers || []).map((rect) => rect.area || 0));
  }, 0);
}

function compareResults(a, b, settings) {
  const scoreA = resultScore(a, settings);
  const scoreB = resultScore(b, settings);
  return compareScore(scoreA, scoreB);
}

function normalizeStockPreference(value) {
  const key = String(value || "auto").trim().toLowerCase();
  if (["priority", "use first", "use-first", "prefer", "preferred", "first"].includes(key)) return "use-first";
  if (["deprioritize", "de-prioritize", "use last", "use-last", "avoid", "last"].includes(key)) return "use-last";
  if (["awkward", "awkward offcut", "offcut", "leftover", "scrap"].includes(key)) return "offcut";
  if (["full", "full sheet", "full-sheet", "sheet", "large sheet", "large-sheet"].includes(key)) return "full-sheet";
  return "auto";
}

function sheetOrderRows(rows, orderStrategy) {
  const sorted = [...rows];
  const area = (sheet) => numberValue(sheet.width) * numberValue(sheet.height);
  const usage = (sheet) => numberValue(sheet.usageOrder || sheet.rowNumber);
  const preference = (sheet) => normalizeStockPreference(sheet.stockPreference || sheet.stockType || sheet.priorityMode);
  const preferenceWeight = (sheet, mode) => {
    const pref = preference(sheet);
    if (mode === "priorityLast") {
      if (pref === "use-last" || pref === "full-sheet") return 0;
      if (pref === "auto") return 1;
      if (pref === "offcut") return 2;
      if (pref === "use-first") return 3;
      return 1;
    }
    if (pref === "offcut" || pref === "use-first") return 0;
    if (pref === "auto") return 1;
    if (pref === "use-last") return 2;
    if (pref === "full-sheet") return 3;
    return 1;
  };
  if (orderStrategy === "largest") return sorted.sort((a, b) => area(b) - area(a) || usage(a) - usage(b));
  if (orderStrategy === "smallest") return sorted.sort((a, b) => area(a) - area(b) || usage(a) - usage(b));
  if (orderStrategy === "offcutsFirst") return sorted.sort((a, b) => preferenceWeight(a) - preferenceWeight(b) || area(a) - area(b) || usage(a) - usage(b));
  if (orderStrategy === "fullSheetsLast") return sorted.sort((a, b) => preferenceWeight(a) - preferenceWeight(b) || area(a) - area(b) || usage(a) - usage(b));
  if (orderStrategy === "priorityFirst") return sorted.sort((a, b) => preferenceWeight(a) - preferenceWeight(b) || usage(a) - usage(b));
  if (orderStrategy === "priorityLast") return sorted.sort((a, b) => preferenceWeight(a, "priorityLast") - preferenceWeight(b, "priorityLast") || usage(a) - usage(b));
  return sorted.sort((a, b) => usage(a) - usage(b));
}

function runStrategy(payload, strategy) {
  const settings = payload.settings || {};
  const partStrategy = typeof strategy === "string" ? strategy : strategy.part;
  const sheetStrategy = typeof strategy === "string" ? "userOrder" : strategy.sheet;
  const sheetsByProfile = new Map();
  (payload.sheets || []).forEach((sheet) => {
    const key = normalizeProfile(sheet.profile);
    if (!key) return;
    if (!sheetsByProfile.has(key)) sheetsByProfile.set(key, []);
    sheetsByProfile.get(key).push(sheet);
  });

  const partsByProfile = new Map();
  expandParts(payload.parts || []).forEach((part) => {
    const key = normalizeProfile(part.profile);
    if (!key) {
      part.reason = "Choose a material/profile.";
      if (!partsByProfile.has("")) partsByProfile.set("", []);
      partsByProfile.get("").push(part);
      return;
    }
    if (!partsByProfile.has(key)) partsByProfile.set(key, []);
    partsByProfile.get(key).push(part);
  });

  const allSheets = [];
  const unplaced = [];
  const warnings = [];
  partsByProfile.forEach((parts, key) => {
    if (!key) {
      unplaced.push(...parts);
      return;
    }
    const matchingSheetRows = sheetsByProfile.get(key) || [];
    if (!matchingSheetRows.length) {
      parts.forEach((part) => {
        part.reason = "No matching sheet material/profile.";
        unplaced.push(part);
      });
      return;
    }
    const sheets = expandSheets(sheetOrderRows(matchingSheetRows, sheetStrategy), settings);
    allSheets.push(...sheets);
    sortParts(parts, partStrategy).forEach((part, index) => {
      const placement = findPlacement(part, sheets, settings);
      if (placement) {
        placePart(part, placement, settings);
      } else {
        part.reason = partCouldFitAnySheet(part, sheets, settings)
          ? "Not enough matching sheet quantity."
          : "Part is larger than available sheet stock.";
        unplaced.push(part);
      }
      if (index % 40 === 0 && typeof postMessage === "function") {
        postMessage({ type: "progress", sheets: sheets.filter((sheet) => sheet.placements.length).length });
      }
    });
  });
  if (unplaced.length) warnings.push("Some parts could not be placed.");
  return buildResult(allSheets, unplaced, settings, payload.units, payload.priceSymbol, warnings);
}

function optimizeFlatStock(payload) {
  const partStrategies = ["area", "longest", "width", "height", "quantityArea"];
  const sheetStrategies = ["userOrder", "largest", "smallest", "offcutsFirst", "fullSheetsLast", "priorityFirst", "priorityLast"];
  const strategies = [];
  partStrategies.forEach((part) => sheetStrategies.forEach((sheet) => strategies.push({ part, sheet, label: `${part} / ${sheet}` })));
  let best = null;
  strategies.forEach((strategy) => {
    const result = runStrategy(payload, strategy);
    result.strategy = strategy.label;
    if (!best || compareResults(result, best, payload.settings || {}) < 0) best = result;
  });
  return best || {
    successful: false,
    reason: "No flat stock data was available to calculate.",
  };
}

if (typeof self !== "undefined") {
  self.onmessage = (event) => {
    try {
      self.postMessage({ type: "result", result: optimizeFlatStock(event.data || {}) });
    } catch (error) {
      self.postMessage({ type: "error", reason: error?.message || "Flat stock calculation failed." });
    }
  };
}

if (typeof module !== "undefined") {
  module.exports = { optimizeFlatStock };
}
