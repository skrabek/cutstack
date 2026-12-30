/* CutStack core: units, length entry, number display, colours.
   No DOM in here, so tests can run it in Node. */
(function (root) {
  "use strict";
  const CS = root.CS = root.CS || {};

  // ---------- units ----------

  const MM = { in: 25.4, ft: 304.8, cm: 10, m: 1000, mm: 1 };
  CS.UNITS = [["in", "Inches"], ["ft", "Feet"], ["mm", "Millimetres"], ["cm", "Centimetres"], ["m", "Metres"]];

  CS.convert = (value, from, to) => {
    let mm = value;
    if (from !== "mm") mm = value * (MM[from] || 1);
    return to === "mm" ? mm : mm / (MM[to] || 1);
  };

  // ---------- reading lengths: 24 1/2, 8ft, 12*10, =3*(24+1/2), 1,220 ----------

  function normalizeFormula(raw) {
    return String(raw == null ? "" : raw)
      .trim()
      .toLowerCase()
      .replace(/^=/, "")
      .replace(/[\u2033\u201d]/g, "\"")
      .replace(/[\u2032\u2019]/g, "'")
      .replace(/\u00d7/g, "*")
      .replace(/\b\d{1,3}(?:,\d{3})+(?!\d)/g, (m) => m.replace(/,/g, ""))
      .replace(/(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, "($1+$2/$3)")
      // 8' 6" means eight feet plus six inches
      .replace(/(\d(?:\.\d+)?\s*(?:ft\b|'))\s*(?=[\d(])/g, "$1+")
      // the unit after a mixed number belongs to the whole number: (24+1/2)in
      .replace(/\((\d+(?:\.\d+)?)\+(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\)\s*(in\b|ft\b|mm\b|cm\b|m\b|["'])/g, "($1$4+$2$4/$3)")
      .replace(/(^|[-+*(\s])(\d+)\/(\d+)\s*(in\b|ft\b|mm\b|cm\b|m\b|["'])/g, "$1($2$4/$3)");
  }

  class LengthParser {
    constructor(raw, unit) { this.text = normalizeFormula(raw); this.unit = unit; this.i = 0; }
    parse() {
      if (!this.text) return NaN;
      const value = this.expression();
      this.space();
      if (this.i !== this.text.length) throw new Error("Unexpected input");
      return value;
    }
    expression() {
      let value = this.term();
      for (;;) {
        this.space();
        if (this.take("+")) value += this.term();
        else if (this.take("-")) value -= this.term();
        else return value;
      }
    }
    term() {
      let value = this.factor();
      for (;;) {
        this.space();
        if (this.take("*")) value *= this.factor();
        else if (this.take("/")) {
          const by = this.factor();
          if (by === 0) throw new Error("Division by zero");
          value /= by;
        } else return value;
      }
    }
    factor() {
      this.space();
      if (this.take("+")) return this.factor();
      if (this.take("-")) return -this.factor();
      if (this.take("(")) {
        const value = this.expression();
        this.space();
        if (!this.take(")")) throw new Error("Missing closing parenthesis");
        return value;
      }
      const match = this.text.slice(this.i).match(/^(?:\d+\.?\d*|\.\d+)/);
      if (!match) throw new Error("Expected number");
      this.i += match[0].length;
      const value = Number(match[0]);
      this.space();
      const suffix = this.text.slice(this.i).match(/^(in\b|ft\b|mm\b|cm\b|m\b|["'])/);
      if (!suffix) return value;
      this.i += suffix[0].length;
      return CS.convert(value, suffix[1] === "\"" ? "in" : suffix[1] === "'" ? "ft" : suffix[1], this.unit);
    }
    space() { while (this.text[this.i] === " ") this.i++; }
    take(char) { if (this.text[this.i] !== char) return false; this.i++; return true; }
  }

  // A length in the given unit, or NaN when it can't be read.
  CS.parseLength = (raw, unit) => {
    try {
      const value = new LengthParser(raw, unit).parse();
      return Number.isFinite(value) && value >= 0 ? value : NaN;
    } catch { return NaN; }
  };

  // Blade width: a number, a fraction or a mixed number, with its own unit.
  CS.parseFraction = (raw) => {
    if (raw == null) return NaN;
    const text = String(raw).trim().toLowerCase().replace(/"/g, "").replace(/\s*(in|mm)\s*$/i, "").trim();
    if (!text) return NaN;
    let total = 0;
    for (const token of text.split(/\s+/)) {
      if (token.includes("/")) {
        const [n, d] = token.split("/").map(Number);
        if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return NaN;
        total += n / d;
      } else {
        const number = Number(token);
        if (!Number.isFinite(number)) return NaN;
        total += number;
      }
    }
    return total;
  };

  // ---------- showing numbers ----------

  CS.number = (value, digits = 3) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: digits });

  // 92.625 -> "92 5/8" when it is a whole 64th; otherwise null, never rounded quietly.
  CS.toFraction = (value) => {
    const whole = Math.floor(value + 1e-9);
    const rest = value - whole;
    for (const d of [1, 2, 4, 8, 16, 32, 64]) {
      const n = Math.round(rest * d);
      if (Math.abs(rest - n / d) > 0.0005) continue;
      if (n === 0) return CS.number(whole);
      if (n === d) return CS.number(whole + 1);
      // a non-breaking space, so 47 1/2 can never be split over two lines and read as 47
      return whole ? `${CS.number(whole)}\u00a0${n}/${d}` : `${n}/${d}`;
    }
    return null;
  };

  // options.fractions: show inches as fractions.
  CS.length = (value, unit, options = {}) => {
    const number = Number(value || 0);
    if (unit === "in" && options.fractions !== false) return CS.toFraction(number) || CS.number(number);
    return CS.number(number);
  };

  // The same number for a text box: no thousands separators, so it reads back exactly as shown.
  CS.lengthForInput = (value, unit, options = {}) => {
    if (value === "" || value == null || !Number(value)) return "";
    const number = Number(value);
    if (unit === "in" && options.fractions !== false) {
      const text = CS.toFraction(number);
      if (text) return text.replace(/\u00a0/g, " ").replace(/[^\d /]/g, "");
    }
    return String(Math.round(number * 1000) / 1000);
  };

  // Areas in the unit people buy sheets in.
  CS.area = (value, unit) => {
    const mm2 = Number(value || 0) * (MM[unit] || 1) ** 2;
    return unit === "in" || unit === "ft" ? `${CS.number(mm2 / 304.8 ** 2, 1)} sq ft` : `${CS.number(mm2 / 1e6, 2)} m²`;
  };

  CS.money = (value, symbol = "$") => {
    const text = Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return symbol.length > 2 ? `${symbol} ${text}` : `${symbol}${text}`;
  };

  CS.plural = (count, one, many) => `${CS.number(count)} ${count === 1 ? one : many || `${one}s`}`;

  // ---------- colours (same HSL values as the old app, so projects keep theirs) ----------

  const clamp = (value, min, max, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  };
  CS.clamp = clamp;
  CS.defaultColor = (index = 0) => ({ h: (index * 137 + 24) % 360, s: 72, l: 58 });
  CS.normalizeColor = (value, index = 0) => {
    const base = CS.defaultColor(index);
    if (!value || typeof value !== "object") return base;
    return { h: clamp(value.h, 0, 359, base.h), s: clamp(value.s, 30, 95, 72), l: clamp(value.l, 25, 80, 58) };
  };
  CS.colorCss = (color) => { const c = CS.normalizeColor(color); return `hsl(${c.h} ${c.s}% ${c.l}%)`; };

  function rgb(color) {
    const { h, s, l } = CS.normalizeColor(color);
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const f = (n) => { const k = (n + h / 30) % 12; return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
  }
  CS.colorHex = (color) => `#${rgb(color).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
  // Black or white, whichever reads better on the colour (always at least 4.5:1).
  CS.inkOn = (color) => {
    const [r, g, b] = rgb(color).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 1.05 / (light + 0.05) > (light + 0.05) / 0.05 ? "#fff" : "#000";
  };
  CS.hexToColor = (hex) => {
    const clean = String(hex || "").replace("#", "").slice(0, 6);
    if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    let h = 0, s = 0;
    if (d) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    }
    return CS.normalizeColor({ h: Math.round(h * 60) % 360, s: Math.round(s * 100), l: Math.round(l * 100) });
  };
  // Colours pasted from a sheet: a hex code or hsl().
  CS.parseColor = (value) => {
    const text = String(value || "").trim();
    if (/^#?[0-9a-f]{6}$/i.test(text)) return CS.hexToColor(text);
    const m = text.match(/^hsl\(\s*([0-9.]+)(?:deg)?[\s,]+([0-9.]+)%[\s,]+([0-9.]+)%\s*\)$/i);
    return m ? CS.normalizeColor({ h: Number(m[1]), s: Number(m[2]), l: Number(m[3]) }) : null;
  };
  CS.colorName = (color) => {
    const { h } = CS.normalizeColor(color);
    return [[15, "red"], [45, "orange"], [70, "yellow"], [90, "lime"], [150, "green"], [185, "teal"], [205, "light blue"], [245, "blue"], [290, "purple"], [335, "pink"], [361, "red"]].find(([max]) => h < max)[1];
  };

  CS.escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  CS.key = (value) => String(value || "").trim().toLowerCase();

  if (typeof module !== "undefined") module.exports = CS;
}(typeof window !== "undefined" ? window : globalThis));
