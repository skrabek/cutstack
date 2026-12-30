/* The editable tables: boards, parts, sheets, sheet parts and wall sections.
   Real inputs in a real table. Edits patch the row in place, so focus and clicks are never lost;
   only adding, moving, deleting, pasting and undo draw the table again. */
(function () {
  "use strict";
  const CS = window.CS, h = CS.escape, S = CS.state;

  const NAME = (what) => ({ key: "name", label: "Name", type: "text", help: `What you call this ${what}. It shows on the cut plan.` });
  const MATERIAL_STOCK = { key: "profile", label: "Material", type: "text", help: "The kind and size of material, such as 2x4 or birch ply. Parts are only cut from stock with the same material." };
  const MATERIAL_PART = { key: "profile", label: "Material", type: "material", help: "Which stock to cut it from. It must match a material in your stock list. Capital letters don't matter." };
  const HINT = (what) => ({ key: "stockPreference", label: "When to use", type: "select", options: CS.USE_HINTS, extra: true, blank: "auto", help: `Leave on No preference to let CutStack decide. Otherwise say which ${what} to use up first, save for last or keep whole.` });

  const GRIDS = CS.GRIDS = {
    stock: {
      word: "board", title: "Stock", sub: "The boards you have or can buy.", mark: "emoji", icon: "package",
      empty: ["What boards can you use?", "List the boards you have, or the sizes your store sells."],
      cols: [NAME("board"), MATERIAL_STOCK, { key: "length", label: "Length", type: "length", help: "How long one board is." }, { key: "quantity", label: "Quantity", type: "count", placeholder: "No limit", min: 0, help: "How many you have. Leave it blank if you can buy as many as you need." }, { key: "cost", label: "Price each", type: "price", help: "Optional. The price of one board, used to add up the cost." }, HINT("boards")],
    },
    component: {
      word: "part", title: "Parts", sub: "The pieces you need to cut.", mark: "color", icon: "tools",
      empty: ["What do you need to cut?", "Add each part once and say how many you need, or paste a list from a spreadsheet."],
      cols: [NAME("part"), MATERIAL_PART, { key: "length", label: "Length", type: "length", help: "The finished length of the part." }, { key: "quantity", label: "Quantity", type: "count", min: 0, help: "How many of this part you need." }],
    },
    flatSheet: {
      word: "sheet", title: "Stock", sub: "The sheets you have or can buy.", mark: "number", icon: "package",
      empty: ["What sheets can you use?", "List the plywood, panels or other rectangular sheets you have."],
      cols: [NAME("sheet"), MATERIAL_STOCK, { key: "width", label: "Width", type: "length", help: "The side drawn left to right." }, { key: "height", label: "Height", type: "length", help: "The side drawn top to bottom." }, { key: "quantity", label: "Quantity", type: "count", min: 1, need: true, help: "How many sheets you have. Sheets always need a number." }, { key: "cost", label: "Price each", type: "price", help: "Optional. The price of one sheet, used to add up the cost." }, HINT("sheets")],
    },
    flatPart: {
      word: "part", title: "Parts", sub: "The rectangles you need to cut.", mark: "color", icon: "tools",
      empty: ["What do you need to cut?", "Add each part once and say how many you need, or paste a list from a spreadsheet."],
      cols: [NAME("part"), MATERIAL_PART, { key: "width", label: "Width", type: "length", help: "The side drawn left to right." }, { key: "height", label: "Height", type: "length", help: "The side drawn top to bottom." }, { key: "quantity", label: "Quantity", type: "count", min: 1, need: true, help: "How many of this part you need." }, { key: "rotate", label: "Can turn", type: "check", blank: true, help: "Tick if the part may be turned a quarter turn to fit better." }, { key: "grain", label: "Grain", type: "select", options: CS.GRAIN, extra: true, blank: "none", help: "Choose Fixed when the grain or pattern must keep its direction. The part is then never turned." }],
    },
    framingSection: {
      word: "section", title: "Wall sections", sub: "Each section is one straight run of wall with its own end studs.", mark: "number", icon: "stack",
      empty: ["Which walls are you framing?", "Add a section for each straight run of wall."],
      cols: [NAME("section"), { key: "length", label: "Length", type: "length", help: "How long this run of wall is." }, { key: "stockId", label: "Cut from", type: "board", help: "Which board from your Boards list to cut plates and studs from." }, { key: "endStudsPerEnd", label: "Studs at each end", type: "count", min: 0, max: 20, help: "How many studs to put at each end of the section." }],
    },
  };
  const selected = {}, showExtra = {}, range = { sheet: null };
  Object.keys(GRIDS).forEach((sheet) => { selected[sheet] = new Set(); });

  const locked = (row) => row.locked === true;
  const errorKey = (sheet, col, id) => `${sheet}:${col}:${id}`;
  const extraUsed = (sheet) => GRIDS[sheet].cols.filter((c) => c.extra).some((c) => CS.rows(sheet).some((r) => r[c.key] !== c.blank));
  const visible = (sheet) => GRIDS[sheet].cols.filter((c) => !c.extra || showExtra[sheet] || extraUsed(sheet));
  const wrap = (sheet) => CS.$(`#grid-${sheet}`);
  const input = (sheet, id, key) => wrap(sheet) && CS.$(`tr[data-id="${CSS.escape(id)}"] [data-col="${key}"]`, wrap(sheet));
  const title = (sheet, i) => `${GRIDS[sheet].word} ${i + 1}`;

  // ---------- values in and out ----------

  function show(row, col) {
    const v = row[col.key];
    if (col.type === "length") return CS.lengthForInput(v, S.units, CS.prefs);
    return v == null ? "" : String(v);
  }
  // For the clipboard: what a spreadsheet would expect.
  const plain = (row, col) => {
    if (col.type === "check") return row[col.key] ? "Yes" : "No";
    if (col.type === "select") return col.options.find(([v]) => v === row[col.key])?.[1] || "";
    if (col.type === "board") { const b = S.stock.find((r) => r.id === row.stockId); return b ? CS.stockLabel(b, S) : ""; }
    return show(row, col);
  };

  // Puts typed or pasted text in a row. Returns an error message, or "" when it worked.
  function put(sheet, row, col, raw) {
    const text = String(raw ?? "").trim();
    const key = errorKey(sheet, col.key, row.id);
    delete S.errors[key];
    const fail = (message) => { S.errors[key] = { text, message }; return message; };
    if (col.type === "length") {
      if (!text) { row[col.key] = ""; return ""; }
      const value = CS.parseLength(text, S.units);
      if (Number.isNaN(value)) return fail(S.units === "in" || S.units === "ft" ? "Try 24 1/2, 8ft or 600mm." : "Try 600, 60cm or 24in.");
      if (value === 0) return fail("Must be more than 0.");
      // Keep the exact value when the text is just what was already shown
      if (text !== show(row, col)) row[col.key] = value;
    } else if (col.type === "count") {
      if (!text) { row[col.key] = ""; return ""; }
      const value = Number(text.replace(/,/g, ""));
      if (!Number.isInteger(value) || value < 0) return fail("Use a whole number.");
      if (col.max && value > col.max) return fail(`Use ${col.max} or fewer.`);
      row[col.key] = value;
    } else if (col.type === "price") {
      if (!text) { row[col.key] = ""; return ""; }
      const value = Number(text.replace(/[^\d.,-]/g, "").replace(/,(?=\d{3})/g, ""));
      if (!Number.isFinite(value) || value < 0 || !/\d/.test(text)) return fail("Use a number, such as 14.50.");
      row[col.key] = value;
    } else if (col.type === "check") {
      row[col.key] = typeof raw === "boolean" ? raw : !/^(no|n|false|0|off|)$/i.test(text);
    } else if (col.type === "select") {
      if (col.key === "stockPreference") row[col.key] = CS.hint(text);
      else row[col.key] = (col.options.find(([v, l]) => CS.key(v) === CS.key(text) || CS.key(l) === CS.key(text)) || [col.blank])[0];
    } else if (col.type === "board") {
      const match = S.stock.find((b) => b.id === text) || S.stock.find((b) => CS.key(CS.stockLabel(b, S)) === CS.key(text)) || S.stock.find((b) => b.name && CS.key(b.name) === CS.key(text));
      row.stockId = match ? match.id : "";
    } else row[col.key] = text;
    return "";
  }

  // ---------- drawing ----------

  const materials = (sheet) => {
    const seen = new Map();
    (sheet === "component" ? S.stock : S.flat.sheets).forEach((r) => { const k = CS.key(r.profile); if (k && !seen.has(k)) seen.set(k, r); });
    return [...seen.values()];
  };
  function warning(sheet, row, col) {
    if (col.type !== "material" || !materials(sheet).length) return "";
    if (CS.key(row.profile)) return materials(sheet).some((r) => CS.key(r.profile) === CS.key(row.profile)) ? "" : "Not in your stock list.";
    const anyBlank = (sheet === "component" ? S.stock : S.flat.sheets).some((r) => !CS.key(r.profile));
    return !anyBlank && (row.length || row.width) ? "Choose a material." : "";
  }

  function control(sheet, row, col, i) {
    const id = `${sheet}-${row.id}-${col.key}`;
    const error = S.errors[errorKey(sheet, col.key, row.id)];
    const warn = error ? "" : warning(sheet, row, col);
    const lock = locked(row);
    const attrs = `id="${h(id)}" data-col="${col.key}" ${error ? "aria-invalid=\"true\"" : ""} ${error || warn ? `aria-describedby="${h(id)}-note"` : ""}`;
    const name = `<label class="cell-label" for="${h(id)}">${col.label}<span class="vh"> for ${title(sheet, i)}</span></label>`;
    let field;
    if (col.type === "check") field = `<input type="checkbox" class="checkbox" ${attrs} ${row[col.key] ? "checked" : ""} ${lock ? "disabled" : ""}>`;
    else if (col.type === "select") field = `<select class="select" ${attrs} ${lock ? "disabled" : ""}>${col.options.map(([v, l]) => `<option value="${v}" ${v === row[col.key] ? "selected" : ""}>${h(l)}</option>`).join("")}</select>`;
    else if (col.type === "board") field = `<select class="select" ${attrs} ${lock ? "disabled" : ""}><option value="">${S.stock.length ? "Choose a board" : "No boards yet"}</option>${S.stock.map((b) => `<option value="${h(b.id)}" ${b.id === row.stockId ? "selected" : ""}>${h(CS.stockLabel(b, S))}</option>`).join("")}</select>`;
    else {
      const number = ["length", "count", "price"].includes(col.type);
      const mode = col.type === "count" ? "numeric" : col.type === "price" ? "decimal" : "text";
      field = `<input type="text" class="input${number ? " is-number" : ""}" autocomplete="off" ${number ? "spellcheck=\"false\"" : ""} inputmode="${mode}" enterkeyhint="next" ${attrs} value="${h(error ? error.text : show(row, col))}" ${col.placeholder ? `placeholder="${col.placeholder}"` : ""} ${lock ? "readonly" : ""} ${col.type === "material" ? "role=\"combobox\" aria-expanded=\"false\" aria-autocomplete=\"list\" aria-haspopup=\"listbox\"" : ""}>`;
    }
    const note = error ? `<span class="field-note is-error" id="${h(id)}-note">${CS.icon("alert", 12)}${h(error.message)}</span>` : warn ? `<span class="field-note is-warning" id="${h(id)}-note">${CS.icon("alert", 12)}${h(warn)}</span>` : "";
    return name + field + note;
  }

  const cellClass = (col) => `cell-${col.key}${["length", "count", "price"].includes(col.type) ? " is-number" : ""}`;
  function mark(sheet, row, i) {
    const kind = GRIDS[sheet].mark;
    const lock = locked(row) ? "aria-disabled=\"true\"" : "";
    if (kind === "color") return `<button type="button" class="part-tag is-button" style="${CS.partVars(row.colorHsl)}" data-do="color" ${lock} aria-label="Part ${i + 1}, ${CS.colorName(row.colorHsl)}. Change colour">${i + 1}</button>`;
    if (kind === "emoji") return `<button type="button" class="marker" data-do="marker" ${lock} aria-label="Marker for board ${i + 1}: ${h(row.emoji)}. Change marker">${h(row.emoji)}</button>`;
    return `<span class="row-number">${i + 1}</span>`;
  }

  const rowHtml = (sheet, row, i) => {
    const name = `${title(sheet, i)}${row.name ? `, ${row.name}` : ""}`;
    return `<tr role="row" data-id="${h(row.id)}" class="${locked(row) ? "is-locked" : ""}${selected[sheet].has(row.id) ? " is-selected" : ""}">
      <td role="cell" class="cell-pick"><span class="grab" data-grab title="Drag to move" aria-hidden="true">${CS.icon("grabber")}</span><input type="checkbox" class="checkbox" data-pick aria-label="Select ${h(name)}" ${selected[sheet].has(row.id) ? "checked" : ""}></td>
      <th role="rowheader" scope="row" class="cell-mark"><span class="vh">${h(name)}</span>${mark(sheet, row, i)}</th>
      ${visible(sheet).map((col) => `<td role="cell" class="${cellClass(col)}">${control(sheet, row, col, i)}</td>`).join("")}
      <td role="cell" class="cell-actions"><button type="button" class="btn btn-invisible btn-icon${locked(row) ? " is-on" : ""}" data-do="lock" aria-pressed="${locked(row)}" aria-label="Lock ${h(name)}" title="${locked(row) ? "Unlock row" : "Lock row"}">${CS.icon(locked(row) ? "lock" : "unlock")}</button><button type="button" class="btn btn-invisible btn-icon" data-do="menu" aria-haspopup="menu" aria-expanded="false" aria-label="More actions for ${h(name)}">${CS.icon("kebab-horizontal")}</button></td>
    </tr>`;
  };

  // The whole table. Focus goes back to the same cell.
  CS.drawGrid = (sheet) => {
    const box = wrap(sheet);
    if (!box) return;
    const grid = GRIDS[sheet], rows = CS.rows(sheet);
    selected[sheet].forEach((id) => { if (!rows.some((r) => r.id === id)) selected[sheet].delete(id); });
    const active = document.activeElement, held = box.contains(active) && active.closest("tr[data-id]");
    const back = held && [held.dataset.id, active.dataset.col, active.dataset.do, active.hasAttribute("data-pick")];
    if (!rows.length) {
      box.innerHTML = `<div class="blankslate"><span class="blankslate-icon">${CS.icon(grid.icon, 24)}</span><h3>${grid.empty[0]}</h3><p>${grid.empty[1]}</p></div>`;
    } else {
      const all = selected[sheet].size === rows.length;
      box.innerHTML = `<div class="table-box"><table role="table" class="table grid" aria-label="${h(grid.title)}">
        <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col" class="cell-pick"><label class="pick-all"><input type="checkbox" class="checkbox" data-pick-all aria-label="Select all rows" ${all ? "checked" : ""}><span class="only-phone">Select all</span></label></th><th role="columnheader" scope="col" class="cell-mark"><span class="vh">Number</span></th>
        ${visible(sheet).map((c) => `<th role="columnheader" scope="col" class="${cellClass(c)}">${c.label}${c.type === "length" ? ` <span class="unit">(${S.units})</span>` : c.type === "price" ? ` <span class="unit">(${h(S.priceSymbol)})</span>` : ""}</th>`).join("")}
        <th role="columnheader" scope="col" class="cell-actions"><span class="vh">Actions</span></th></tr></thead>
        <tbody role="rowgroup">${rows.map((row, i) => rowHtml(sheet, row, i)).join("")}</tbody></table></div>`;
      const some = selected[sheet].size > 0 && !all;
      CS.$("[data-pick-all]", box).indeterminate = some;
    }
    drawBar(sheet);
    if (back) {
      const tr = CS.$(`tr[data-id="${CSS.escape(back[0])}"]`, box);
      const el = tr && (back[1] ? CS.$(`[data-col="${back[1]}"]`, tr) : back[2] ? CS.$(`[data-do="${back[2]}"]`, tr) : back[3] ? CS.$("[data-pick]", tr) : null);
      if (el) el.focus({ preventScroll: true });
    }
    paintRange();
  };

  // Just one row's cells, without replacing the input that has focus.
  function patch(sheet, row) {
    const tr = wrap(sheet) && CS.$(`tr[data-id="${CSS.escape(row.id)}"]`, wrap(sheet));
    if (!tr) return;
    const i = CS.rows(sheet).indexOf(row);
    visible(sheet).forEach((col) => {
      const td = CS.$(`.cell-${col.key}`, tr), now = CS.$("[data-col]", td);
      const fresh = document.createElement("div");
      fresh.innerHTML = control(sheet, row, col, i);
      const next = CS.$("[data-col]", fresh);
      if (next.type === "checkbox") now.checked = next.checked; else if (now.value !== next.value) now.value = next.value;
      ["aria-invalid", "aria-describedby"].forEach((a) => (next.hasAttribute(a) ? now.setAttribute(a, next.getAttribute(a)) : now.removeAttribute(a)));
      const note = CS.$(".field-note", td), newNote = CS.$(".field-note", fresh);
      if (note && newNote) { if (note.outerHTML !== newNote.outerHTML) note.replaceWith(newNote); } else if (note) note.remove(); else if (newNote) td.append(newNote);
    });
    const name = `${title(sheet, i)}${row.name ? `, ${row.name}` : ""}`;
    CS.$(".cell-mark .vh", tr).textContent = name;
    CS.$("[data-pick]", tr).setAttribute("aria-label", `Select ${name}`);
    CS.$("[data-do=lock]", tr).setAttribute("aria-label", `Lock ${name}`);
    CS.$("[data-do=menu]", tr).setAttribute("aria-label", `More actions for ${name}`);
  }
  CS.patchNotes = (sheet) => CS.rows(sheet).forEach((row) => patch(sheet, row));

  function drawBar(sheet) {
    const bar = CS.$(`#bar-${sheet}`);
    if (!bar) return;
    const n = selected[sheet].size;
    bar.hidden = !n;
    CS.$("[data-count]", bar).textContent = `${n} selected`;
  }

  // ---------- changing rows ----------

  const changed = (sheet, options) => CS.onEdit(sheet, options);

  CS.addRow = (sheet, values = {}, { focus = true, quiet = false } = {}) => {
    if (!quiet) CS.history.push(`add ${GRIDS[sheet].word}`);
    const rows = CS.rows(sheet), last = rows[rows.length - 1];
    // A new row usually has the same material as the one above it.
    const carry = last && last.profile && !values.name ? { profile: last.profile } : {};
    if (sheet === "framingSection") { carry.name = `Section ${rows.length + 1}`; carry.stockId = last?.stockId || CS.defaultFramingStock(S); }
    const row = CS.makeRow[sheet]({ ...carry, ...values });
    rows.push(row);
    CS.drawGrid(sheet);
    changed(sheet);
    if (focus) { const el = input(sheet, row.id, visible(sheet)[0].key); el.focus(); el.select(); el.scrollIntoView({ block: "nearest" }); }
    return row;
  };

  CS.moveRow = (sheet, id, to) => {
    const rows = CS.rows(sheet), from = rows.findIndex((r) => r.id === id);
    if (from < 0 || to < 0 || to >= rows.length || to === from) return;
    CS.history.push(`move ${GRIDS[sheet].word}`);
    rows.splice(to, 0, rows.splice(from, 1)[0]);
    CS.renumber();
    CS.drawGrid(sheet);
    changed(sheet);
    CS.announce(`Moved to row ${to + 1} of ${rows.length}`);
  };

  CS.deleteRows = (sheet, ids) => {
    const rows = CS.rows(sheet), going = rows.filter((r) => ids.includes(r.id) && !locked(r)), kept = ids.length - going.length;
    const word = GRIDS[sheet].word;
    if (!going.length) { CS.notice("warning", kept === 1 ? `That ${word} is locked` : "Those rows are locked", { body: "Unlock a row before you delete it." }); return; }
    const at = rows.indexOf(going[0]);
    CS.history.push(`delete ${word}`);
    CS.SHEETS[sheet].set(rows.filter((r) => !going.includes(r)));
    going.forEach((r) => { selected[sheet].delete(r.id); Object.keys(S.errors).forEach((k) => { if (k.startsWith(`${sheet}:`) && k.endsWith(`:${r.id}`)) delete S.errors[k]; }); });
    CS.renumber();
    CS.drawGrid(sheet);
    changed(sheet);
    const left = CS.rows(sheet), next = left[Math.min(at, left.length - 1)];
    const target = next ? input(sheet, next.id, visible(sheet)[0].key) : CS.$(`[data-add="${sheet}"]`);
    if (target) target.focus({ preventScroll: true });
    CS.notice(kept ? "warning" : "success", `Deleted ${CS.plural(going.length, word)}`, { body: kept ? `${CS.plural(kept, "locked row")} kept.` : "", action: { label: "Undo", run: CS.undo } });
  };
  CS.deleteSelected = (sheet) => CS.deleteRows(sheet, [...selected[sheet]]);
  CS.clearSelected = () => Object.values(selected).forEach((s) => s.clear());

  function toggleLock(sheet, row) {
    CS.history.push(locked(row) ? "unlock row" : "lock row");
    row.locked = !locked(row);
    CS.drawGrid(sheet);
    changed(sheet, { replan: false });
    CS.announce(row.locked ? "Row locked" : "Row unlocked");
  }

  function rowMenu(sheet, row, button) {
    const rows = CS.rows(sheet), i = rows.indexOf(row), kind = GRIDS[sheet].mark;
    const back = () => CS.$(`tr[data-id="${CSS.escape(row.id)}"] [data-do=menu]`, wrap(sheet));
    CS.menu(button, [
      { label: "Move up", icon: "arrow-up", disabled: i === 0, run: () => { CS.moveRow(sheet, row.id, i - 1); back().focus(); } },
      { label: "Move down", icon: "arrow-down", disabled: i === rows.length - 1, run: () => { CS.moveRow(sheet, row.id, i + 1); back().focus(); } },
      { label: "Duplicate", icon: "copy", run: () => {
        CS.history.push("duplicate row");
        const { id, ...rest } = row;
        const color = kind === "color" ? { colorHsl: CS.defaultColor(rows.length) } : {};
        rows.splice(i + 1, 0, CS.makeRow[sheet]({ ...rest, ...color, locked: false, source: undefined }));
        CS.renumber(); CS.drawGrid(sheet); changed(sheet); back().focus();
      } },
      ...(kind === "color" ? [{ label: "Change colour", icon: "sliders", disabled: locked(row), run: () => pickColor(sheet, row) }] : kind === "emoji" ? [{ label: "Change marker", icon: "pencil", disabled: locked(row), run: () => pickMarker(sheet, row) }] : []),
      { label: locked(row) ? "Unlock" : "Lock", icon: locked(row) ? "unlock" : "lock", run: () => { toggleLock(sheet, row); back().focus(); } },
      "-",
      { label: "Delete", icon: "trash", danger: true, disabled: locked(row), note: locked(row) ? "Unlock it first" : "", run: () => CS.deleteRows(sheet, [row.id]) },
    ]);
  }

  async function pickColor(sheet, row) {
    if (locked(row)) return;
    const now = CS.colorHex(row.colorHsl);
    let own = now;
    const presets = Array.from({ length: 12 }, (_, i) => CS.normalizeColor({ h: i * 30 + 4, s: 72, l: i % 2 ? 46 : 62 }));
    const result = await CS.dialog({
      title: `Colour for ${row.name || "this part"}`,
      body: `<div class="swatches" role="group" aria-label="Colours">${presets.map((c, i) => `<button type="button" class="swatch" style="${CS.partVars(c)}" data-swatch="${i}" aria-label="${CS.colorName(c)}${i % 2 ? ", dark" : ", light"}" aria-pressed="${CS.colorHex(c) === now}">${CS.colorHex(c) === now ? CS.icon("check") : ""}</button>`).join("")}</div>
        <div class="field"><label for="own-colour">Or pick your own</label><input id="own-colour" type="color" value="${now}"></div>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Use colour", kind: "primary", value: "own" }],
      onOpen: (el, close) => {
        el.addEventListener("click", (e) => { const s = e.target.closest("[data-swatch]"); if (s) close(presets[s.dataset.swatch]); });
        CS.$("#own-colour", el).addEventListener("input", (e) => { own = e.target.value; });
      },
    });
    if (!result) return;
    CS.history.push("change colour");
    row.colorHsl = result === "own" ? CS.hexToColor(own) : result;
    CS.drawGrid(sheet);
    changed(sheet, { replan: false, recolor: true });
  }

  async function pickMarker(sheet, row) {
    if (locked(row)) return;
    let own = row.emoji;
    const result = await CS.dialog({
      title: `Marker for ${row.name || "this board"}`,
      body: `<div class="swatches" role="group" aria-label="Markers">${CS.MARKERS.map((m) => `<button type="button" class="swatch is-marker" data-marker="${m}" aria-pressed="${m === row.emoji}">${m}</button>`).join("")}</div>
        <div class="field"><label for="own-marker">Or type your own</label><input id="own-marker" class="input" maxlength="8" value="${h(row.emoji)}"><p class="caption">An emoji or a letter or two.</p></div>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Use marker", kind: "primary", value: "own", run: (form) => { own = CS.$("#own-marker", form).value.trim(); } }],
      onOpen: (el, close) => el.addEventListener("click", (e) => { const s = e.target.closest("[data-marker]"); if (s) { own = s.dataset.marker; close("own"); } }),
    });
    if (!result || !own) return;
    CS.history.push("change marker");
    row.emoji = own;
    CS.drawGrid(sheet);
    changed(sheet, { replan: false, recolor: true });
  }

  // ---------- the material list under a part's Material box ----------

  let list = null;
  function openMaterials(el, sheet, filter = "") {
    const all = materials(sheet);
    const options = filter ? all.filter((r) => CS.key(r.profile).includes(CS.key(filter))) : all;
    if (!options.length || el.readOnly) { CS.closeLayer(); return; }
    const box = document.createElement("div");
    box.className = "menu listbox";
    box.id = CS.uid("materials");
    box.setAttribute("role", "listbox");
    box.setAttribute("aria-label", "Materials in your stock list");
    box.innerHTML = options.map((r, i) => `<div role="option" class="menu-item" id="${box.id}-${i}" aria-selected="${CS.key(r.profile) === CS.key(el.value)}" data-value="${h(r.profile)}"><span class="menu-lead">${CS.key(r.profile) === CS.key(el.value) ? CS.icon("check") : ""}</span><span class="menu-text">${h(r.profile)}</span></div>`).join("");
    el.setAttribute("aria-controls", box.id);
    CS.openLayer(box, el, { minWidth: el.offsetWidth, onClose: () => { list = null; el.removeAttribute("aria-activedescendant"); el.removeAttribute("aria-controls"); } });
    list = { el, box, at: -1 };
    box.addEventListener("pointerdown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => { const o = e.target.closest("[role=option]"); if (o) choose(o.dataset.value); });
  }
  function choose(value) {
    const { el } = list;
    CS.closeLayer();
    if (el.value === value) return;
    el.value = value;
    commit(el);
  }
  function listKey(event) {
    const options = CS.$$("[role=option]", list.box);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      list.at = (list.at + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      options.forEach((o, i) => o.classList.toggle("is-active", i === list.at));
      options[list.at].scrollIntoView({ block: "nearest" });
      list.el.setAttribute("aria-activedescendant", options[list.at].id);
      return true;
    }
    if (event.key === "Enter" && list.at >= 0) { event.preventDefault(); choose(options[list.at].dataset.value); return true; }
    if (event.key === "Escape") { event.preventDefault(); CS.closeLayer(); return true; }
    return false;
  }

  // ---------- cells ----------

  function where(el) {
    const tr = el.closest && el.closest("tr[data-id]"), box = el.closest && el.closest("[data-grid]");
    if (!tr || !box) return null;
    const sheet = box.dataset.grid, r = CS.rows(sheet).findIndex((x) => x.id === tr.dataset.id);
    if (r < 0) return null;
    const cols = visible(sheet), c = cols.findIndex((x) => x.key === el.dataset.col);
    return { sheet, r, c, row: CS.rows(sheet)[r], col: cols[c], cols };
  }
  const cellAt = (sheet, r, c) => { const row = CS.rows(sheet)[r], col = visible(sheet)[c]; return row && col ? input(sheet, row.id, col.key) : null; };
  function go(sheet, r, c, select = true) {
    const el = cellAt(sheet, r, c);
    if (!el) return false;
    el.focus();
    if (select && el.select) el.select();
    return true;
  }

  // Has this cell been typed in since it was last stored?
  CS.cellDirty = (el) => { const at = where(el); if (!at) return false; const error = S.errors[errorKey(at.sheet, at.col.key, at.row.id)]; return el.value !== (error ? error.text : show(at.row, at.col)); };

  function commit(el) {
    const at = where(el);
    if (!at || !at.col) return;
    const { sheet, row, col } = at;
    const error = S.errors[errorKey(sheet, col.key, row.id)];
    const raw = el.type === "checkbox" ? el.checked : el.value;
    if (raw === (error ? error.text : col.type === "check" ? row[col.key] : show(row, col))) return;
    CS.history.push(`edit ${col.label.toLowerCase()}`);
    const message = put(sheet, row, col, raw);
    patch(sheet, row);
    if (message) CS.announce(`${col.label}: ${message}`);
    changed(sheet, { col: col.key });
  }

  // ---------- ranges, like a spreadsheet: Shift+arrows, copy, cut, paste, clear ----------

  const box2 = () => ({ r0: Math.min(range.r, range.r2), r1: Math.max(range.r, range.r2), c0: Math.min(range.c, range.c2), c1: Math.max(range.c, range.c2) });
  const many = () => range.sheet && (range.r !== range.r2 || range.c !== range.c2);
  function paintRange() {
    CS.$$(".in-range").forEach((el) => el.classList.remove("in-range"));
    if (!many()) return;
    const b = box2();
    for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) { const el = cellAt(range.sheet, r, c); if (el) el.closest("td").classList.add("in-range"); }
  }
  function setRange(at, r2 = at.r, c2 = at.c) {
    const had = many();
    Object.assign(range, { sheet: at.sheet, r: at.r, c: at.c, r2, c2 });
    if (had || many()) paintRange();
    if (many()) { const b = box2(); CS.announce(`${CS.plural(b.r1 - b.r0 + 1, "row")} by ${CS.plural(b.c1 - b.c0 + 1, "column")} selected`); }
  }
  const dropRange = () => { const had = many(); range.sheet = null; if (had) paintRange(); };
  const rangeText = () => {
    const b = box2(), cols = visible(range.sheet), lines = [];
    for (let r = b.r0; r <= b.r1; r++) lines.push(cols.slice(b.c0, b.c1 + 1).map((c) => plain(CS.rows(range.sheet)[r], c)).join("\t"));
    return lines.join("\n");
  };
  function clearRange() {
    const { sheet } = range, b = box2(), cols = visible(sheet);
    CS.history.push("clear cells");
    let skipped = 0;
    for (let r = b.r0; r <= b.r1; r++) {
      const row = CS.rows(sheet)[r];
      if (locked(row)) { skipped++; continue; }
      cols.slice(b.c0, b.c1 + 1).forEach((c) => put(sheet, row, c, c.type === "check" ? true : c.type === "select" ? c.blank : ""));
    }
    CS.patchNotes(sheet);
    changed(sheet);
    CS.announce(skipped ? `Cleared. ${CS.plural(skipped, "locked row")} kept.` : "Cleared");
  }
  function pasteAt(at, text) {
    const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
    const { sheet } = at, cols = visible(sheet), rows = CS.rows(sheet);
    let { r, c } = at, grid = lines;
    if (many()) {
      const b = box2(); r = b.r0; c = b.c0;
      // One copied cell fills the whole selection.
      if (lines.length === 1 && lines[0].length === 1) grid = Array.from({ length: b.r1 - b.r0 + 1 }, () => Array(b.c1 - b.c0 + 1).fill(lines[0][0]));
    }
    CS.history.push("paste");
    let skipped = 0, added = 0, bad = 0;
    grid.forEach((cells, i) => {
      if (!rows[r + i]) { rows.push(CS.makeRow[sheet]()); added++; }
      const row = rows[r + i];
      if (locked(row)) { skipped++; return; }
      cells.forEach((value, j) => { if (cols[c + j] && put(sheet, row, cols[c + j], value)) bad++; });
    });
    CS.drawGrid(sheet);
    go(sheet, r, c);
    changed(sheet);
    const extra = [added && `${CS.plural(added, "row")} added`, skipped && `${CS.plural(skipped, "locked row")} kept`, bad && `${CS.plural(bad, "cell")} to fix`].filter(Boolean).join(", ");
    CS.announce(`Pasted ${CS.plural(grid.length, "row")}${extra ? `. ${extra}` : ""}`);
  }

  // ---------- keyboard ----------

  function keydown(event) {
    const el = event.target, at = where(el);
    if (!at) return;
    const { sheet, r, c, row, cols } = at, rows = CS.rows(sheet), { key } = event;
    if (event.altKey && (key === "ArrowUp" || key === "ArrowDown") && !(at.col?.type === "material" && key === "ArrowDown" && list)) {
      event.preventDefault();
      if (at.col?.type === "material" && event.altKey && !event.shiftKey && key === "ArrowDown" && !list && el.value === "") { openMaterials(el, sheet); return; }
      commit(el);
      CS.moveRow(sheet, row.id, r + (key === "ArrowUp" ? -1 : 1));
      return;
    }
    if (c < 0) return;
    if (list && list.el === el && listKey(event)) return;
    const text = el.matches("input[type=text]");
    const command = event.ctrlKey || event.metaKey;
    const whole = !text || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
    if (event.shiftKey && key.startsWith("Arrow") && (key === "ArrowUp" || key === "ArrowDown" || whole || many())) {
      event.preventDefault();
      if (el.type !== "checkbox") commit(el);
      const on = range.sheet === sheet && range.r === r && range.c === c;
      const r2 = (on ? range.r2 : r) + (key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0), c2 = (on ? range.c2 : c) + (key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0);
      setRange(at, Math.max(0, Math.min(rows.length - 1, r2)), Math.max(0, Math.min(cols.length - 1, c2)));
      return;
    }
    if (command && key.toLowerCase() === "a" && whole) { event.preventDefault(); Object.assign(range, { sheet, r, c }); setRange({ sheet, r: 0, c: 0 }, rows.length - 1, cols.length - 1); return; }
    if ((key === "Delete" || key === "Backspace") && many()) { event.preventDefault(); clearRange(); return; }
    if (key === "Escape") {
      if (many()) { event.preventDefault(); dropRange(); return; }
      const error = S.errors[errorKey(sheet, at.col.key, row.id)], was = error ? error.text : show(row, at.col);
      if (text && el.value !== was) { event.preventDefault(); el.value = was; el.select(); }
      return;
    }
    if (event.altKey || command) return;
    if (key === "Enter") {
      event.preventDefault();
      if (el.type !== "checkbox") commit(el);
      const step = c + (event.shiftKey ? -1 : 1);
      if (step >= 0 && step < cols.length) go(sheet, r, step);
      else if (step < 0) go(sheet, r - 1, cols.length - 1);
      else if (!go(sheet, r + 1, 0)) CS.addRow(sheet);
      return;
    }
    if (el.tagName === "SELECT") return;
    if (key === "ArrowDown" && at.col.type === "material" && !el.value) { event.preventDefault(); openMaterials(el, sheet); listKey(event); return; }
    if (key === "ArrowUp" || key === "ArrowDown") { if (cellAt(sheet, r + (key === "ArrowUp" ? -1 : 1), c)) { event.preventDefault(); go(sheet, r + (key === "ArrowUp" ? -1 : 1), c); } return; }
    if (event.shiftKey) return;
    if (key === "ArrowLeft" && (!text || whole || (el.selectionStart === 0 && el.selectionEnd === 0))) { if (go(sheet, r, c - 1)) event.preventDefault(); }
    else if (key === "ArrowRight" && (!text || whole || el.selectionStart === el.value.length)) { if (go(sheet, r, c + 1)) event.preventDefault(); }
  }

  // ---------- drag to reorder (the row menu and Alt+arrows do the same without dragging) ----------

  function startDrag(event, handle) {
    const tr = handle.closest("tr"), sheet = handle.closest("[data-grid]").dataset.grid, body = tr.parentElement;
    const rows = [...body.children], from = rows.indexOf(tr);
    event.preventDefault();
    try { handle.setPointerCapture(event.pointerId); } catch { /* the pointer is already up */ }
    tr.classList.add("is-dragging");
    let to = from;
    const clear = () => rows.forEach((r) => r.classList.remove("drop-before", "drop-after"));
    const move = (e) => {
      const boxes = rows.map((r) => r.getBoundingClientRect());
      const over = boxes.findIndex((b) => e.clientY < b.top + b.height / 2);
      const gap = over < 0 ? rows.length : over;
      to = gap > from ? gap - 1 : gap;
      clear();
      if (to !== from) (gap < rows.length ? rows[gap] : rows[rows.length - 1]).classList.add(gap < rows.length ? "drop-before" : "drop-after");
      if (e.clientY < 60) window.scrollBy(0, -12); else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 12);
    };
    const end = (e) => {
      handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", end); handle.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", escape, true);
      clear(); tr.classList.remove("is-dragging");
      if (e && e.type === "pointerup" && to !== from) CS.moveRow(sheet, tr.dataset.id, to);
    };
    const escape = (e) => { if (e.key === "Escape") { e.preventDefault(); end(); } };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
    document.addEventListener("keydown", escape, true);
  }

  // ---------- wiring (once, on the page) ----------

  const inGrid = (event) => event.target.closest && event.target.closest("[data-grid]");
  document.addEventListener("change", (event) => {
    const box = inGrid(event), el = event.target;
    if (!box) return;
    const sheet = box.dataset.grid;
    if (el.hasAttribute("data-pick-all")) { selected[sheet].clear(); if (el.checked) CS.rows(sheet).forEach((r) => selected[sheet].add(r.id)); CS.drawGrid(sheet); const again = CS.$("[data-pick-all]", box); if (again) again.focus(); return; }
    if (el.hasAttribute("data-pick")) {
      const tr = el.closest("tr");
      selected[sheet][el.checked ? "add" : "delete"](tr.dataset.id);
      tr.classList.toggle("is-selected", el.checked);
      const all = CS.$("[data-pick-all]", box), n = selected[sheet].size;
      all.checked = n === CS.rows(sheet).length; all.indeterminate = n > 0 && !all.checked;
      drawBar(sheet);
      return;
    }
    if (el.dataset.col) commit(el);
  });
  document.addEventListener("input", (event) => { const at = inGrid(event) && where(event.target); if (at && at.col?.type === "material") openMaterials(event.target, at.sheet, event.target.value); });
  document.addEventListener("click", (event) => {
    const box = inGrid(event), el = event.target;
    if (!box) return;
    const button = el.closest("[data-do]");
    if (button) {
      const sheet = box.dataset.grid, row = CS.rows(sheet).find((r) => r.id === button.closest("tr").dataset.id);
      if (button.getAttribute("aria-disabled") === "true") { CS.announce("This row is locked"); return; }
      ({ lock: () => toggleLock(sheet, row), menu: () => rowMenu(sheet, row, button), color: () => pickColor(sheet, row), marker: () => pickMarker(sheet, row) })[button.dataset.do]();
      return;
    }
    const at = where(el);
    if (at && at.col?.type === "material" && !list) openMaterials(el, at.sheet);
  });
  document.addEventListener("pointerdown", (event) => {
    if (!inGrid(event)) { if (!event.target.closest || !event.target.closest(".menu")) dropRange(); return; }
    const handle = event.target.closest("[data-grab]");
    if (handle && event.button === 0) { startDrag(event, handle); return; }
    const at = where(event.target);
    if (!at || at.c < 0) return;
    if (event.shiftKey && range.sheet === at.sheet) { event.preventDefault(); setRange({ ...range }, at.r, at.c); } else setRange(at);
  });
  document.addEventListener("focusin", (event) => {
    const at = inGrid(event) && where(event.target);
    if (at && at.c >= 0 && !(range.sheet === at.sheet && range.r === at.r && range.c === at.c)) setRange(at);
    if (list && event.target !== list.el) CS.closeLayer();
  });
  document.addEventListener("keydown", (event) => { if (inGrid(event)) keydown(event); });
  document.addEventListener("copy", (event) => { if (inGrid(event) && many()) { event.clipboardData.setData("text/plain", rangeText()); event.preventDefault(); CS.announce("Copied"); } });
  document.addEventListener("cut", (event) => { if (inGrid(event) && many()) { event.clipboardData.setData("text/plain", rangeText()); event.preventDefault(); clearRange(); } });
  document.addEventListener("paste", (event) => {
    const at = inGrid(event) && where(event.target);
    if (!at || at.c < 0) return;
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.replace(/\r?\n$/, "")) && !many()) return;
    event.preventDefault();
    pasteAt(at, text);
  });

  // ---------- section furniture ----------

  CS.gridSection = (sheet, number, buttons) => {
    const g = GRIDS[sheet], hasExtra = g.cols.some((c) => c.extra);
    return `<section class="section" aria-labelledby="head-${sheet}">
      <div class="section-head"><div><h2 id="head-${sheet}">${number ? `<span class="step">${number}</span>` : ""}${g.title}</h2><p>${g.sub}</p></div>
        <div class="section-actions"><button type="button" class="btn btn-invisible btn-icon" data-section="${sheet}" aria-haspopup="menu" aria-expanded="false" aria-label="More actions for ${g.title.toLowerCase()}">${CS.icon("kebab-horizontal")}</button></div></div>
      <div class="bulk" id="bar-${sheet}" hidden><span data-count></span><button type="button" class="btn btn-danger btn-sm" data-delete="${sheet}">${CS.icon("trash")}<span>Delete selected</span></button></div>
      <div id="grid-${sheet}" data-grid="${sheet}"></div>
      <div class="grid-foot"><button type="button" class="btn" data-add="${sheet}">${CS.icon("plus")}<span>Add ${g.word}</span></button>${buttons}${hasExtra ? `<button type="button" class="btn btn-invisible" data-extra="${sheet}" aria-pressed="false"></button>` : ""}</div>
    </section>`;
  };
  CS.drawExtraButton = (sheet) => {
    const button = CS.$(`[data-extra="${sheet}"]`);
    if (!button) return;
    const name = GRIDS[sheet].cols.find((c) => c.extra).label, on = showExtra[sheet] || extraUsed(sheet);
    button.hidden = !CS.rows(sheet).length || extraUsed(sheet);
    button.setAttribute("aria-pressed", String(on));
    button.innerHTML = `${CS.icon("sliders")}<span>${on ? "Hide" : "Show"} “${name}”</span>`;
  };
  CS.toggleExtra = (sheet) => { showExtra[sheet] = !showExtra[sheet]; CS.drawGrid(sheet); CS.drawExtraButton(sheet); };

  CS.explainColumns = (sheet) => CS.dialog({
    title: `What goes in each column`,
    body: `<dl class="explain">${GRIDS[sheet].cols.map((c) => `<dt>${c.label}</dt><dd>${c.help}</dd>`).join("")}
      ${GRIDS[sheet].mark === "color" ? "<dt>Number and colour</dt><dd>Each part keeps its number and colour on the cut plan, so you can always find it. Select the number to change the colour.</dd>" : ""}
      ${GRIDS[sheet].mark === "emoji" ? "<dt>Marker</dt><dd>A small picture that stands for the board on the cut plan. Select it to change it.</dd>" : ""}
      <dt>Lock</dt><dd>A locked row can't be edited or deleted by accident.</dd></dl>
      <h3>Lengths</h3><p>Type a number, a fraction or a sum: <code>24 1/2</code>, <code>8' 6"</code>, <code>600mm</code> or <code>3*(24+1/2)</code>. A length without a unit is in ${CS.UNITS.find(([u]) => u === S.units)[1].toLowerCase()}.</p>
      <h3>Keyboard</h3><dl class="explain"><dt><kbd>Enter</kbd></dt><dd>Next cell. On the last cell, adds a row.</dd><dt>Arrow keys</dt><dd>Move between cells.</dd><dt><kbd>Shift</kbd> + arrows</dt><dd>Select several cells to copy, cut, paste or clear.</dd><dt><kbd>Alt</kbd> + <kbd>↑</kbd> or <kbd>↓</kbd></dt><dd>Move the row.</dd><dt><kbd>Ctrl</kbd> + <kbd>Z</kbd></dt><dd>Undo. <kbd>Ctrl</kbd> + <kbd>Y</kbd> to redo.</dd></dl>`,
  });

  // Goes to a problem's cell.
  CS.goToCell = (sheet, id, col) => {
    if (GRIDS[sheet].cols.find((c) => c.key === col)?.extra && !showExtra[sheet]) CS.toggleExtra(sheet);
    const el = input(sheet, id, col);
    if (el) { el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); }
  };
}());
