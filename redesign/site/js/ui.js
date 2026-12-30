/* Small Primer-style building blocks: icons, dialogs, menus, banners, announcements. */
(function () {
  "use strict";
  const CS = window.CS;
  const h = CS.escape;
  let ids = 0;
  CS.uid = (prefix = "x") => `${prefix}-${++ids}`;
  CS.$ = (selector, from = document) => from.querySelector(selector);
  CS.$$ = (selector, from = document) => [...from.querySelectorAll(selector)];

  CS.icon = (name, size = 16) => `<svg class="octicon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="currentColor">${CS.ICONS[name] || ""}</svg>`;
  CS.fillIcons = (from = document) => CS.$$("[data-icon]", from).forEach((el) => { el.insertAdjacentHTML("afterbegin", CS.icon(el.dataset.icon)); el.removeAttribute("data-icon"); });

  // The coloured number that stands for a part everywhere: table, cut diagram, lists.
  CS.tag = (number, color, extra = "") => `<span class="part-tag" style="--tag:${CS.colorCss(color)};--ink:${CS.inkOn(color)}" ${extra}>${number}</span>`;
  CS.partVars = (color) => `--tag:${CS.colorCss(color)};--ink:${CS.inkOn(color)}`;

  let announceTimer;
  CS.announce = (text) => {
    clearTimeout(announceTimer);
    CS.$("#live").textContent = "";
    announceTimer = setTimeout(() => { CS.$("#live").textContent = text; }, 60);
  };

  // kind: info | success | warning | critical
  const BANNER_ICONS = { info: "info", success: "check-circle", warning: "alert", critical: "stop" };
  CS.bannerHtml = ({ kind = "info", title, body = "", actions = "", dismiss = false, tag = "div" }) => `
    <${tag} class="banner banner-${kind}">
      <span class="banner-icon">${CS.icon(BANNER_ICONS[kind])}</span>
      <div class="banner-body"><p class="banner-title"><span class="vh">${{ info: "Note", success: "Done", warning: "Warning", critical: "Problem" }[kind]}: </span>${title}</p>${body}</div>
      ${actions ? `<div class="banner-actions">${actions}</div>` : ""}
      ${dismiss ? `<button type="button" class="btn btn-invisible btn-icon" data-dismiss aria-label="Dismiss">${CS.icon("x")}</button>` : ""}
    </${tag}>`;

  // One message at a time at the top of the page, with an optional action such as Undo.
  CS.notice = (kind, title, { body = "", action = null } = {}) => {
    const box = CS.$("#notice");
    box.innerHTML = CS.bannerHtml({ kind, title: h(title), body: body ? `<p>${h(body)}</p>` : "", dismiss: true, actions: action ? `<button type="button" class="btn btn-sm" data-act>${h(action.label)}</button>` : "" });
    if (action) CS.$("[data-act]", box).onclick = () => { CS.clearNotice(); action.run(); };
    CS.$("[data-dismiss]", box).onclick = () => { CS.clearNotice(); CS.$("#main").focus({ preventScroll: true }); };
    CS.announce(`${title} ${body}`);
  };
  CS.clearNotice = () => { CS.$("#notice").innerHTML = ""; };

  // ---------- dialogs (native <dialog>: focus stays inside, Escape closes) ----------

  // buttons: [{label, kind, value, run}]. Resolves to the pressed button's value, or null when closed.
  // run(form) may return false to keep the dialog open.
  CS.dialog = ({ title, body, buttons = [{ label: "Close", value: null }], wide = false, onOpen }) => new Promise((resolve) => {
    const id = CS.uid("dialog");
    const el = document.createElement("dialog");
    el.className = `dialog${wide ? " dialog-wide" : ""}`;
    el.setAttribute("aria-labelledby", id);
    el.innerHTML = `<form method="dialog" novalidate>
      <header class="dialog-head"><h2 id="${id}">${h(title)}</h2><button type="button" class="btn btn-invisible btn-icon" data-close aria-label="Close">${CS.icon("x")}</button></header>
      <div class="dialog-body">${body}</div>
      ${buttons.length ? `<footer class="dialog-foot">${buttons.map((b, i) => `<button type="${b.kind === "primary" || b.kind === "danger" ? "submit" : "button"}" class="btn ${b.kind ? `btn-${b.kind}` : ""}" data-b="${i}">${h(b.label)}</button>`).join("")}</footer>` : ""}
    </form>`;
    const back = document.activeElement;
    let value = null;
    const form = CS.$("form", el);
    const press = (b) => {
      if (b.run && b.run(form, el) === false) return;
      value = b.value === undefined ? b.label : b.value;
      el.close();
    };
    CS.$$("[data-b]", el).forEach((button) => { if (button.type === "button") button.onclick = () => press(buttons[button.dataset.b]); });
    form.onsubmit = (event) => {
      event.preventDefault();
      const main = event.submitter && event.submitter.dataset.b ? buttons[event.submitter.dataset.b] : buttons.find((b) => b.kind === "primary" || b.kind === "danger");
      if (main) press(main);
    };
    CS.$("[data-close]", el).onclick = () => el.close();
    let downOutside = false;
    el.addEventListener("pointerdown", (event) => { downOutside = event.target === el; });
    el.addEventListener("click", (event) => { if (event.target === el && downOutside) el.close(); });
    el.addEventListener("close", () => { el.remove(); if (back && back.isConnected) back.focus(); resolve(value); });
    document.body.append(el);
    el.showModal();
    const first = CS.$("[autofocus]", el) || CS.$(".dialog-body input, .dialog-body select, .dialog-body textarea, .dialog-body button", el) || CS.$(".dialog-foot .btn", el);
    if (first) { first.focus(); if (first.select) first.select(); }
    if (onOpen) onOpen(el, (v) => { value = v; el.close(); });
  });

  CS.confirm = async ({ title, body, confirm, danger = true }) => (await CS.dialog({
    title, body: `<p>${h(body)}</p>`,
    buttons: [{ label: "Cancel", value: false }, { label: confirm, kind: danger ? "danger" : "primary", value: true }],
  })) === true;

  // ---------- floating layers: menus and the material list ----------

  let openLayer = null;
  function place(layer, anchor, { minWidth = 0, end = false } = {}) {
    const a = anchor.getBoundingClientRect();
    layer.style.minWidth = `${minWidth}px`;
    const w = layer.offsetWidth, height = layer.offsetHeight, gap = 4, edge = 8;
    const below = window.innerHeight - a.bottom - edge;
    const up = below < height + gap && a.top > below;
    layer.style.left = `${Math.max(edge, Math.min(end ? a.right - w : a.left, window.innerWidth - w - edge))}px`;
    layer.style.top = `${up ? Math.max(edge, a.top - height - gap) : a.bottom + gap}px`;
    layer.style.maxHeight = `${Math.max(120, up ? a.top - gap - edge : below - gap)}px`;
  }
  CS.closeLayer = (refocus = false) => {
    if (!openLayer) return;
    const { el, anchor, onClose } = openLayer;
    openLayer = null;
    el.remove();
    anchor.setAttribute("aria-expanded", "false");
    if (onClose) onClose();
    if (refocus) anchor.focus();
  };
  CS.openLayer = (el, anchor, options = {}) => {
    CS.closeLayer();
    (anchor.closest("dialog") || document.body).append(el);
    place(el, anchor, options);
    anchor.setAttribute("aria-expanded", "true");
    openLayer = { el, anchor, onClose: options.onClose };
  };
  CS.layerFor = () => openLayer && openLayer.anchor;
  document.addEventListener("pointerdown", (event) => { if (openLayer && !openLayer.el.contains(event.target) && !openLayer.anchor.contains(event.target)) CS.closeLayer(); }, true);
  window.addEventListener("resize", () => CS.closeLayer());
  document.addEventListener("scroll", (event) => { if (openLayer && !openLayer.el.contains(event.target)) CS.closeLayer(); }, true);

  // items: {label, icon, run, danger, disabled, checked, href, note} or "-" for a divider, or {heading}
  CS.menu = (button, items, { label } = {}) => {
    if (openLayer && openLayer.anchor === button) { CS.closeLayer(true); return; }
    const el = document.createElement("div");
    el.className = "menu";
    el.setAttribute("role", "menu");
    el.setAttribute("aria-label", label || button.getAttribute("aria-label") || button.textContent.trim());
    el.innerHTML = items.map((item, i) => {
      if (item === "-") return "<div class=\"menu-divider\" role=\"separator\"></div>";
      if (item.heading) return `<div class="menu-heading" role="presentation">${h(item.heading)}</div>`;
      const radio = item.checked !== undefined;
      const inner = `<span class="menu-lead">${radio ? (item.checked ? CS.icon("check") : "") : item.icon ? CS.icon(item.icon) : ""}</span><span class="menu-text">${h(item.label)}${item.note ? `<small>${h(item.note)}</small>` : ""}</span>`;
      const attrs = `class="menu-item${item.danger ? " is-danger" : ""}" data-i="${i}" tabindex="-1" role="${radio ? "menuitemradio" : "menuitem"}" ${radio ? `aria-checked="${item.checked}"` : ""} ${item.disabled ? "aria-disabled=\"true\"" : ""}`;
      return item.href ? `<a href="${h(item.href)}" ${attrs}>${inner}</a>` : `<button type="button" ${attrs}>${inner}</button>`;
    }).join("");
    CS.openLayer(el, button, { end: true, minWidth: 192 });
    const options = CS.$$("[data-i]", el);
    options[0].focus();
    el.addEventListener("keydown", (event) => {
      const at = options.indexOf(document.activeElement);
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[event.key];
      if (to !== undefined) { event.preventDefault(); event.stopPropagation(); options[(to + options.length) % options.length].focus(); }
      else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); CS.closeLayer(true); }
      else if (event.key === "Tab") CS.closeLayer(true);
      else if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey) {
        const next = [...options.slice(at + 1), ...options.slice(0, at + 1)].find((o) => o.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase()));
        if (next) next.focus();
      }
    });
    el.addEventListener("click", (event) => {
      const option = event.target.closest("[data-i]");
      if (!option) return;
      const item = items[option.dataset.i];
      if (item.disabled) { event.preventDefault(); return; }
      if (item.href) return;
      CS.closeLayer(true);
      item.run();
    });
  };

  // Rows of buttons where one is pressed (Primer SegmentedControl).
  CS.segmented = (name, options, current, label) => `<div class="segmented" role="group" aria-label="${h(label)}">${options.map(([value, text]) => `<button type="button" data-${name}="${value}" aria-pressed="${value === current}"><span>${text}</span></button>`).join("")}</div>`;
}());
