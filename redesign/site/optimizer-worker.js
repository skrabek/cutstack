(function () {
  const EPS = 0.000001;
  const RANDOM_RUNS = 18;

  function optimizeCutlist(sourceStock, sourceComponents, kerf) {
    const warnings = [];
    const stock = normalizeStock(sourceStock, warnings);
    const components = expandComponents(sourceComponents);
    if (!components.length) throw new Error("No components were requested.");
    if (!stock.length) throw new Error("No available stock was provided.");

    const stockGroups = groupByProfile(stock);
    const componentGroups = groupByProfile(components);
    const profilePlans = [];
    const allWarnings = warnings.slice();

    for (const [profile, groupComponents] of componentGroups.entries()) {
      const matchingStock = stockGroups.get(profile) || [];
      if (!matchingStock.length) {
        const warning = `No available stock matches component profile "${displayProfile(profile)}".`;
        allWarnings.push(warning);
        profilePlans.push({
          profile,
          best: emptyProfileResult(profile, groupComponents, warning),
          reports: [],
        });
        continue;
      }

      const longestStock = Math.max(...matchingStock.map((item) => item.length));
      const tooLong = groupComponents.filter((component) => component.length > longestStock + EPS);
      tooLong.forEach((component) => {
        allWarnings.push(`${component.name || "A component"}${profileSuffix(component.profile)} is too long for matching stock.`);
      });
      const solvable = groupComponents.filter((component) => component.length <= longestStock + EPS);
      const candidates = buildStrategyCandidates(matchingStock, solvable, profile);
      let best = null;
      const reports = [];

      candidates.forEach((candidate, index) => {
        const result = runProfileStrategy(profile, candidate, solvable, tooLong, kerf);
        result.index = index;
        reports.push(strategyReport(result));
        if (!best || compareProfileResults(result, best) < 0) best = result;
      });

      if (!best) best = emptyProfileResult(profile, groupComponents, "No valid stock strategy could be tested.");
      if (best.unassigned.length) {
        allWarnings.push(`Matching stock for profile "${displayProfile(profile)}" could not assign ${best.unassigned.length} piece${best.unassigned.length === 1 ? "" : "s"}.`);
      }
      profilePlans.push({ profile, best, reports });
    }

    const usedStock = profilePlans.flatMap((plan) => plan.best.usedStock);
    const unassigned = profilePlans.flatMap((plan) => plan.best.unassigned);
    if (!usedStock.length && unassigned.length) {
      throw new Error(allWarnings[0] || "No valid cut list could be found with the available stock.");
    }

    const strategyReports = profilePlans.flatMap((plan) => plan.reports);
    const strategySummary = summarizeStrategies(profilePlans);
    return {
      successful: true,
      usedStock,
      warnings: allWarnings,
      unassigned: summarizeUnassigned(unassigned),
      stockLeftovers: summarizeStockLeftovers(stock, usedStock),
      strategyReports,
      strategySummary,
      explanation: buildExplanation(strategySummary, strategyReports),
      stats: {
        states: strategyReports.length,
        totalWaste: usedStock.reduce((sum, board) => sum + materialWasteForBoard(board), 0),
      },
    };
  }

  function emptyProfileResult(profile, components, reason) {
    components.forEach((component) => { component.reason = reason; });
    return {
      profile,
      strategy: "none",
      label: "No matching strategy",
      usedStock: [],
      unassigned: components,
      score: [components.length, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
      metrics: {
        boardsUsed: 0,
        materialWaste: 0,
        totalScrap: 0,
        totalKerfWaste: 0,
        awkwardUsed: 0,
        fullSheetsUsed: 0,
        priorityScore: 0,
        cleanOffcutScore: 0,
      },
    };
  }

  function buildStrategyCandidates(stock, components, profile) {
    const base = [
      { id: "user-order", label: "Visible row order", mode: "fixed", stock: sortByUsage(stock) },
      { id: "largest-first", label: "Largest stock first", mode: "fixed", stock: [...stock].sort((a, b) => b.length - a.length || a.usageOrder - b.usageOrder) },
      { id: "smallest-first", label: "Smallest stock first", mode: "fixed", stock: [...stock].sort((a, b) => a.length - b.length || a.usageOrder - b.usageOrder) },
      { id: "best-fit-first", label: "Best fit each board", mode: "best-fit", stock: sortByUsage(stock) },
      { id: "awkward-offcuts-first", label: "Awkward offcuts first", mode: "fixed", stock: [...stock].sort((a, b) => preferenceWeight(a, "offcut") - preferenceWeight(b, "offcut") || a.length - b.length || a.usageOrder - b.usageOrder) },
      { id: "full-sheets-last", label: "Full sheets last", mode: "fixed", stock: [...stock].sort((a, b) => fullSheetWeight(a) - fullSheetWeight(b) || a.length - b.length || a.usageOrder - b.usageOrder) },
      { id: "priority-first", label: "Priority first", mode: "fixed", stock: [...stock].sort((a, b) => priorityFirstWeight(a) - priorityFirstWeight(b) || a.usageOrder - b.usageOrder) },
      { id: "priority-last", label: "Priority last", mode: "fixed", stock: [...stock].sort((a, b) => priorityLastWeight(a) - priorityLastWeight(b) || a.usageOrder - b.usageOrder) },
      { id: "mixed-priority", label: "Mixed priority weighting", mode: "best-fit", stock: [...stock].sort((a, b) => mixedPriorityWeight(a) - mixedPriorityWeight(b) || a.length - b.length || a.usageOrder - b.usageOrder) },
    ];

    const seed = hashString(`${profile}|${components.map((item) => item.length).join(",")}|${stock.map((item) => `${item.stockId}:${item.length}`).join(",")}`);
    for (let index = 0; index < RANDOM_RUNS; index++) {
      base.push({
        id: `shuffle-${index + 1}`,
        label: `Random shuffle ${index + 1}`,
        mode: index % 3 === 0 ? "best-fit" : "fixed",
        stock: seededShuffle(stock, seed + index * 997),
      });
    }
    return base;
  }

  function runProfileStrategy(profile, candidate, components, tooLong, kerf) {
    const counters = new Map(candidate.stock.map((item) => [item.stockId, 0]));
    let remaining = sortComponentsForPacking(components);
    const usedStock = [];
    let guard = 0;

    while (remaining.length && guard < 10000) {
      guard++;
      const pick = candidate.mode === "best-fit"
        ? chooseBestFitStock(candidate.stock, counters, remaining, kerf)
        : chooseFirstUsableStock(candidate.stock, counters, remaining, kerf);
      if (!pick) break;
      const usedCount = counters.get(pick.stock.stockId) || 0;
      counters.set(pick.stock.stockId, usedCount + 1);
      usedStock.push(buildUsedStock(pick.stock, pick.pattern, candidate));
      const usedIds = new Set(pick.pattern.components.map((component) => component.instanceId));
      remaining = remaining.filter((component) => !usedIds.has(component.instanceId));
      postProgress({ states: usedStock.length, bestBoards: usedStock.length });
    }

    const unassigned = remaining.concat(tooLong || []);
    const metrics = calculatePlanMetrics(candidate.stock, usedStock);
    const score = scoreProfileResult(unassigned, metrics);
    return {
      profile,
      strategy: candidate.id,
      label: candidate.label,
      usedStock,
      unassigned,
      metrics,
      score,
    };
  }

  function chooseFirstUsableStock(stockOrder, counters, remaining, kerf) {
    for (const stockItem of stockOrder) {
      if (!canUseAnotherBoard(stockItem, counters.get(stockItem.stockId) || 0)) continue;
      const pattern = bestPatternForStock(stockItem, remaining, kerf);
      if (pattern) return { stock: stockItem, pattern };
    }
    return null;
  }

  function chooseBestFitStock(stockOrder, counters, remaining, kerf) {
    let best = null;
    stockOrder.forEach((stockItem) => {
      if (!canUseAnotherBoard(stockItem, counters.get(stockItem.stockId) || 0)) return;
      const pattern = bestPatternForStock(stockItem, remaining, kerf);
      if (!pattern) return;
      const score = stockPickScore(stockItem, pattern);
      if (!best || compareScore(score, best.score) < 0) best = { stock: stockItem, pattern, score };
    });
    return best;
  }

  function stockPickScore(stockItem, pattern) {
    return [
      pattern.scrap,
      stockItem.preference === "full-sheet" ? 1 : 0,
      stockItem.preference === "offcut" || stockItem.preference === "use-first" ? -1 : 0,
      -pattern.components.length,
      stockItem.usageOrder,
      stockItem.length,
    ];
  }

  function calculatePlanMetrics(strategyStock, usedStock) {
    const usedBySource = new Map();
    usedStock.forEach((board) => usedBySource.set(board.sourceStockId || board.id, (usedBySource.get(board.sourceStockId || board.id) || 0) + 1));
    const totalRequired = usedStock.reduce((sum, board) => sum + board.used, 0);
    const totalStock = usedStock.reduce((sum, board) => sum + board.length, 0);
    const totalKerfWaste = usedStock.reduce((sum, board) => sum + board.waste, 0);
    const totalScrap = usedStock.reduce((sum, board) => sum + Math.max(0, board.length - board.used - board.waste), 0);
    const fullSheetsUsed = usedStock.filter((board) => board.stockPreference === "full-sheet").length;
    const awkwardUsed = usedStock.filter((board) => board.stockPreference === "offcut" || board.stockPreference === "use-first").length;
    const explicitPreferenceCount = strategyStock.filter((item) => item.preference !== "auto").length;
    const priorityScore = usedStock.reduce((sum, board, index) => sum + priorityAlignment(board, index), 0);
    const untouchedFullSheets = strategyStock.reduce((sum, item) => {
      const used = usedBySource.get(item.stockId) || 0;
      const quantity = item.quantity === null ? used : item.quantity;
      if (item.preference !== "full-sheet") return sum;
      return sum + Math.max(0, quantity - used);
    }, 0);
    const cleanOffcutScore = usedStock.reduce((sum, board) => {
      const scrap = Math.max(0, board.length - board.used - board.waste);
      if (scrap <= EPS) return sum;
      const tinyThreshold = Math.max(6, board.length * 0.08);
      return sum + (scrap < tinyThreshold ? tinyThreshold - scrap : 0);
    }, 0);
    return {
      boardsUsed: usedStock.length,
      totalRequired,
      totalStock,
      materialWaste: Math.max(0, totalStock - totalRequired),
      totalKerfWaste,
      totalScrap,
      fullSheetsUsed,
      awkwardUsed,
      explicitPreferenceCount,
      hasExplicitPreferences: explicitPreferenceCount > 0,
      priorityScore,
      untouchedFullSheets,
      cleanOffcutScore,
    };
  }

  function scoreProfileResult(unassigned, metrics) {
    if (metrics.hasExplicitPreferences) {
      return [
        unassigned.length,
        -metrics.awkwardUsed,
        metrics.fullSheetsUsed,
        -metrics.untouchedFullSheets,
        metrics.materialWaste,
        metrics.boardsUsed,
        metrics.cleanOffcutScore,
        -metrics.priorityScore,
        metrics.totalScrap,
      ];
    }
    return [
      unassigned.length,
      metrics.boardsUsed,
      metrics.materialWaste,
      metrics.fullSheetsUsed,
      metrics.cleanOffcutScore,
      -metrics.awkwardUsed,
      -metrics.untouchedFullSheets,
      -metrics.priorityScore,
      metrics.totalScrap,
    ];
  }

  function priorityAlignment(board, index) {
    if (board.stockPreference === "use-first" || board.stockPreference === "offcut") return Math.max(0, 100 - index);
    if (board.stockPreference === "use-last" || board.stockPreference === "full-sheet") return index;
    return 0;
  }

  function compareProfileResults(a, b) {
    return compareScore(a.score, b.score);
  }

  function compareScore(a, b) {
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
      const left = a[index] || 0;
      const right = b[index] || 0;
      if (Math.abs(left - right) > EPS) return left - right;
    }
    return 0;
  }

  function strategyReport(result) {
    return {
      profile: result.profile,
      strategy: result.strategy,
      label: result.label,
      boardsUsed: result.metrics.boardsUsed,
      materialWaste: result.metrics.materialWaste,
      scrap: result.metrics.totalScrap,
      kerfWaste: result.metrics.totalKerfWaste,
      awkwardUsed: result.metrics.awkwardUsed,
      fullSheetsUsed: result.metrics.fullSheetsUsed,
      unassigned: result.unassigned.length,
      priorityScore: result.metrics.priorityScore,
      selected: false,
    };
  }

  function summarizeStrategies(profilePlans) {
    return profilePlans.map((plan) => {
      const best = plan.best;
      plan.reports.forEach((report) => {
        report.selected = report.strategy === best.strategy && report.profile === best.profile;
      });
      const runnerUp = plan.reports
        .filter((report) => report.strategy !== best.strategy)
        .sort((a, b) => compareScore(reportToScore(a), reportToScore(b)))[0] || null;
      return {
        profile: plan.profile,
        selectedStrategy: best.strategy,
        selectedLabel: best.label,
        boardsUsed: best.metrics.boardsUsed,
        materialWaste: best.metrics.materialWaste,
        scrap: best.metrics.totalScrap,
        awkwardUsed: best.metrics.awkwardUsed,
        fullSheetsUsed: best.metrics.fullSheetsUsed,
        priorityScore: best.metrics.priorityScore,
        runnerUp,
      };
    });
  }

  function reportToScore(report) {
    return [report.unassigned, report.boardsUsed, report.materialWaste, report.fullSheetsUsed, report.scrap, -report.awkwardUsed, -report.priorityScore];
  }

  function buildExplanation(strategySummary, strategyReports) {
    if (!strategySummary.length) return "";
    const testedCount = strategyReports.length;
    return strategySummary.map((summary) => {
      const profileName = displayProfile(summary.profile);
      const runner = summary.runnerUp;
      const advantages = runner ? [
        deltaText(runner.boardsUsed - summary.boardsUsed, "fewer board"),
        deltaText(runner.materialWaste - summary.materialWaste, "less waste", true),
        deltaText(summary.awkwardUsed - runner.awkwardUsed, "more awkward leftover"),
      ].filter(Boolean) : [];
      const runnerText = runner
        ? advantages.length
          ? ` It beat the next best tested plan (${runner.label}) by using ${advantages.join(", ")}.`
          : ` It tied closely with the next best tested plan (${runner.label}), so preferences and cleaner leftovers decided the recommendation.`
        : "";
      const priorityText = summary.priorityScore > 0
        ? " User stock preferences actively influenced the recommendation."
        : " User stock preferences were tested, but they did not improve the winning material-usage score.";
      return `Profile ${profileName}: selected ${summary.selectedLabel} after testing ${testedCount} order plans.${runnerText}${priorityText}`;
    }).join(" ");
  }

  function deltaText(delta, label, lengthValue = false) {
    if (delta <= EPS) return "";
    const value = lengthValue ? formatMetric(delta) : Math.round(delta);
    return ` ${value} ${label}${value === 1 ? "" : "s"}`;
  }

  function formatMetric(value) {
    return Math.round(value * 1000) / 1000;
  }

  function summarizeStockLeftovers(stock, usedStock) {
    const usedBySource = new Map();
    usedStock.forEach((board) => {
      const key = board.sourceStockId || board.id;
      usedBySource.set(key, (usedBySource.get(key) || 0) + 1);
    });
    return stock.map((item) => {
      const used = usedBySource.get(item.stockId) || 0;
      const available = item.quantity === null ? used : item.quantity;
      return {
        id: item.stockId,
        name: item.name,
        profile: item.profile,
        length: item.length,
        preference: item.preference,
        quantity: item.quantity,
        used,
        remaining: item.quantity === null ? null : Math.max(0, available - used),
      };
    });
  }

  function expandComponents(sourceComponents) {
    const components = [];
    (sourceComponents || []).forEach((component, rowIndex) => {
      const quantity = Number(component.quantity || 0);
      const length = Number(component.length || 0);
      if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(quantity) || quantity <= 0) return;
      for (let i = 0; i < quantity; i++) {
        components.push({
          instanceId: `${component.id || component.name || "component"}-${i}`,
          id: component.id || `component-${rowIndex}`,
          number: rowIndex + 1,
          name: String(component.name || ""),
          profile: String(component.profile || ""),
          normalizedProfile: normalizeProfile(component.profile),
          colorHsl: normalizeHsl(component.colorHsl),
          length,
          quantity: 1,
        });
      }
    });
    return components;
  }

  function normalizeStock(sourceStock, warnings) {
    return (sourceStock || [])
      .map((item, index) => {
        const length = Number(item.length || 0);
        const rawQuantity = item.quantity === "" || item.quantity == null ? null : Number(item.quantity);
        if (rawQuantity === 0) warnings.push(`${item.name || `Stock row ${index + 1}`} has quantity 0 and will be ignored.`);
        const cost = item.cost === "" || item.cost == null || Number.isNaN(Number(item.cost)) ? null : Number(item.cost);
        return {
          stockId: item.id || `stock-${index}`,
          emoji: String(item.emoji || ""),
          name: String(item.name || ""),
          profile: String(item.profile || ""),
          normalizedProfile: normalizeProfile(item.profile),
          length,
          cost,
          quantity: rawQuantity === null ? null : Math.floor(rawQuantity),
          usageOrder: Number.isFinite(Number(item.usageOrder)) ? Number(item.usageOrder) : index + 1,
          preference: normalizeStockPreference(item.stockPreference || item.stockType || item.priorityMode),
        };
      })
      .filter((item) => item.length > 0 && (item.quantity === null || item.quantity > 0));
  }

  function groupByProfile(items) {
    const groups = new Map();
    items.forEach((item) => {
      const key = item.normalizedProfile || "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });
    return groups;
  }

  function canUseAnotherBoard(stockItem, boardsUsedFromRow) {
    return stockItem.quantity === null || boardsUsedFromRow < stockItem.quantity;
  }

  function bestPatternForStock(stockItem, remaining, kerf) {
    const candidates = remaining.filter((component) => component.length <= stockItem.length + EPS);
    let best = null;

    function search(start, current) {
      const measurement = measurePattern(stockItem.length, current, kerf);
      if (!measurement.fits) return;
      if (current.length && (!best || comparePatternCandidate(measurement, current, best) < 0)) {
        best = { components: current.slice(), ...measurement };
      }
      for (let i = start; i < candidates.length; i++) {
        current.push(candidates[i]);
        search(i + 1, current);
        current.pop();
      }
    }

    search(0, []);
    return best;
  }

  function comparePatternCandidate(measurement, components, best) {
    return compareNumbers(measurement.scrap, best.scrap)
      || compareNumbers(best.used, measurement.used)
      || compareNumbers(best.components.length, components.length);
  }

  function measurePattern(stockLength, components, kerf) {
    const used = components.reduce((sum, component) => sum + component.length, 0);
    const minimumLength = used + Math.max(0, components.length - 1) * kerf;
    if (minimumLength > stockLength + EPS) return { fits: false };

    const afterBetweenCuts = stockLength - minimumLength;
    const finalCutWaste = afterBetweenCuts > EPS ? Math.min(kerf, afterBetweenCuts) : 0;
    const waste = Math.max(0, (components.length - 1) * kerf + finalCutWaste);
    const scrap = Math.max(0, stockLength - used - waste);
    return { fits: true, used, waste, scrap };
  }

  function buildUsedStock(stockItem, pattern, candidate) {
    return {
      id: stockItem.stockId,
      sourceStockId: stockItem.stockId,
      emoji: stockItem.emoji,
      name: stockItem.name,
      profile: stockItem.profile,
      profileGroup: stockItem.normalizedProfile,
      length: stockItem.length,
      cost: stockItem.cost === null ? "" : stockItem.cost,
      quantity: 1,
      usageOrder: stockItem.usageOrder,
      stockPreference: stockItem.preference,
      strategy: candidate?.id || "user-order",
      strategyLabel: candidate?.label || "Visible row order",
      used: pattern.used,
      waste: pattern.waste,
      components: pattern.components,
    };
  }

  function summarizeUnassigned(components) {
    const map = new Map();
    components.forEach((component) => {
      const key = `${component.name}|${component.profile}|${component.length}|${component.reason || ""}`;
      const current = map.get(key) || { name: component.name, profile: component.profile, length: component.length, quantity: 0, reason: component.reason || "" };
      current.quantity++;
      map.set(key, current);
    });
    return Array.from(map.values());
  }

  function sortByUsage(stock) {
    return [...stock].sort((a, b) => a.usageOrder - b.usageOrder || a.length - b.length);
  }

  function sortComponentsForPacking(components) {
    return [...components].sort((a, b) => b.length - a.length || a.number - b.number || String(a.name).localeCompare(String(b.name)));
  }

  function normalizeStockPreference(value) {
    const key = String(value || "auto").trim().toLowerCase();
    if (["priority", "use-first", "prefer", "preferred"].includes(key)) return "use-first";
    if (["deprioritize", "use-last", "avoid", "last"].includes(key)) return "use-last";
    if (["offcut", "awkward", "leftover", "scrap"].includes(key)) return "offcut";
    if (["full-sheet", "full", "sheet", "large-sheet"].includes(key)) return "full-sheet";
    return "auto";
  }

  function preferenceWeight(stockItem, target) {
    if (stockItem.preference === target) return 0;
    if (stockItem.preference === "use-first") return 1;
    if (stockItem.preference === "auto") return 2;
    if (stockItem.preference === "use-last") return 3;
    if (stockItem.preference === "full-sheet") return 4;
    return 2;
  }

  function fullSheetWeight(stockItem) {
    if (stockItem.preference === "offcut" || stockItem.preference === "use-first") return 0;
    if (stockItem.preference === "auto") return 1;
    if (stockItem.preference === "use-last") return 2;
    if (stockItem.preference === "full-sheet") return 3;
    return 1;
  }

  function priorityFirstWeight(stockItem) {
    if (stockItem.preference === "use-first" || stockItem.preference === "offcut") return 0;
    if (stockItem.preference === "auto") return 1;
    if (stockItem.preference === "full-sheet") return 2;
    if (stockItem.preference === "use-last") return 3;
    return 1;
  }

  function priorityLastWeight(stockItem) {
    if (stockItem.preference === "use-last" || stockItem.preference === "full-sheet") return 0;
    if (stockItem.preference === "auto") return 1;
    if (stockItem.preference === "offcut") return 2;
    if (stockItem.preference === "use-first") return 3;
    return 1;
  }

  function mixedPriorityWeight(stockItem) {
    if (stockItem.preference === "offcut") return -20 + stockItem.length * 0.01;
    if (stockItem.preference === "use-first") return -10 + stockItem.usageOrder * 0.01;
    if (stockItem.preference === "auto") return stockItem.length * 0.02;
    if (stockItem.preference === "use-last") return 50 + stockItem.usageOrder * 0.01;
    if (stockItem.preference === "full-sheet") return 100 + stockItem.length * 0.01;
    return 0;
  }

  function seededShuffle(items, seed) {
    const result = [...items];
    let state = seed || 1;
    for (let i = result.length - 1; i > 0; i--) {
      state = (state * 1664525 + 1013904223) >>> 0;
      const j = state % (i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function hashString(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index++) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function materialWasteForBoard(board) {
    return Math.max(0, board.length - board.components.reduce((sum, component) => sum + component.length, 0));
  }

  function normalizeProfile(profile) {
    return String(profile || "").trim().toLowerCase();
  }

  function normalizeHsl(value) {
    if (!value || typeof value !== "object") return null;
    const h = clampNumber(value.h, 0, 359, 24);
    const s = clampNumber(value.s, 30, 95, 72);
    const l = clampNumber(value.l, 25, 80, 58);
    return { h, s, l };
  }

  function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function displayProfile(profile) {
    return profile || "Blank";
  }

  function profileSuffix(profile) {
    return profile ? ` [${profile}]` : " [Blank]";
  }

  function compareNumbers(a, b) {
    if (Math.abs(a - b) <= EPS) return 0;
    return a < b ? -1 : 1;
  }

  function postProgress(context) {
    if (typeof postMessage !== "function") return;
    postMessage({
      type: "progress",
      states: context.states,
      bestBoards: context.bestBoards,
    });
  }

  function handleMessage(event) {
    try {
      const result = optimizeCutlist(event.data.stock, event.data.components, event.data.kerf);
      postMessage({ type: "result", result });
    } catch (error) {
      postMessage({ type: "error", reason: error.message || String(error) });
    }
  }

  if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
    self.addEventListener("message", handleMessage);
  }

  if (typeof module !== "undefined") {
    module.exports = {
      optimizeCutlist,
      measurePattern,
    };
  }
}());
