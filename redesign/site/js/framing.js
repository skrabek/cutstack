/* Wall framing: turns wall sections into plates and studs. Same arithmetic as the old app. */
(function (root) {
  "use strict";
  const CS = root.CS = root.CS || {};
  const whole = (value, min, max, fallback) => { const n = parseInt(value, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
  CS.FRAMING_ROLES = {
    "bottom-plate": { name: "Bottom plate", color: { h: 205, s: 68, l: 54 } },
    "top-plate": { name: "Top plate", color: { h: 265, s: 58, l: 60 } },
    "common-stud": { name: "Common stud", color: { h: 38, s: 82, l: 58 } },
    "end-stud": { name: "End stud", color: { h: 350, s: 72, l: 61 } },
    "plate-splice-stud": { name: "Plate splice stud", color: { h: 142, s: 60, l: 48 } },
  };

  CS.defaultFramingStock = (s) => {
    const key = CS.key(s.framing.settings.profile);
    return ((key && s.stock.find((r) => CS.key(r.profile) === key)) || s.stock[0] || {}).id || "";
  };
  CS.stockLabel = (r, s) => `${r.name || "Board"}${r.profile ? ` / ${r.profile}` : ""} / ${CS.length(r.length, s.units, CS.prefs)} ${s.units} / ${r.quantity === "" || r.quantity == null ? "no limit" : `${r.quantity} available`}`;

  // Plates longer than the board are split at the board's length.
  function splitPlate(length, stockLength) {
    const segments = [];
    let remaining = length;
    while (remaining > stockLength + 0.0001) { segments.push(stockLength); remaining -= stockLength; }
    if (remaining > 0.0001) segments.push(remaining);
    return segments;
  }

  function buildSection(section, index, s, spacing, studLength, addSplice) {
    const out = { id: section.id, name: section.name || `Section ${index + 1}`, valid: false };
    const length = Number(section.length);
    const stock = s.stock.find((r) => r.id === section.stockId);
    const stockLength = Number(stock && stock.length);
    if (!(length > 0)) return { ...out, error: "Add a length.", col: "length" };
    if (!stock) return { ...out, error: "Choose which board to cut it from.", col: "stockId" };
    if (!(stockLength > 0)) return { ...out, error: "The board it is cut from needs a length.", col: "stockId" };
    if (Number.isFinite(studLength) && studLength > stockLength) return { ...out, error: "The studs are longer than the board. Choose a longer board.", col: "stockId" };
    const studs = [0];
    for (let at = spacing; at < length; at += spacing) studs.push(at);
    if (Math.abs(studs[studs.length - 1] - length) > 0.0001) studs.push(length);
    const plates = splitPlate(length, stockLength);
    const splices = [];
    plates.slice(0, -1).reduce((at, p) => { splices.push(at + p); return at + p; }, 0);
    const supports = addSplice ? splices.filter((at) => !studs.some((x) => Math.abs(x - at) <= 0.01)) : [];
    const ends = whole(section.endStudsPerEnd, 0, 20, 1);
    return { ...out, valid: true, length, stock, stockLength, profile: stock.profile || "", plates, splices, supports, studs, endStudsPerEnd: ends, commonStuds: Math.max(0, studs.length - 2), endStuds: ends * 2 };
  }

  CS.buildFraming = (s) => {
    const set = s.framing.settings;
    const problems = [];
    const wallHeight = CS.parseLength(set.wallHeight, s.units);
    const plate = CS.parseLength(set.plateThickness, s.units);
    const spacingIn = Number(set.studSpacing);
    const bottoms = whole(set.bottomPlateCount, 0, 20, 1), tops = whole(set.topPlateCount, 0, 20, 2);
    if (!(wallHeight > 0)) problems.push({ field: "wallHeight", text: "Enter a wall height." });
    if (!Number.isFinite(plate)) problems.push({ field: "plateThickness", text: "Enter a plate thickness, or 0." });
    const studLength = wallHeight - (bottoms + tops) * plate;
    if (Number.isFinite(studLength) && studLength <= 0) problems.push({ field: "wallHeight", text: "The wall must be taller than its plates." });
    const sections = s.framing.sections.map((sec, i) => buildSection(sec, i, s, CS.convert(spacingIn, "in", s.units), studLength, set.addSpliceSupport !== false));
    const valid = sections.filter((x) => x.valid);
    if (!valid.length || problems.length) return { ok: false, problems, sections, studLength };

    const grouped = new Map();
    const add = (role, name, x, length, quantity) => {
      if (!quantity) return;
      const title = x.name.trim() ? `${x.name.trim()} - ${name}` : name;
      const key = [role, title, CS.key(x.profile), Math.round(length * 10000) / 10000, x.stock.id].join("|");
      const now = grouped.get(key);
      if (now) { now.quantity += quantity; now.sectionIds = [...new Set([...now.sectionIds, x.id])]; } else grouped.set(key, { role, name: title, profile: x.profile, length, quantity, colorHsl: { ...CS.FRAMING_ROLES[role].color }, sectionIds: [x.id], stockId: x.stock.id });
    };
    valid.forEach((x) => {
      x.plates.forEach((p) => add("bottom-plate", bottoms === 1 ? "Bottom plate" : "Bottom plates", x, p, bottoms));
      x.plates.forEach((p) => add("top-plate", tops === 1 ? "Top plate" : "Top plates", x, p, tops));
      add("common-stud", "Common stud", x, studLength, x.commonStuds);
      add("end-stud", "End stud", x, studLength, x.endStuds);
      add("plate-splice-stud", "Plate splice stud", x, studLength, x.supports.length);
    });
    const sum = (fn) => valid.reduce((n, x) => n + fn(x), 0);
    return {
      ok: true, problems, sections, valid, pieces: [...grouped.values()], studLength, wallHeight, plate, spacingIn, bottoms, tops,
      totals: { length: sum((x) => x.length), common: sum((x) => x.commonStuds), end: sum((x) => x.endStuds), splice: sum((x) => x.supports.length) },
    };
  };

  // Adds the pieces to the board parts list, replacing earlier framing rows when asked to.
  CS.addFramingParts = (s, plan) => {
    if (s.framing.settings.replaceGenerated !== false) s.components = s.components.filter((r) => r.source !== "wall-framing");
    const rows = plan.pieces.map((p) => CS.makeRow.component({ name: p.name, profile: p.profile, length: p.length, quantity: p.quantity, colorHsl: p.colorHsl, source: "wall-framing", framingRole: p.role, framingStockId: p.stockId, framingSectionIds: p.sectionIds }));
    s.components.push(...rows);
    s.framing.lastGeneratedAt = new Date().toISOString();
    return rows.length;
  };

  if (typeof module !== "undefined") module.exports = CS;
}(typeof window !== "undefined" ? window : globalThis));
