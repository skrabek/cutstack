/* The printed cut sheet. It has its own layout, made for paper, and lays out real pages:
   each block is measured, packed onto pages, and the roomiest layout that needs the fewest pages wins. */
(function () {
  "use strict";
  const CS = window.CS, h = CS.escape, S = CS.state, D = CS.draw;
  const MM = 96 / 25.4;
  const PAPERS = { letter: { name: "Letter", w: 215.9, h: 279.4 }, a4: { name: "A4", w: 210, h: 297 } };
  const GAP = 6, SIDE = 10, TOP = 9, BOTTOM = 9; // margins in mm that every ordinary printer can reach
  CS.PAPERS = PAPERS;
  // Letter is used in North America and a few other places; everyone else uses A4.
  CS.defaultPaper = () => {
    const region = (navigator.language.match(/-([A-Z]{2})\b/) || [])[1];
    return (region ? /^(US|CA|MX|PH|CO|CL|VE|CR|GT|PA|PR|DO)$/.test(region) : /^America\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone || "")) ? "letter" : "a4";
  };

  // From roomy to tight. Text never goes below 8pt; numbers inside drawings never below 7pt.
  const BOARD_LAYOUTS = [
    { cls: "is-roomy", text: 9.5, bar: 9, label: 27, cols: 1 }, { cls: "is-normal", text: 9, bar: 7.6, label: 26, cols: 1 },
    { cls: "is-tight", text: 8, bar: 6.6, label: 24, cols: 1 }, { cls: "is-tight is-two", text: 8, bar: 6.5, label: 0, cols: 2 },
  ];
  // Sheets: long and short are the most a drawing may measure. rows says how the job table is set.
  const SHEET_LAYOUTS = [
    { cls: "is-roomy", text: 9.5, long: 150, short: 80, cols: 1, rows: "wide" }, { cls: "is-normal", text: 9, long: 116, short: 66, cols: 1, rows: "wide" },
    { cls: "is-normal", text: 9, long: 100, short: 58, cols: 1, rows: "wide" }, { cls: "is-tight is-cards", text: 8, long: 104, short: 52, cols: 3, rows: "split" },
    { cls: "is-tight is-cards", text: 8, long: 94, short: 47, cols: 3, rows: "split" }, { cls: "is-tight is-cards", text: 8, long: 94, short: 47, cols: 3, rows: "stack" },
    { cls: "is-tight", text: 8.5, long: 88, short: 52, cols: 1, rows: "wide" }, { cls: "is-tight is-cards", text: 8, long: 84, short: 42, cols: 3, rows: "split" },
    { cls: "is-tight is-cards", text: 8, long: 84, short: 42, cols: 3, rows: "stack" }, { cls: "is-tight is-two", text: 8, long: 78, short: 39, cols: 2, rows: "stack" },
    { cls: "is-tight is-two", text: 8, long: 72, short: 36, cols: 2, rows: "stack" },
    { cls: "is-tight is-cards", text: 8, long: 78, short: 39, cols: 4, rows: "stack" }, { cls: "is-tight is-cards", text: 8, long: 72, short: 36, cols: 4, rows: "stack" },
  ];
  const SMALLEST = 71; // the least a drawing's long side may measure, in mm, before its numbers get hard to read

  const len = (v) => CS.length(v, S.units, CS.prefs);
  const size = (w, hh) => `${len(w)}\u00a0× ${len(hh)}`;
  const money = (v) => CS.money(v, S.priceSymbol);
  const chunk = (list, n) => list.reduce((out, x, i) => { if (i % n === 0) out.push([]); out[out.length - 1].push(x); return out; }, []);
  const mat = (b) => (b.profile && CS.key(b.profile) !== CS.key(b.name) ? ` <i>${h(b.profile)}</i>` : "");
  const ticks = (n) => (n > 9 ? `<span class="p-tally">____ of ${n} cut</span>` : `<span class="p-ticks">${"<i></i>".repeat(n)}</span>`);
  const unitName = () => ({ in: "inches", ft: "feet", mm: "millimetres", cm: "centimetres", m: "metres" }[S.units]);

  const pen = document.createElement("canvas").getContext("2d");
  const wide = (text, pt, weight = 600) => { pen.font = `${weight} ${(pt * 96) / 72}px "Mona Sans VF", sans-serif`; return pen.measureText(text).width; };

  // Every section starts the same way: its name in black, a short hint, and one heavy line.
  const heading = (name, hint = "") => `<div class="p-h"><h2>${name}</h2>${hint}</div>`;
  const hintText = (text) => `<p class="p-hint">${text}</p>`;
  const LOGO = "<svg class=\"p-logo\" viewBox=\"8 8 48 48\" role=\"img\" aria-label=\"CutStack\"><path d=\"M8 8H56V34L40 24V34L24 24V34L8 24ZM8 39.8L12.5 42.6V32.6L28.5 42.6V32.6L44.5 42.6V32.6L56 39.8V56H8Z\"/></svg>";

  // ---------- the top of the first page ----------

  function facts(view, flat) {
    const t = view.totals, left = flat ? t.totalWaste / t.totalArea : t.leftover / t.stock;
    const f = S.flat.settings, blade = flat ? `${f.kerf} ${f.kerfUnit}` : `${S.kerf} ${S.kerfUnit}`, cells = [];
    if (view.groups.length) cells.push([flat ? "Sheets" : "Boards", CS.number(view.buy.count)]);
    if (view.buy.unpriced < view.buy.rows.length) cells.push([view.buy.unpriced ? "Cost, some prices missing" : "Cost", money(view.buy.cost)]);
    cells.push(["Parts", view.missingCount ? `${CS.number(view.placed)} of ${CS.number(view.pieces)} fit` : view.pieces === 1 ? "The part fits" : `All ${CS.number(view.pieces)} fit`]);
    if (view.groups.length) cells.push(["Left over", `${Math.round(left * 100)}%`]);
    const setup = [["Blade", h(blade)], ...(flat && view.settings.trimMargin > 0 ? [["Trim every edge first", len(view.settings.trimMargin)]] : []), ["Sizes in", unitName()]];
    const cell = ([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    return `<div class="p-sum"><dl>${cells.map(cell).join("")}</dl><dl class="p-setup">${setup.map(cell).join("")}</dl></div>`;
  }
  function warnings(view, flat, notes, old) {
    const out = [];
    if (old) out.push("<p><b>Out of date.</b> The lists changed after this plan was made.</p>");
    if (view.missing.length) {
      const rows = flat ? S.flat.parts : S.components;
      out.push(`<p><b>${CS.plural(view.missingCount, "part")} didn't fit</b></p>`, ...view.missing.map((u) => `<p>${u.rows.filter((i) => i >= 0).map((i) => CS.tag(i + 1, rows[i].colorHsl)).join(" ")} <b>${CS.number(u.quantity)} × ${h(u.name || "Unnamed part")}</b>, ${flat ? size(u.width, u.height) : len(u.length)}. ${D.missingWhy(u, flat)}</p>`));
    }
    (flat ? [] : notes || []).forEach((n) => out.push(`<p>${h(n.text)}</p>`));
    return chunk(out, 25).map((c) => `<div class="p-warn">${c.join("")}</div>`);
  }
  function buyRows(view, flat) {
    return view.buy.rows.map((b) => `<li><span class="p-box"></span><b class="p-count">${CS.number(b.count)}</b><span class="p-grow">${flat ? "" : D.marker(b)}${h(b.name || (flat ? "Unnamed sheet" : "Unnamed board"))}${mat(b)}</span><b>${flat ? size(b.width, b.height) : len(b.length)}</b><span class="p-money">${b.total == null ? "–" : money(b.total)}</span></li>`);
  }
  // Every part once. The drawings then only need its number.
  function partRows(view, flat) {
    const by = new Map();
    view.groups.forEach((g) => (flat ? g.parts : g.cuts).forEach((c) => {
      const key = c.number, was = by.get(key);
      if (was) was.count += c.count * g.count; else by.set(key, { c, count: c.count * g.count });
    }));
    return [...by.values()].sort((a, b) => a.c.number - b.c.number).map(({ c, count }) => {
      const p = c.part;
      return `<li>${CS.tag(c.number, flat ? D.partColor(p) : D.boardColor(c))}<b class="p-count">${CS.number(count)}</b><span class="p-grow">${h(p.name || "Unnamed part")}</span><b>${flat ? (p.rotated ? size(p.height, p.width) : size(p.width, p.height)) : len(p.length)}</b></li>`;
    });
  }
  function lists(view, flat) {
    const buy = buyRows(view, flat), parts = partRows(view, flat);
    const buyHead = heading("Buy", hintText("Take off any you already have.")), partHead = heading("Parts", hintText("Number, how many, finished size."));
    const beside = Math.max(buy.length, parts.length), stacked = Math.ceil(buy.length / 2) + Math.ceil(parts.length / 3) + 2;
    if (beside <= stacked && beside <= 40) return [`<div class="p-pair is-lists"><section>${buyHead}<ul class="p-list">${buy.join("")}</ul></section><section>${partHead}<ul class="p-list">${parts.join("")}</ul></section></div>`];
    return [...chunk(buy, 80).map((c, i) => `<section>${i ? "" : buyHead}<ul class="p-list is-cols2">${c.join("")}</ul></section>`),
      ...chunk(parts, 120).map((c, i) => `<section>${i ? "" : partHead}<ul class="p-list is-cols3">${c.join("")}</ul></section>`)];
  }

  // ---------- boards ----------

  const TAG = 15, PAD = 6;
  function boardRow(g, longest, width, L) {
    const b = g.board, two = L.cols === 2;
    const track = (width - (two ? 0 : L.label)) * MM * (b.length / longest);
    const px = (v) => (v / b.length) * track - 1.5;
    const tag = (c) => `<b class="p-num">${c.number}</b>`;
    const tagWide = (c) => Math.max(TAG, wide(String(c.number), 7.5) + 7);
    let hidden = false;
    // One piece shows as much as it has room for: number, name and size, down to the number alone.
    const one = (c) => {
      const room = px(c.part.length) - PAD, s = len(c.part.length), name = c.part.name || "", base = tagWide(c) + 4 + wide(s, L.text);
      if (name && room >= base + 5 + wide(name, L.text, 400)) return `${tag(c)}<span>${h(name)}</span><b>${s}</b>`;
      return room >= base ? `${tag(c)}<b>${s}</b>` : "";
    };
    const segs = g.cuts.map((c) => {
      const vars = `${CS.partVars(D.boardColor(c))};`, full = one(c);
      if (full || c.count === 1) {
        if (!full) hidden = true;
        const inside = full || (px(c.part.length) >= tagWide(c) + 1 ? tag(c) : "");
        return `<span class="p-seg" style="flex-basis:${(c.part.length / b.length) * 100}%;${vars}">${inside}</span>`.repeat(c.count);
      }
      // Short equal pieces share one label: "12 × 3 1/2".
      const all = c.part.length * c.count, room = px(all) - PAD, s = `${c.count} × ${len(c.part.length)}`;
      const fits = room >= tagWide(c) + 4 + wide(s, L.text);
      if (!fits) hidden = true;
      return `<span class="p-seg is-run" style="flex-basis:${(all / b.length) * 100}%;--n:${c.count};${vars}"><span class="p-lines">${"<i></i>".repeat(c.count)}</span>${fits ? `<span class="p-over">${tag(c)}<b>${s}</b></span>` : room > TAG ? `<span class="p-over">${tag(c)}</span>` : ""}</span>`;
    }).join("");
    const room = px(g.leftover) - PAD, s = len(g.leftover);
    const over = !g.leftover ? "" : `<span class="p-seg is-rest" style="flex-basis:${(g.leftover / b.length) * 100}%">${room >= wide(`Left ${s}`, L.text) + 4 ? `<span class="p-over">Left <b>${s}</b></span>` : room >= wide(s, L.text) ? `<span class="p-over"><b>${s}</b></span>` : ""}</span>`;
    // A leftover too short to label is written after the bar when there is room, or else under it.
    const beside = g.leftover && room < wide(s, L.text) && g.leftover >= CS.convert(2, "in", S.units) ? `left <b>${s}</b>` : "";
    const after = beside && !hidden && track * (longest / b.length) - track > 62;
    const words = `${g.cuts.map((c) => `${CS.tag(c.number, D.boardColor(c))} ${c.count > 1 ? `${c.count} × ` : ""}<b>${len(c.part.length)}</b>`).join(", ")}${g.leftover ? `, left <b>${s}</b>` : ""}`;
    const title = `<b>${g.from === g.to ? g.from : `${g.from}–${g.to}`}</b>`;
    return `<div class="p-board"><div class="p-label"${two ? "" : ` style="min-height:${L.bar}mm"`}>${title}${ticks(g.count)}</div>
      <div class="p-track"><div class="p-bar" style="width:${(b.length / longest) * 100}%;height:${L.bar}mm">${segs}${over}</div>${after ? `<span class="p-after" style="line-height:${L.bar}mm">${beside}</span>` : ""}${hidden ? `<p class="p-words">${words}</p>` : beside && !after ? `<p class="p-words">${beside[0].toUpperCase()}${beside.slice(1)}</p>` : ""}</div></div>`;
  }

  // Boards of one kind sit together under their own line, so the kind isn't repeated on every row.
  function boardKinds(groups) {
    const kinds = [];
    groups.forEach((g) => { const last = kinds[kinds.length - 1], key = `${g.board.name}|${g.board.profile}|${g.board.length}`; if (last && last.key === key) last.groups.push(g); else kinds.push({ key, groups: [g] }); });
    return kinds.map(({ groups: list }) => {
      const b = list[0].board, count = list.reduce((n, g) => n + g.count, 0), html = (more) => `<h3 class="p-kind">${D.marker(b)}<b>${h(b.name || "Unnamed board")}</b><span>${len(b.length)} long</span><span class="p-soft">${more ? "continued" : CS.plural(count, "board")}</span></h3>`;
      return { list, head: html(false), again: html(true) };
    });
  }

  // ---------- sheets ----------

  // At the saw, "cut a strip, then cut it to length" is one job, so it is one line and one number.
  // The same job repeated on what is left stays on that line, with how many times.
  function jobs(steps) {
    const list = [], near = (a, b) => Math.abs(a - b) < 1e-6;
    for (let i = 0; i < steps.length; i++) {
      const job = { across: null, down: null, acrossTimes: 0, downTimes: 0, parts: [], lines: [], piece: steps[i].piece, first: steps[i], tail: null };
      let s = steps[i];
      if (s.dir === "across") {
        job.across = s; job.acrossTimes = 1; job.lines.push(s.line);
        if (s.part) job.parts.push(s.part);
        const next = steps[i + 1];
        if (!s.part && next && next.dir === "down" && next.node === s.node) s = steps[++i]; else { if (s.restPart) job.parts.push(s.restPart); s = null; }
      }
      if (s && s.dir === "down") {
        job.down = s; job.downTimes = 1; job.parts.push(s.part); job.downLine = s.line; job.tail = s;
        while (!job.tail.restPart && steps[i + 1] && steps[i + 1].dir === "down" && job.tail.rest === steps[i + 1].node && steps[i + 1].part.id === s.part.id && near(steps[i + 1].at, s.at)) { job.tail = steps[++i]; job.downTimes++; job.parts.push(job.tail.part); }
        if (job.tail.restPart) job.parts.push(job.tail.restPart);
      } else if (s && s.dir === "none") job.parts.push(s.part);
      if (job.across && job.across.restPart && job.down) job.parts.push(job.across.restPart);
      const last = list[list.length - 1], ids = (x) => x.parts.map((q) => q.id).join();
      if (last && last.across && job.across && last.lastAcross.rest === job.across.node && near(last.across.at, job.across.at) && Boolean(last.down) === Boolean(job.down)
        && (!job.down || (near(last.down.at, job.down.at) && last.downTimes === job.downTimes)) && last.unit === ids(job)) {
        last.acrossTimes++; last.lastAcross = job.across; last.parts.push(...job.parts); last.lines.push(...job.lines);
      } else { job.lastAcross = job.across; job.unit = ids(job); list.push(job); }
    }
    return rounds(list);
  }
  // The same few jobs done again and again are listed once, with a line that says how often.
  function rounds(list) {
    const at = (s) => (s ? s.at.toFixed(6) : "-"), key = (j) => [at(j.across), at(j.down), j.acrossTimes, j.downTimes, j.parts.map((q) => q.id).join()].join("|");
    const keys = list.map(key), out = [];
    let n = 0;
    for (let i = 0; i < list.length;) {
      let best = { size: 1, times: 1, saves: 0 };
      for (let size = 2; size <= 6; size++) {
        let times = 1;
        while (i + size * (times + 1) <= list.length && keys.slice(i, i + size).every((k, q) => k === keys[i + size * times + q])) times++;
        const saves = size * (times - 1) - 1;
        if (saves > best.saves) best = { size, times, saves };
      }
      const from = n + 1;
      for (let q = 0; q < best.size; q++) {
        const same = Array.from({ length: best.times }, (_, t) => list[i + t * best.size + q]);
        out.push({ ...same[0], n: ++n, lines: same.flatMap((j) => j.lines), downLines: same.filter((j) => !j.across && j.downLine).map((j) => j.downLine) });
      }
      if (best.times > 1) out.push({ again: best.times - 1, from, to: n });
      i += best.size * best.times;
    }
    return out;
  }
  const times = (n, short) => (n > 1 ? ` <span class="p-soft">${short ? `(${n}×)` : `${n} times`}</span>` : "");
  const ACROSS = "<span class=\"p-dir is-across\"></span>", DOWN = "<span class=\"p-dir is-down\"></span>";
  function jobRow(j, rows) {
    if (j.again) return `<tr><td></td><td class="p-again" colspan="${{ wide: 4, split: 3, stack: 2 }[rows]}">Repeat <b>${j.from}–${j.to}</b>, <b>${j.again === 1 ? "once more" : `${j.again} more times`}</b></td></tr>`;
    const by = new Map(), wideRow = rows === "wide";
    j.parts.forEach((p) => { const k = D.partIndex(p), was = by.get(k); if (was) was.n++; else by.set(k, { p, n: 1 }); });
    const gives = [...by.values()].map(({ p, n: c }) => `<span class="p-gives">${c > 1 ? `${c} × ` : ""}${D.partTag(p)}${wideRow ? ` ${h(p.name || "Part")}` : ""}</span>`).join(" ");
    const a = j.across ? `<b>${len(j.across.at)}</b>${times(j.acrossTimes, !wideRow)}` : "", d = j.down ? `<b>${len(j.down.at)}</b>${times(j.downTimes, !wideRow)}` : "";
    const cuts = rows === "stack" ? `<td>${a ? `<p>${ACROSS}<span class="vh">Across</span>${a}</p>` : ""}${d ? `<p>${DOWN}<span class="vh">Down</span>${d}</p>` : ""}${a || d ? "" : "No cut"}</td>` : `<td>${a || "–"}</td><td>${d || "–"}</td>`;
    return `<tr><td><span class="p-no">${j.n}</span></td>${wideRow ? `<td class="p-soft">${size(j.piece.w, j.piece.h)}</td>` : ""}${cuts}<td class="p-get">${gives}</td></tr>`;
  }
  const jobTable = (list, rows) => {
    const heads = rows === "stack" ? "<th scope=\"col\">Cut at</th>" : rows === "wide" ? `<th scope="col">Take the piece</th><th scope="col">${ACROSS}Across, from top</th><th scope="col">${DOWN}Then down, from left</th>` : `<th scope="col">${ACROSS}Across</th><th scope="col">${DOWN}Down</th>`;
    return `<table class="p-steps is-${rows}"><thead><tr><th scope="col"><span class="vh">Order</span></th>${heads}<th scope="col">You get</th></tr></thead><tbody>${list.map((j) => jobRow(j, rows)).join("")}</tbody></table>`;
  };

  // The drawing, in pixels. Every label is measured first, so a size is shown whole or not at all.
  const FONT = 7.5, LINE = 12, BOX = 15.5;
  function label(r, on, k, part) {
    const w = r.width * k - 4, hh = r.height * k - 3, s = size(r.width, r.height), [a, b] = s.split(/ (?=[^ ]+(?: [^ ]+)?$)/).length === 2 ? [`${len(r.width)}\u00a0×`, len(r.height)] : [s, ""];
    const num = part && on("partIds") ? String(D.partIndex(r) + 1) : "", name = part ? (on("partNames") ? r.name || "" : "") : "Left over", sizes = on(part ? "partDimensions" : "wasteLabels");
    const tagW = num ? Math.max(BOX, wide(num, FONT) + 6) : 0;
    const T = { html: `<b class="p-num">${num}</b>`, w: tagW, h: BOX }, N = { html: `<span>${h(name)}</span>`, w: wide(name, FONT, 400) + 1, h: LINE }, Z = { html: `<b>${s}</b>`, w: wide(s, FONT) + 2, h: LINE };
    const A = { html: `<b>${a}</b>`, w: wide(a, FONT) + 2, h: LINE }, B = { html: `<b>${b}</b>`, w: wide(b, FONT) + 2, h: LINE }, slim = { ...T, html: `<b class="p-num is-slim">${num}</b>`, h: 10.5 };
    const t = num ? [T] : [];
    const withName = name ? (sizes ? [[[...t, N], [Z]], [[...t, N, Z]]] : [[[...t, N]]]) : [];
    const plain = sizes ? [[[...t, Z]], ...(num ? [[[T], [Z]]] : []), [...(num ? [[T]] : []), [A], [B]]] : [];
    const least = num ? [...(sizes ? [[[slim, Z]]] : []), [[T]], [[slim]]] : [];
    const fits = (lines, across, down) => lines.every((l) => l.reduce((n, x) => n + x.w + 4, -4) <= across) && lines.reduce((n, l) => n + Math.max(...l.map((x) => x.h)), 0) <= down;
    const tall = r.height > r.width * 1.3;
    const tries = [...withName.map((l) => [l, 0]), ...(tall ? withName.map((l) => [l, 1]) : []), ...plain.map((l) => [l, 0]), ...(tall ? plain.map((l) => [l, 1]) : []), ...least.map((l) => [l, 0]), ...(tall ? least.map((l) => [l, 1]) : [])];
    // Cut numbers sit on a part's bottom edge, so a label that fills the part leaves them room there.
    const clear = r.height * k > 30 ? 7 : 0;
    const hit = tries.find(([l, turned]) => (turned ? fits(l, hh - clear, w) : fits(l, w, hh - (l.length > 1 ? clear : 0))));
    if (!hit) return null;
    const lw = Math.max(...hit[0].map((l) => l.reduce((n, x) => n + x.w + 4, -4))), lh = hit[0].reduce((n, l) => n + Math.max(...l.map((x) => x.h)), 0);
    const high = hit[1] ? lw : lh, up = clear && (hit[1] || hit[0].length > 1) ? Math.max(0, clear + 1 - (r.height * k - high) / 2) : 0;
    return { up, html: `<div class="d-label${hit[1] ? " is-turned" : ""}"${up ? ` style="transform:translateY(-${up.toFixed(1)}px)"` : ""}>${hit[0].map((l) => `<p>${l.map((x) => x.html).join("")}</p>`).join("")}</div>`, w: hit[1] ? lh : lw, h: hit[1] ? lw : lh };
  }

  // Diagonal lines for a leftover area. Drawn as lines so the file stays small and prints sharp.
  function hatch(r, k) {
    const x = r.x * k, y = r.y * k, w = r.width * k, hh = r.height * k, out = [];
    for (let d = 7 - ((x + y) % 7); d < w + hh; d += 7) out.push(`M${(x + Math.min(d, w)).toFixed(1)} ${(y + Math.max(0, d - w)).toFixed(1)}L${(x + Math.max(0, d - hh)).toFixed(1)} ${(y + Math.min(d, hh)).toFixed(1)}`);
    return out.join("");
  }
  function drawing(g, list, k, kerf) {
    const sh = g.sheet, on = (key) => D.layerOn(sh.id, key), W = sh.width * k, H = sh.height * k, solid = list && on("kerfLines");
    const at = (r) => `left:${(r.x * k).toFixed(2)}px;top:${(r.y * k).toFixed(2)}px;width:${(r.width * k).toFixed(2)}px;height:${(r.height * k).toFixed(2)}px`;
    const taken = [], tiny = [];
    const centre = (r, l) => ({ x1: (r.x + r.width / 2) * k - l.w / 2, x2: (r.x + r.width / 2) * k + l.w / 2, y1: (r.y + r.height / 2) * k - l.h / 2 - l.up, y2: (r.y + r.height / 2) * k + l.h / 2 - l.up });
    const left = (sh.leftovers || []).map((r) => { const l = on("wasteLabels") ? label(r, on, k, false) : null; if (l) taken.push(centre(r, l)); return `<div class="d-rect is-rest" style="${at(r)}">${l ? l.html : ""}</div>`; }).join("");
    const parts = sh.placements.map((p) => { const l = label(p, on, k, true); if (l) taken.push(centre(p, l)); else tiny.push(p); return `<div class="d-rect${solid ? "" : " is-boxed"}" style="${at(p)};${CS.partVars(D.partColor(p))}">${l ? l.html : ""}</div>`; }).join("");

    // Parts too small for a number get one outside, one for each run of equal parts.
    const area = (all) => ({ p: all[0], all, x1: Math.min(...all.map((p) => p.x)), x2: Math.max(...all.map((p) => p.x + p.width)), y1: Math.min(...all.map((p) => p.y)), y2: Math.max(...all.map((p) => p.y + p.height)) });
    const notes = [], runs = CS.equalRuns(sh, kerf);
    if (on("leaderCallouts") && on("partIds")) {
      const done = new Set();
      runs.forEach((r) => {
        const inside = tiny.filter((p) => !done.has(p) && p.id === r.part.id && (r.axis === "horizontal" ? Math.abs(p.y - r.across) < 1e-3 && p.x >= r.from - 1e-3 && p.x < r.to : Math.abs(p.x - r.across) < 1e-3 && p.y >= r.from - 1e-3 && p.y < r.to));
        if (inside.length < 2) return;
        inside.forEach((p) => done.add(p));
        notes.push(area(inside));
      });
      tiny.filter((p) => !done.has(p)).forEach((p) => notes.push(area([p])));
      // Rows of the same part, one against the next, are one block with one number.
      notes.sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
      for (let i = 0; i < notes.length; i++) for (let q = i + 1; q < notes.length; q++) {
        const a = notes[i], b = notes[q], touch = (from, to, start, end) => Math.min(to, end) - Math.max(from, start) >= -kerf - 1e-3;
        if (a.p.id === b.p.id && Math.abs(a.p.width - b.p.width) < 1e-3 && touch(a.y1, a.y2, b.y1, b.y2) && touch(a.x1, a.x2, b.x1, b.x2)) { notes[i] = area([...a.all, ...b.all]); notes.splice(q, 1); i = -1; break; }
      }
      notes.forEach((o) => { o.n = o.all.length; o.x = o.x2 * k; o.y = (o.y1 + o.y2) / 2 * k; o.tall = (o.y2 - o.y1) * k; });
      notes.sort((a, b) => a.y - b.y);
      let y = -99;
      notes.forEach((o) => { y = o.ty = Math.max(o.y, y + 17, 8); });
      const start = Math.max(H - 6, 8 + (notes.length - 1) * 17);
      for (let i = notes.length - 1, max = start; i >= 0; i--) { notes[i].ty = Math.min(notes[i].ty, max); max = notes[i].ty - 17; }
    }
    // Keep a pointer off the labels it passes: move it up or down along its own parts.
    notes.forEach((o) => {
      const reach = Math.max(0, o.tall / 2 - 4), mid = o.y;
      for (let d = 0; d <= reach; d += 2) { const y = [mid - d, mid + d].find((v) => !taken.some((t) => t.x2 > o.x && t.y1 - 2 < v && t.y2 + 2 > v)); if (y !== undefined) { if (Math.abs(o.ty - mid) < 1) o.ty = y; o.y = y; break; } }
    });
    // It starts at the part that is there at that height, which in a stepped block isn't the widest row.
    notes.forEach((o) => { const row = o.all.filter((p) => p.y * k <= o.y && (p.y + p.height) * k >= o.y); if (row.length) o.x = Math.max(...row.map((p) => p.x + p.width)) * k; });
    const pointer = notes.map((o) => `<polyline points="${o.x - 2},${o.y} ${W},${o.y} ${W + 13},${o.ty}"/><circle cx="${o.x - 2}" cy="${o.y}" r="1.3"/>`).join("");
    const outside = notes.map((o) => `<p class="d-note" style="top:${o.ty}px">${CS.tag(D.partIndex(o.p) + 1, D.partColor(o.p))}${o.n > 1 ? `×${o.n}` : ""}</p>`).join("");

    // A job's number can sit anywhere along its own cut, so it slides until it covers nothing.
    const numbers = [];
    if (list && on("cutOrderNumbers")) list.forEach((j) => {
      if (j.again) return;
      const lines = j.lines.length ? j.lines.map((l) => [l, true]) : j.downLines.map((l) => [l, false]);
      const half = Math.max(7, wide(String(j.n), 7) / 2 + 4);
      let shown = null;
      lines.forEach(([l, across]) => {
        // Equal strips close together: the first number speaks for its neighbours.
        if (shown && across && Math.abs(l.y1 * k - shown.y) < 15) return;
        const from = across ? l.x2 * k + (l.x2 >= sh.width - (sh.width - Math.max(...j.lines.map((q) => q.x2))) - 1e-6 ? 3 : 0) : l.y2 * k, to = across ? l.x1 * k + half : l.y1 * k + half;
        const spot = (blocks) => { for (let v = from; v >= to; v -= 3) { const x = across ? v : l.x1 * k, yy = across ? l.y1 * k : v, b = { x1: x - half, x2: x + half, y1: yy - 7, y2: yy + 7 }; if (!blocks.some((q) => q.x1 < b.x2 && q.x2 > b.x1 && q.y1 < b.y2 && q.y2 > b.y1)) return { x, y: yy, b }; } return null; };
        const s = spot([...taken, ...numbers.map((q) => q.b)]) || (shown ? null : spot(numbers.map((q) => q.b)) || { x: across ? from : l.x1 * k, y: across ? l.y1 * k : from, b: { x1: 0, x2: 0, y1: 0, y2: 0 } });
        if (s) { numbers.push({ ...s, n: j.n }); shown = s; }
      });
    });
    const cuts = solid ? g.steps.filter((s) => s.line).map((s) => `<line x1="${s.line.x1 * k}" y1="${s.line.y1 * k}" x2="${s.line.x2 * k}" y2="${s.line.y2 * k}"/>`).join("") : "";
    const foot = CS.convert(1, S.units === "in" || S.units === "ft" ? "ft" : "m", S.units) / (S.units === "in" || S.units === "ft" ? 1 : 10) * k;
    const grid = on("gridBackground") ? `<div class="d-grid" style="background-size:${foot}px ${foot}px"></div>` : "";
    const say = [];
    if (on("stackDimensions")) runs.forEach((r) => say.push(`${r.count} × ${len(r.each)} = ${len(r.count * r.each)}`));
    if (on("rotationLabels")) { const t = [...new Set(sh.placements.filter((p) => p.rotated).map((p) => D.partIndex(p) + 1))]; if (t.length) say.push(`Turned: ${t.join(", ")}`); }
    const extra = notes.some((o) => o.n > 1) ? 46 : notes.length ? 32 : 10;
    return `<div class="d-sheet" style="width:${W + extra}px;height:${Math.max(H + 6, ...notes.map((o) => o.ty + 9))}px" aria-hidden="true"><div class="d-box" style="width:${W}px;height:${H}px"><svg width="${W}" height="${H}"><path class="d-hatch" d="${(sh.leftovers || []).map((r) => hatch(r, k)).join("")}"/></svg>${left}${parts}${grid}<svg width="${W}" height="${H}"><g class="d-cuts">${cuts}</g><g class="d-point">${pointer}</g></svg>${numbers.map((q) => `<span class="p-no" style="left:${q.x.toFixed(1)}px;top:${q.y.toFixed(1)}px">${q.n}</span>`).join("")}${outside}</div></div>${say.length ? `<p class="p-soft p-say" style="max-width:${W + extra}px">${say.join("; ")}</p>` : ""}`;
  }

  function sheetBlocks(g, view, scale, L, width, tall) {
    const sh = g.sheet, k = scale * (sh.placements.length < 3 ? 0.62 : 1), w = sh.width * k;
    const list = g.steps ? jobs(g.steps) : null;
    const used = sh.wasteArea == null || L.cols > 1 ? "" : `, ${Math.round((1 - sh.wasteArea / sh.sheetArea) * 100)}% used`;
    const head = `<h3><b>Sheet${g.count > 1 ? "s" : ""} ${g.from === g.to ? g.from : `${g.from}–${g.to}`}</b> ${ticks(g.count)} <span>${h(sh.name || "Unnamed sheet")}, ${size(sh.width, sh.height)}${used}</span></h3>`;
    const under = L.cols > 2 || w > (L.cols === 2 ? 50 : width * 0.55);
    const room = tall - 16 - (under ? sh.height * k : 0), fit = Math.max(4, Math.floor(room / (L.text * (L.rows === "stack" ? 1.0 : 0.72))));
    // At least one job always stays with its drawing.
    const first = (list || []).slice(0, fit), more = chunk((list || []).slice(fit), 60);
    const side = list ? jobTable(first, L.rows) : `<p>Measure each part from the top left corner.</p><table class="p-steps"><thead><tr><th scope="col">Part</th><th scope="col">From left</th><th scope="col">From top</th></tr></thead><tbody>${sh.placements.map((p) => `<tr><td>${D.partTag(p)}</td><td>${len(p.x)}</td><td>${len(p.y)}</td></tr>`).join("")}</tbody></table>`;
    return [`<div class="p-sheet${under ? " is-under" : ""}">${head}<div>${drawing(g, list, k * MM, view.settings.kerf)}</div><div class="p-side">${side}</div></div>`,
      ...more.map((c) => { const half = L.cols > 1 ? c.length : Math.ceil(c.length / 2); return `<div class="p-sheet is-more"><h3><b>Sheet ${g.from}</b> <span>continued</span></h3>${chunk(c, half).map((x) => `<div class="p-side">${jobTable(x, L.cols > 1 ? L.rows : "split")}</div>`).join("")}</div>`; })];
  }

  // ---------- the end ----------

  function ending(view, flat) {
    const out = [];
    const line = (name, items) => `<li><span class="p-from">${name}</span>${items.join("")}</li>`, piece = (text, n) => `<span class="p-piece"><b>${text}</b>${n > 1 ? ` <span class="p-soft">(${CS.number(n)}×)</span>` : ""}</span>`;
    // The drawings show every leftover, so only the ones worth keeping are listed again.
    const least = CS.convert(flat ? 6 : 12, "in", S.units), big = view.offcuts.filter((o) => (flat ? Math.min(o.width, o.height) : o.length) >= least).slice(0, 12), from = new Map();
    big.forEach((o) => { const name = h((flat ? o.sheet.name : o.board.name) || (flat ? "Unnamed sheet" : "Unnamed board")); if (!from.has(name)) from.set(name, []); from.get(name).push(piece(flat ? size(o.width, o.height) : len(o.length), o.count)); });
    if (big.length) out.push(`<section class="p-run">${heading("Keep", hintText(`Leftovers worth saving.${big.length < view.offcuts.length ? " Smaller ones are on the drawings." : ""}`))}<ul>${[...from].map(([name, items]) => line(name, items)).join("")}</ul></section>`);
    if (view.unusedStock.length) out.push(`<section class="p-run is-spare"><h2>Not needed</h2><ul><li>${view.unusedStock.map((r) => `<span class="p-piece">${h(r.name || "Unnamed")} <b>${flat ? size(r.width, r.height) : len(r.length)}</b>${r.remaining > 1 ? ` <span class="p-soft">(${CS.number(r.remaining)}×)</span>` : ""}</span>`).join("")}</li></ul></section>`);
    return out;
  }
  const note = (text) => String(text || "").split(/\n/).filter((l) => l.trim()).map((l) => `<p class="p-note">${h(l)}</p>`);

  // ---------- pages ----------

  // Returns the finished pages as one element. Nothing here depends on the browser's own page breaking.
  CS.printPages = (view, flat, { paper, grey, notes, old }) => {
    const P = PAPERS[paper], width = P.w - SIDE * 2, tall = P.h - TOP - BOTTOM - 1;
    const date = new Date().toLocaleDateString(undefined, { dateStyle: "medium" }), title = h(S.projectName || "Cut plan");
    const doc = document.createElement("div");
    const bench = document.createElement("div");
    bench.className = "p-bench";
    document.body.append(bench);
    const longest = Math.max(...view.groups.map((g) => (flat ? 0 : g.board.length)), 0);

    const build = (L) => {
      const blocks = [], add = (html, extra = {}) => blocks.push({ html, ...extra });
      add(facts(view, flat));
      warnings(view, flat, notes, old).forEach((x) => add(x));
      if (!flat) note(S.headNotes).forEach((x) => add(x));
      if (view.groups.length) lists(view, flat).forEach((x) => add(x));
      let cuts, small = false;
      if (flat) {
        // One scale for every sheet, so sizes can be compared by eye.
        const scale = Math.min(...view.groups.map(({ sheet: s }) => Math.min(L.long / Math.max(s.width, s.height), (s.width > s.height ? { 1: 110, 2: 84, 3: 52, 4: 39 }[L.cols] : L.short) / s.width)));
        small = L.cols > 1 && scale * Math.max(...view.groups.map(({ sheet: s }) => Math.max(s.width, s.height))) < SMALLEST;
        const each = (width - GAP * (L.cols - 1)) / L.cols;
        cuts = view.groups.flatMap((g) => sheetBlocks(g, view, scale, L, each, tall));
      } else cuts = view.groups;
      const part = "<b class=\"p-num is-key\">1</b> Part", rest = "<i class=\"p-hatch\"></i> Left over";
      if (cuts.length) add(heading("Cut", `<ul class="p-key">${(flat ? ["<span class=\"p-no\">1</span> Cut, in this order", part, `${ACROSS} Across, from the top`, `${DOWN} Down, from the left`, rest] : [part, rest, "<span class=\"p-box\"></span> Tick each board", "Cut left to right. Measure again after every cut."]).map((x) => `<li>${x}</li>`).join("")}</ul>`), { withNext: true });
      const rows = (list, extra) => { if (L.cols > 1) chunk(list, L.cols).forEach((c) => add(`<div class="p-pair is-${L.cols}">${c.join("")}</div>`, extra)); else list.forEach((c) => add(c, extra)); };
      if (flat) rows(cuts);
      else boardKinds(cuts).forEach((kind) => {
        const head = blocks.length;
        add(kind.head, { withNext: true });
        rows(kind.list.map((g) => boardRow(g, longest, L.cols === 2 ? (width - GAP) / 2 : width, L)), { head, again: kind.again });
      });
      ending(view, flat).forEach((x) => add(x));
      if (!flat) note(S.footNotes).forEach((x) => add(x));

      bench.innerHTML = `<div class="p-doc ${L.cls}${grey ? " is-grey" : ""}" style="font-size:${L.text}pt"><div style="width:${width}mm"><header class="p-head">${LOGO}<p class="p-title">${title}</p><p>0</p></header><header class="p-head is-next">${LOGO}<p class="p-title">${title}</p><p>0</p></header>${blocks.map((b) => `<div class="p-block">${b.html}</div>`).join("")}</div></div>`;
      const heights = [...bench.firstChild.firstChild.children].map((el) => el.getBoundingClientRect().height / MM);
      // A table that is wider than its space would print over its neighbour, so that layout is out.
      const spills = [...bench.querySelectorAll(".p-steps")].some((t) => t.offsetWidth > t.parentElement.clientWidth + 1) || small;
      const pages = [{ blocks: [], room: tall - heights[0] }];
      blocks.forEach((b, i) => {
        let need = heights[i + 2];
        for (let q = i; blocks[q] && blocks[q].withNext; q++) need += heights[q + 3] || 0; // a heading stays with what follows it
        let page = pages[pages.length - 1];
        if (need > page.room && page.blocks.length) pages.push(page = { blocks: [], room: tall - heights[1] });
        if (!page.blocks.length && b.again) { page.blocks.push(b.again); page.room -= heights[b.head + 2]; }
        page.blocks.push(b.html); page.room -= heights[i + 2];
      });
      return { L, pages, spills };
    };

    let best = null;
    for (const L of flat ? SHEET_LAYOUTS : BOARD_LAYOUTS) {
      const next = build(L);
      if (!best || (best.spills && !next.spills) || (next.spills <= best.spills && next.pages.length < best.pages.length)) best = next;
      if (best.pages.length === 1 && !best.spills) break;
    }
    bench.remove();
    const total = best.pages.length;
    doc.className = `p-doc ${best.L.cls}${grey ? " is-grey" : ""}`;
    doc.style.fontSize = `${best.L.text}pt`;
    doc.innerHTML = best.pages.map((page, i) => `<section class="p-page" aria-label="Page ${i + 1} of ${total}" style="width:${P.w}mm;height:${P.h - 0.6}mm;padding:${TOP}mm ${SIDE}mm ${BOTTOM}mm">
      <header class="p-head${i ? " is-next" : ""}">${LOGO}<p class="p-title">${title}</p><p>${date}${total > 1 ? ` <b>Page ${i + 1} of ${total}</b>` : ""}</p></header>${page.blocks.map((b) => `<div class="p-block">${b}</div>`).join("")}</section>`).join("");
    return { el: doc, count: total };
  };
}());
