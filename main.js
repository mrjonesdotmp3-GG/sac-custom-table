/**
 * SAC Custom Flat Table — Main Web Component (<sac-custom-table>)
 *
 * Architecture:
 *   1. SAC passes rows & metadata through `this.myDataBinding`
 *      (like a SQL result set + INFORMATION_SCHEMA labels).
 *   2. `_transformData()` flattens rows, resolves stable SAC IDs, computes
 *      dataset-wide stats (like MIN/MAX OVER ()), and builds column defs.
 *   3. Each measure runs through ONE unified 3-stage formatter pipeline:
 *        Stage 1: Number formatting (currency, decimals, K/M/B, parens)
 *        Stage 2: Conditional formatting (thresholds, color scale, icons)
 *        Stage 3: Visual overlay (in-cell bars, Actual vs. Plan variance)
 *   4. Global table-wide SAC styles apply instantly via CSS custom properties
 *      so authors can tweak fonts, density, borders, and colors without losing
 *      active sorting, filters, or dragged column order.
 */
(function () {
  const TABULATOR_VERSION = "6.3.1";
  // Tabulator is bundled in the repo's vendor/ folder, so the widget needs only ONE host.
  // The folder is found from the address this script was loaded from; the fallback is the
  // GitHub Pages address, for the rare case where that can't be detected.
  const ASSET_BASE = (() => {
    try {
      const src = document.currentScript && document.currentScript.src;
      if (src) return src.slice(0, src.lastIndexOf("/") + 1);
    } catch (_e) {
      /* fall through to the default */
    }
    return "https://mrjonesdotmp3-gg.github.io/sac-custom-table/";
  })();
  const TABULATOR_CSS_URL = `${ASSET_BASE}vendor/tabulator_simple.min.css`;
  const TABULATOR_JS_URL = `${ASSET_BASE}vendor/tabulator.min.js`;

  const DEFAULT_TABLE_STYLE = {
    fontFamily: '"72", "Segoe UI", Arial, sans-serif',
    fontSize: 13,
    density: "normal", // "compact" | "normal" | "comfortable"
    borderStyle: "all", // "all" | "horizontal" | "none"
    borderColor: "#d9dee4",
    headerBg: "#eff2f5",
    headerColor: "#1d2d3e",
    wrapText: false,
    negativeStyle: "minus" // "minus" | "parens"
  };

  const DENSITY_MAP = {
    compact: { padY: "4px", padX: "8px", lineH: "17px", minH: "26px" },
    normal: { padY: "8px", padX: "10px", lineH: "20px", minH: "36px" },
    comfortable: { padY: "12px", padX: "12px", lineH: "22px", minH: "46px" }
  };

  const CURRENCY_SYMBOLS = {
    USD: "$",
    EUR: "€",
    GBP: "£",
    JPY: "¥",
    CAD: "C$",
    AUD: "A$",
    CHF: "CHF "
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeJsonParse(raw, fallback, label) {
    if (!raw) return fallback;
    if (typeof raw === "object") return raw;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : fallback;
    } catch (err) {
      console.warn(`[sac-custom-table] Invalid ${label} JSON; using defaults.`, err);
      return fallback;
    }
  }

  function hexToRgb(hex) {
    const clean = String(hex || "").replace("#", "").trim();
    if (clean.length === 3) {
      return {
        r: parseInt(clean[0] + clean[0], 16),
        g: parseInt(clean[1] + clean[1], 16),
        b: parseInt(clean[2] + clean[2], 16)
      };
    }
    if (clean.length === 6) {
      return {
        r: parseInt(clean.slice(0, 2), 16),
        g: parseInt(clean.slice(2, 4), 16),
        b: parseInt(clean.slice(4, 6), 16)
      };
    }
    return null;
  }

  function interpolateColor(hexA, hexB, t) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    if (!a || !b) return hexB || hexA || "";
    const ratio = Math.max(0, Math.min(1, t));
    const r = Math.round(a.r + (b.r - a.r) * ratio);
    const g = Math.round(a.g + (b.g - a.g) * ratio);
    const bl = Math.round(a.b + (b.b - a.b) * ratio);
    return `rgb(${r}, ${g}, ${bl})`;
  }

  function getContrastText(rgbOrHex) {
    let rgb = null;
    if (String(rgbOrHex).startsWith("rgb")) {
      const nums = String(rgbOrHex).match(/\d+/g);
      if (nums && nums.length >= 3) {
        rgb = { r: Number(nums[0]), g: Number(nums[1]), b: Number(nums[2]) };
      }
    } else {
      rgb = hexToRgb(rgbOrHex);
    }
    if (!rgb) return "#1d2d3e";
    const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
    return luminance < 0.55 ? "#ffffff" : "#1d2d3e";
  }

  function formatNumberValue(value, fmtCfg, globalNegativeStyle, fallbackText) {
    if (value == null || !Number.isFinite(Number(value))) {
      return fallbackText != null ? String(fallbackText) : "";
    }
    const cfg = fmtCfg || {};
    const type = cfg.type || "sac"; // "sac" | "number" | "currency" | "percent"

    if (type === "sac" && fallbackText != null) {
      return String(fallbackText);
    }

    const num = Number(value);
    const abs = Math.abs(num);
    const isNeg = num < 0;
    const negStyle = cfg.negativeStyle || globalNegativeStyle || "minus";
    const decimals =
      typeof cfg.decimals === "number" && cfg.decimals >= 0
        ? Math.min(6, Math.floor(cfg.decimals))
        : type === "currency" && cfg.compact
          ? 1
          : type === "percent"
            ? 1
            : 0;

    let displayNum = abs;
    let unitSuffix = "";

    if (type === "percent") {
      // If data is stored as ratio (e.g., 0.125), opt-in via scale: "ratio".
      if (cfg.scale === "ratio") {
        displayNum = abs * 100;
      }
      unitSuffix = "%";
    } else if (cfg.compact) {
      if (abs >= 1e9) {
        displayNum = abs / 1e9;
        unitSuffix = "B";
      } else if (abs >= 1e6) {
        displayNum = abs / 1e6;
        unitSuffix = "M";
      } else if (abs >= 1e3) {
        displayNum = abs / 1e3;
        unitSuffix = "K";
      }
    }

    const numStr = displayNum.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });

    const currencyCode = cfg.currency || "USD";
    const prefix =
      cfg.prefix != null
        ? String(cfg.prefix)
        : type === "currency"
          ? CURRENCY_SYMBOLS[currencyCode] || `${currencyCode} `
          : "";
    const suffix = cfg.suffix != null ? String(cfg.suffix) : unitSuffix;

    const core = `${prefix}${numStr}${suffix}`;
    if (!isNeg) return core;
    return negStyle === "parens" ? `(${core})` : `-${core}`;
  }

  function evaluateRule(value, rule) {
    if (value == null || !Number.isFinite(Number(value)) || !rule) return false;
    const v = Number(value);
    const target = Number(rule.value);
    switch (rule.op) {
      case "gt":
        return v > target;
      case "gte":
        return v >= target;
      case "lt":
        return v < target;
      case "lte":
        return v <= target;
      case "eq":
        return v === target;
      case "neq":
        return v !== target;
      case "between":
        if (Array.isArray(rule.value) && rule.value.length === 2) {
          return v >= Number(rule.value[0]) && v <= Number(rule.value[1]);
        }
        return false;
      default:
        return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Table-wide conditional rules (the `tableRules` property)
  //
  // A rule has two halves:
  //   when    -> WHICH field is checked (a dimension or a measure) and HOW
  //   applyTo -> WHICH cells get colored when the check passes
  //
  //   {
  //     "name": "Failed rows",                                  (optional label)
  //     "enabled": true,                                        (optional, default true)
  //     "when":    { "field": "STATUS", "op": "eq", "value": "Fail" },
  //                 -- or compare to another column instead of a fixed value:
  //                { "field": "REVENUE", "op": "lt", "compareTo": "TARGET" },
  //     "applyTo": { "scope": "row" },                          ("cell" | "columns" | "row")
  //                 -- scope "columns" also takes: "columns": ["REVENUE", "PROFIT"]
  //     "style":   { "bg": "#fde8e8", "color": "#bb0000", "bold": true, "icon": "▼" }
  //   }
  //
  // Measures use number operators; dimensions use text operators.
  // Rules run top to bottom and, for each cell, the FIRST rule that both
  // matches and covers that cell wins (like SQL CASE WHEN).
  // ---------------------------------------------------------------------------
  const NUMBER_OPS = ["gt", "gte", "lt", "lte", "eq", "neq", "between"];
  const TEXT_OPS = ["eq", "neq", "in", "contains", "notContains", "startsWith"];

  function safeJsonParseArray(raw, fallback, label) {
    if (!raw) return fallback;
    if (Array.isArray(raw)) return raw;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (err) {
      console.warn(`[sac-custom-table] Invalid ${label} JSON; ignoring it.`, err);
      return fallback;
    }
  }

  function normText(value) {
    return String(value ?? "").trim().toLowerCase();
  }

  function toTextList(value) {
    const parts = Array.isArray(value) ? value : String(value ?? "").split(",");
    return parts.map(normText).filter((s) => s !== "");
  }

  /**
   * Check one condition. `kind` is "number" (measures) or "text" (dimensions).
   * Text comparisons ignore case and surrounding spaces.
   */
  function evaluateCondition(left, op, right, kind) {
    if (kind === "number") {
      if (left == null || !Number.isFinite(Number(left))) return false;
      const l = Number(left);

      if (op === "between") {
        if (!Array.isArray(right) || right.length !== 2) return false;
        const lo = Number(right[0]);
        const hi = Number(right[1]);
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) return false;
        return l >= Math.min(lo, hi) && l <= Math.max(lo, hi);
      }

      if (right == null || right === "" || !Number.isFinite(Number(right))) return false;
      const r = Number(right);
      switch (op) {
        case "gt":
          return l > r;
        case "gte":
          return l >= r;
        case "lt":
          return l < r;
        case "lte":
          return l <= r;
        case "eq":
          return l === r;
        case "neq":
          return l !== r;
        default:
          return false;
      }
    }

    const l = normText(left);
    if (op === "in") return toTextList(right).includes(l);
    const r = normText(right);
    switch (op) {
      case "eq":
        return l === r;
      case "neq":
        return l !== r;
      case "contains":
        return r !== "" && l.includes(r);
      case "notContains":
        return r !== "" && !l.includes(r);
      case "startsWith":
        return r !== "" && l.startsWith(r);
      default:
        return false;
    }
  }

  /**
   * Turn the author's JSON rules into ready-to-run rules: resolve column IDs to
   * feed keys, check operators fit the field type, work out which cells each
   * rule covers. Bad rules are skipped with a console warning (never a crash).
   *   idToField  -> { "REVENUE": "measures_0", ... }
   *   fieldKinds -> { "measures_0": "number", "dimensions_0": "text", ... }
   */
  function compileTableRules(rawRules, idToField, fieldKinds) {
    const allKeys = Object.keys(fieldKinds);
    const resolve = (ref) => {
      if (ref == null || ref === "") return null;
      const s = String(ref);
      if (idToField[s]) return idToField[s];
      return fieldKinds[s] ? s : null;
    };

    const compiled = [];
    (Array.isArray(rawRules) ? rawRules : []).forEach((raw, i) => {
      if (!raw || typeof raw !== "object" || raw.enabled === false) return;
      const label = raw.name ? `"${raw.name}"` : `#${i + 1}`;
      const skip = (why) =>
        console.warn(`[sac-custom-table] Skipping table rule ${label}: ${why}`);

      const when = raw.when || {};
      const fieldKey = resolve(when.field);
      if (!fieldKey) return skip(`unknown field "${when.field}"`);

      const kind = fieldKinds[fieldKey];
      const allowedOps = kind === "number" ? NUMBER_OPS : TEXT_OPS;
      if (!allowedOps.includes(when.op)) {
        return skip(
          `operator "${when.op}" doesn't work on a ${kind === "number" ? "measure" : "dimension"}`
        );
      }

      let compareKey = null;
      if (when.compareTo != null && when.compareTo !== "") {
        compareKey = resolve(when.compareTo);
        if (!compareKey) return skip(`unknown compareTo column "${when.compareTo}"`);
        if (fieldKinds[compareKey] !== kind) {
          return skip("compareTo must be the same kind of column (measure vs. measure, or dimension vs. dimension)");
        }
        if (when.op === "between" || when.op === "in") {
          return skip(`"${when.op}" can't be compared to a column`);
        }
      }

      const style = raw.style && typeof raw.style === "object" ? raw.style : {};
      if (!style.bg && !style.color && !style.icon && style.bold == null && style.italic == null) {
        return skip("it has no style (bg, color, bold, italic or icon)");
      }

      const apply = raw.applyTo || {};
      const scope = ["cell", "columns", "row"].includes(apply.scope) ? apply.scope : "cell";
      let targets;
      if (scope === "row") {
        targets = new Set(allKeys);
      } else if (scope === "columns") {
        targets = new Set(
          (Array.isArray(apply.columns) ? apply.columns : []).map(resolve).filter(Boolean)
        );
        if (!targets.size) return skip('scope "columns" needs at least one known column');
      } else {
        targets = new Set([fieldKey]);
      }

      compiled.push({
        fieldKey,
        kind,
        op: when.op,
        value: when.value,
        compareKey,
        style,
        scope,
        targets
      });
    });
    return compiled;
  }

  /** First compiled rule that covers `fieldKey` and whose condition passes for this row. */
  function findTableRule(compiled, rowData, fieldKey) {
    for (let i = 0; i < compiled.length; i++) {
      const rule = compiled[i];
      if (!rule.targets.has(fieldKey)) continue;
      const right = rule.compareKey ? rowData[rule.compareKey] : rule.value;
      if (evaluateCondition(rowData[rule.fieldKey], rule.op, right, rule.kind)) {
        return rule;
      }
    }
    return null;
  }

  /** Layer a matched table rule on top of a cell's style state (rules win over column styling). */
  function mergeTableRule(state, rule) {
    if (!rule) return state;
    const s = rule.style;
    if (s.bg) {
      state.bg = s.bg;
      if (!s.color) state.color = getContrastText(s.bg);
    }
    if (s.color) state.color = s.color;
    if (s.bold != null) state.bold = Boolean(s.bold);
    if (s.italic != null) state.italic = Boolean(s.italic);
    // Icons on every cell of a whole-row rule would be noise, so rows skip them.
    if (s.icon && rule.scope !== "row") state.icon = s.icon;
    return state;
  }

  // ---------------------------------------------------------------------------
  // Row groups: subtotals per group + calculated rows (the `rowGroups` property)
  //
  //   {
  //     "dimension": "ACCOUNT_GROUP",        SAC id of the dimension to group by ("" = feature off)
  //     "detail": "show" | "hide",           keep the detail rows, or show only the subtotals
  //     "subtotalLabel": "{group} Total",    text for the subtotal row's group cell
  //     "subtotalStyle": { "bg": "#eef2f6", "color": "", "bold": true },
  //     "calcRows": [
  //       {
  //         "label": "Net Sales",
  //         "formula": "[Gross Sales] - [Sales Costs]",   [name] = a group value, or an
  //                                                       EARLIER calculated row's label
  //         "after": "Sales Costs",          optional: place right after this group / row
  //         "format": { "type": "percent", "decimals": 1, "scale": "ratio" },   optional
  //         "style": { "bg": "#dbe9f6", "bold": true }                         optional
  //       }
  //     ]
  //   }
  //
  // Every measure column gets the formula applied to its own subtotals, so one
  // formula fills the whole calculated row. Formulas are parsed by the small
  // parser below (numbers, [names], + - * / and parentheses). No eval().
  // ---------------------------------------------------------------------------
  const DEFAULT_SUBTOTAL_STYLE = { bg: "#eef2f6", bold: true };
  const DEFAULT_CALC_STYLE = { bg: "#dbe9f6", bold: true };

  function isPlainObject(v) {
    return v != null && typeof v === "object" && !Array.isArray(v);
  }

  function tokenizeFormula(text) {
    const s = String(text ?? "");
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) {
        i++;
      } else if (ch === "[") {
        const end = s.indexOf("]", i + 1);
        if (end === -1) throw new Error("a [ has no closing ]");
        const name = s.slice(i + 1, end).trim();
        if (!name) throw new Error("there is an empty [ ]");
        tokens.push({ t: "ref", v: name });
        i = end + 1;
      } else if (/[0-9.]/.test(ch)) {
        const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
        if (!m) throw new Error(`unexpected "${ch}"`);
        tokens.push({ t: "num", v: Number(m[1]) });
        i += m[1].length;
      } else if ("+-*/()".includes(ch)) {
        tokens.push({ t: ch });
        i++;
      } else {
        throw new Error(`unexpected "${ch}" (names go in [square brackets])`);
      }
    }
    return tokens;
  }

  /** Text -> small syntax tree. Throws an Error with a readable message on bad input. */
  function parseFormula(text) {
    const tokens = tokenizeFormula(text);
    if (!tokens.length) throw new Error("the formula is empty");
    let pos = 0;
    const peek = () => tokens[pos];
    const take = () => tokens[pos++];

    function parsePrimary() {
      const tk = take();
      if (!tk) throw new Error("the formula ends too soon");
      if (tk.t === "num") return { num: tk.v };
      if (tk.t === "ref") return { ref: tk.v };
      if (tk.t === "(") {
        const inner = parseExpr();
        const close = take();
        if (!close || close.t !== ")") throw new Error("a ( has no closing )");
        return inner;
      }
      throw new Error(`unexpected "${tk.t}"`);
    }
    function parseUnary() {
      if (peek() && peek().t === "-") {
        take();
        return { op: "neg", arg: parseUnary() };
      }
      if (peek() && peek().t === "+") {
        take();
        return parseUnary();
      }
      return parsePrimary();
    }
    function parseTerm() {
      let left = parseUnary();
      while (peek() && (peek().t === "*" || peek().t === "/")) {
        const op = take().t;
        left = { op, left, right: parseUnary() };
      }
      return left;
    }
    function parseExpr() {
      let left = parseTerm();
      while (peek() && (peek().t === "+" || peek().t === "-")) {
        const op = take().t;
        left = { op, left, right: parseTerm() };
      }
      return left;
    }

    const ast = parseExpr();
    if (pos < tokens.length) throw new Error(`unexpected "${tokens[pos].t}"`);
    return ast;
  }

  function collectFormulaRefs(ast, out = []) {
    if (!ast) return out;
    if (ast.ref != null) out.push(ast.ref);
    if (ast.arg) collectFormulaRefs(ast.arg, out);
    if (ast.left) collectFormulaRefs(ast.left, out);
    if (ast.right) collectFormulaRefs(ast.right, out);
    return out;
  }

  /** Evaluate a syntax tree. `lookup(name)` returns a number or null. Missing values and /0 give null. */
  function evalFormula(ast, lookup) {
    if (ast.num != null) return ast.num;
    if (ast.ref != null) {
      const v = lookup(ast.ref);
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    }
    if (ast.op === "neg") {
      const v = evalFormula(ast.arg, lookup);
      return v == null ? null : -v;
    }
    const l = evalFormula(ast.left, lookup);
    const r = evalFormula(ast.right, lookup);
    if (l == null || r == null) return null;
    let out;
    switch (ast.op) {
      case "+":
        out = l + r;
        break;
      case "-":
        out = l - r;
        break;
      case "*":
        out = l * r;
        break;
      case "/":
        out = r === 0 ? null : l / r;
        break;
      default:
        out = null;
    }
    return out != null && Number.isFinite(out) ? out : null;
  }

  /** Same choices as the "Totals agg" column setting. Non-numbers are ignored. */
  function aggregateValues(values, agg) {
    const nums = (values || []).filter((v) => typeof v === "number" && Number.isFinite(v));
    switch (agg) {
      case "none":
        return null;
      case "count":
        return nums.length;
      case "avg":
        return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      case "min":
        return nums.length ? Math.min(...nums) : null;
      case "max":
        return nums.length ? Math.max(...nums) : null;
      default:
        return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
    }
  }

  /**
   * Read + validate the author's rowGroups JSON.
   * Returns { enabled:false, notices } or { enabled:true, groupKey, detail, subtotalLabel,
   * subtotalStyle, calcRows, notices }. `notices` are plain-English setup problems.
   */
  function compileRowGroups(raw, idToField, dimFeedKeys) {
    if (!isPlainObject(raw)) return { enabled: false, notices: [] };
    const ref = raw.dimension;
    if (ref == null || ref === "") return { enabled: false, notices: [] };

    const notices = [];
    const resolved = idToField[String(ref)] || String(ref);
    if (!dimFeedKeys.includes(resolved)) {
      notices.push(`Row groups: "${ref}" is not a dimension in this table.`);
      notices.forEach((n) => console.warn(`[sac-custom-table] ${n}`));
      return { enabled: false, notices };
    }

    // Extra nesting levels below the main group-by field ("Region, then Country, then ...").
    const subLevelKeys = [];
    (Array.isArray(raw.subLevels) ? raw.subLevels : []).forEach((subRef) => {
      const key = idToField[String(subRef)] || String(subRef);
      if (!dimFeedKeys.includes(key)) {
        notices.push(`Row groups: sub-level "${subRef}" is not a dimension in this table.`);
      } else if (key === resolved || subLevelKeys.includes(key)) {
        notices.push(`Row groups: "${subRef}" is already used as a level.`);
      } else {
        subLevelKeys.push(key);
      }
    });
    const tree = subLevelKeys.length > 0 || raw.expandable === true;
    const startOpen = Math.max(0, Math.floor(Number(raw.startOpen) || 0));

    const detail = raw.detail === "hide" ? "hide" : "show";
    const subtotalLabel =
      typeof raw.subtotalLabel === "string" && raw.subtotalLabel.trim()
        ? raw.subtotalLabel
        : detail === "hide"
          ? "{group}"
          : "{group} Total";
    const subtotalStyle = {
      ...DEFAULT_SUBTOTAL_STYLE,
      ...(isPlainObject(raw.subtotalStyle) ? raw.subtotalStyle : {})
    };

    const calcRows = [];
    const seen = new Set();
    (Array.isArray(raw.calcRows) ? raw.calcRows : []).forEach((c, i) => {
      if (!isPlainObject(c) || c.enabled === false) return;
      const label = String(c.label ?? "").trim();
      const tag = label ? `"${label}"` : `#${i + 1}`;
      const warn = (why) => notices.push(`Calculated row ${tag}: ${why}.`);
      if (!label) return warn("needs a label");
      if (seen.has(normText(label))) return warn("another calculated row already uses this label");
      let ast;
      try {
        ast = parseFormula(c.formula);
      } catch (err) {
        return warn(`formula problem, ${err.message}`);
      }
      seen.add(normText(label));
      calcRows.push({
        label,
        ast,
        refs: collectFormulaRefs(ast),
        after: c.after ? normText(c.after) : null,
        format: isPlainObject(c.format) && c.format.type ? c.format : null,
        style: { ...DEFAULT_CALC_STYLE, ...(isPlainObject(c.style) ? c.style : {}) }
      });
    });

    notices.forEach((n) => console.warn(`[sac-custom-table] ${n}`));
    return {
      enabled: true,
      groupKey: resolved,
      subLevelKeys,
      tree,
      startOpen,
      detail,
      subtotalLabel,
      subtotalStyle,
      calcRows,
      notices
    };
  }

  // ---------------------------------------------------------------------------
  // Sorting (the `sortLevels` property)
  //   [{ field, dir:"asc"|"desc", order?:["Pass","Review","Fail"], target?:"rows"|"groups",
  //      enabled? }]
  // Levels apply in order (the first is the main sort, later ones break ties).
  // A dimension level can carry a custom order; values not in the list go after the listed ones.
  // Blanks always go last. With row groups on, target "rows" sorts the detail rows inside each
  // group and target "groups" re-orders the groups (by their subtotal for a measure, or by the
  // group name when the level's field is the group-by dimension).
  // ---------------------------------------------------------------------------
  function compileSortLevels(raw, idToField, fieldKinds, groupKey, levelKeys) {
    const groupKeys = levelKeys && levelKeys.length ? levelKeys : groupKey ? [groupKey] : [];
    const notices = [];
    const rowLevels = [];
    const groupLevels = [];
    (Array.isArray(raw) ? raw : []).forEach((lv, i) => {
      if (!isPlainObject(lv) || lv.enabled === false) return;
      const ref = lv.field == null ? "" : String(lv.field);
      const field = idToField[ref] || ref;
      const tag = ref ? `"${ref}"` : `#${i + 1}`;
      if (!fieldKinds[field]) {
        notices.push(`Sorting: ${tag} is not a column in this table.`);
        return;
      }
      const kind = fieldKinds[field];
      let orderIdx = null;
      if (kind === "text" && Array.isArray(lv.order) && lv.order.length) {
        orderIdx = new Map();
        lv.order.forEach((v, n) => {
          const key = normText(v);
          if (!orderIdx.has(key)) orderIdx.set(key, n);
        });
      }
      const level = { field, kind, desc: lv.dir === "desc", orderIdx };
      if (groupKey && lv.target === "groups") {
        if (kind === "text" && !groupKeys.includes(field)) {
          notices.push(`Sorting: ${tag} can only order the groups if it is the group-by field.`);
          return;
        }
        groupLevels.push(level);
      } else {
        rowLevels.push(level);
      }
    });
    notices.forEach((n) => console.warn(`[sac-custom-table] ${n}`));
    return { rowLevels, groupLevels, notices };
  }

  function compareForSort(a, b, level) {
    const blank = (v) => v == null || v === "" || (typeof v === "number" && !Number.isFinite(v));
    const aBlank = blank(a);
    const bBlank = blank(b);
    if (aBlank || bBlank) return aBlank === bBlank ? 0 : aBlank ? 1 : -1; // blanks last either way
    let r;
    if (level.kind === "number") {
      r = Number(a) - Number(b);
    } else {
      const sa = String(a);
      const sb = String(b);
      if (level.orderIdx) {
        const ia = level.orderIdx.get(normText(sa));
        const ib = level.orderIdx.get(normText(sb));
        if (ia != null && ib != null) r = ia - ib;
        else if (ia != null) r = -1;
        else if (ib != null) r = 1;
        else r = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: "base" });
      } else {
        r = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: "base" });
      }
    }
    return level.desc ? -r : r;
  }

  /** getValue(item, field) -> value. Returns a comparator, or null if there are no levels. */
  function makeSortComparator(levels, getValue) {
    if (!levels || !levels.length) return null;
    return (x, y) => {
      for (let i = 0; i < levels.length; i++) {
        const c = compareForSort(getValue(x, levels[i].field), getValue(y, levels[i].field), levels[i]);
        if (c) return c;
      }
      return 0;
    };
  }

  /**
   * Turn detail rows into display rows: [detail rows...] + a subtotal row per group,
   * with calculated rows placed after their anchor (or at the end).
   *   spec = { groupKey, dimKeys, measKeys, aggByKey, detail, subtotalLabel,
   *            subtotalStyle, calcRows, knownGroups? }
   * Subtotal/calc rows are flagged with _rowType ("subtotal" | "calc").
   * Returns { rows, notices, knownGroups }. Pass `knownGroups` back in when re-building
   * for a filtered subset so a group that was filtered out doesn't read as a typo.
   */
  function buildGroupedRows(detailRows, spec) {
    const notices = [];
    const groups = new Map(); // normalized label -> { label, rows }
    detailRows.forEach((row) => {
      const raw = String(row[spec.groupKey] ?? "").trim();
      const label = raw === "" ? "(blank)" : raw;
      const k = normText(label);
      if (!groups.has(k)) groups.set(k, { label, rows: [] });
      groups.get(k).rows.push(row);
    });

    const knownGroups = spec.knownGroups || new Set(groups.keys());

    // Sorting: detail rows inside each group, then the order of the groups themselves
    if (spec.rowSortLevels && spec.rowSortLevels.length) {
      const rowCmp = makeSortComparator(spec.rowSortLevels, (r, f) => r[f]);
      groups.forEach((g) => g.rows.sort(rowCmp));
    }

    const totals = new Map(); // normalized label -> { measureKey: number|null }
    groups.forEach((g, k) => {
      const t = {};
      spec.measKeys.forEach((mk) => {
        t[mk] = aggregateValues(g.rows.map((r) => r[mk]), spec.aggByKey[mk] || "sum");
      });
      totals.set(k, t);
    });

    const levelKeys = [spec.groupKey, ...(spec.subLevelKeys || [])];
    const tree = Boolean(spec.tree);
    const totalsOf = (rowsIn) => {
      const t = {};
      spec.measKeys.forEach((mk) => {
        t[mk] = aggregateValues(rowsIn.map((r) => r[mk]), spec.aggByKey[mk] || "sum");
      });
      return t;
    };
    // Order a list of [key, {label, rows, totals}] entries that all sit on one level.
    const orderEntries = (entries, levelKey) => {
      if (!spec.groupSortLevels || !spec.groupSortLevels.length) return entries;
      const cmp = makeSortComparator(spec.groupSortLevels, (entry, f) => {
        if (f === levelKey) return entry[1].label;
        if (levelKeys.includes(f)) return null; // a different level's name: no value here
        return entry[1].totals[f];
      });
      return entries.sort(cmp);
    };
    groups.forEach((g, k) => (g.totals = totals.get(k)));
    let orderedGroups = orderEntries(Array.from(groups.entries()), spec.groupKey); // [[key, group], ...]

    const blankDims = {};
    spec.dimKeys.forEach((dk) => (blankDims[dk] = ""));
    const makeRow = (type, id, label, values, extra) => {
      const row = { _rowId: id, _rowType: type, ...blankDims, [spec.groupKey]: label };
      spec.measKeys.forEach((mk) => {
        row[mk] = values[mk] ?? null;
        row[`${mk}__formatted`] = null;
      });
      return Object.assign(row, extra);
    };

    // Calculated rows are evaluated in the order they're listed, so a later one can use an earlier one.
    const calcValues = new Map();
    const calcOut = [];
    spec.calcRows.forEach((calc, i) => {
      const unknown = calc.refs.filter((name) => {
        const k = normText(name);
        return !knownGroups.has(k) && !calcValues.has(k);
      });
      if (unknown.length) {
        notices.push(
          `Calculated row "${calc.label}": no group or earlier calculated row named ${unknown
            .map((n) => `"${n}"`)
            .join(", ")}.`
        );
        return;
      }
      const vals = {};
      spec.measKeys.forEach((mk) => {
        vals[mk] = evalFormula(calc.ast, (name) => {
          const k = normText(name);
          if (totals.has(k)) return totals.get(k)[mk];
          if (calcValues.has(k)) return calcValues.get(k)[mk];
          return null;
        });
      });
      calcValues.set(normText(calc.label), vals);
      calcOut.push(
        makeRow("calc", `__calc_${i}`, calc.label, vals, {
          _calcLabel: calc.label,
          _style: calc.style,
          _format: calc.format
        })
      );
    });

    // Where each calculated row goes: after its anchor if that exists, otherwise at the end.
    const afterMap = new Map();
    const tail = [];
    spec.calcRows.forEach((calc) => {
      const row = calcOut.find((r) => r._calcLabel === calc.label);
      if (!row) return;
      const anchor = calc.after;
      const selfKey = normText(calc.label);
      if (anchor && anchor !== selfKey && (groups.has(anchor) || calcValues.has(anchor))) {
        if (!afterMap.has(anchor)) afterMap.set(anchor, []);
        afterMap.get(anchor).push(row);
      } else {
        tail.push(row);
      }
    });

    const out = [];
    const nodes = []; // tree mode only: every row with its place in the tree
    const calcMeta = { parentId: null, depth: 0, isParent: false, id: null };
    const emitRow = (row, meta) => {
      out.push(row);
      if (tree) nodes.push({ row, ...meta });
    };
    const emitted = new Set();
    const emitAfter = (key) => {
      (afterMap.get(key) || []).forEach((r) => {
        if (emitted.has(r)) return;
        emitted.add(r);
        emitRow(r, calcMeta);
        emitAfter(normText(r._calcLabel));
      });
    };

    // Tree mode: a parent row (with that level's totals) comes BEFORE its children.
    let nodeCount = 0;
    const emitNode = (level, label, rowsIn, path, parentId, totalsIn) => {
      const lastLevel = level >= levelKeys.length - 1;
      const hasChildren = !lastLevel || (spec.detail !== "hide" && rowsIn.length > 0);
      const parent = makeRow("subtotal", `__node_${nodeCount++}`, label, totalsIn, {
        _group: label,
        _style: spec.subtotalStyle,
        _depth: level,
        _nodeId: path,
        _levelKey: levelKeys[level],
        _hasChildren: hasChildren
      });
      if (level > 0) {
        parent[spec.groupKey] = "";
        parent[levelKeys[level]] = label;
      }
      emitRow(parent, { parentId, depth: level, isParent: true, id: path });
      if (!lastLevel) {
        const childKey = levelKeys[level + 1];
        const buckets = new Map();
        rowsIn.forEach((r) => {
          const raw = String(r[childKey] ?? "").trim();
          const lab = raw === "" ? "(blank)" : raw;
          const ck = normText(lab);
          if (!buckets.has(ck)) buckets.set(ck, { label: lab, rows: [] });
          buckets.get(ck).rows.push(r);
        });
        buckets.forEach((b) => (b.totals = totalsOf(b.rows)));
        orderEntries(Array.from(buckets.entries()), childKey).forEach(([ck, b]) =>
          emitNode(level + 1, b.label, b.rows, `${path}\u0001${ck}`, path, b.totals)
        );
      } else if (spec.detail !== "hide") {
        rowsIn.forEach((r) => emitRow(r, { parentId: path, depth: level + 1, isParent: false, id: null }));
      }
    };

    let n = 0;
    orderedGroups.forEach(([k, g]) => {
      if (tree) {
        emitNode(0, g.label, g.rows, k, null, totals.get(k));
      } else {
        if (spec.detail !== "hide") g.rows.forEach((r) => out.push(r));
        out.push(
          makeRow(
            "subtotal",
            `__sub_${n++}`,
            spec.subtotalLabel.split("{group}").join(g.label),
            totals.get(k),
            { _group: g.label, _style: spec.subtotalStyle }
          )
        );
      }
      emitAfter(k);
    });
    tail.forEach((r) => {
      if (emitted.has(r)) return;
      emitted.add(r);
      emitRow(r, calcMeta);
      emitAfter(normText(r._calcLabel));
    });
    // Anything left over (e.g. two rows anchored to each other) still shows, at the end.
    calcOut.forEach((r) => {
      if (!emitted.has(r)) {
        emitted.add(r);
        emitRow(r, calcMeta);
      }
    });

    return { rows: out, nodes: tree ? nodes : null, notices, knownGroups };
  }

  // ---------------------------------------------------------------------------
  // Excel (.xlsx) export that keeps colors. No libraries: an .xlsx file is a ZIP
  // of a few XML files, so a small writer below builds it directly. That also
  // means nothing extra has to be allowed in your SAC tenant.
  // ---------------------------------------------------------------------------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** Minimal ZIP writer (files stored, not compressed). files = [{ name, data: Uint8Array }] */
  function zipStore(files) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    const parts = [];
    const central = [];
    let offset = 0;
    files.forEach((f) => {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const local = new Uint8Array(30 + name.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 names
      lv.setUint16(8, 0, true); // stored
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, f.data.length, true);
      lv.setUint32(22, f.data.length, true);
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);
      local.set(name, 30);
      parts.push(local, f.data);

      const cd = new Uint8Array(46 + name.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, f.data.length, true);
      cv.setUint32(24, f.data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      cd.set(name, 46);
      central.push(cd);

      offset += local.length + f.data.length;
    });

    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    const all = [...parts, ...central, end];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let at = 0;
    all.forEach((p) => {
      out.set(p, at);
      at += p.length;
    });
    return out;
  }

  function xmlEscape(value) {
    return String(value ?? "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** "#1d2d3e" / "#fff" / "rgb(1, 2, 3)" -> "FF1D2D3E", or null if it isn't a color we understand. */
  function toArgb(color) {
    if (!color) return null;
    const s = String(color).trim();
    let rgb = null;
    if (s.startsWith("rgb")) {
      const nums = s.match(/\d+/g);
      if (nums && nums.length >= 3) rgb = { r: +nums[0], g: +nums[1], b: +nums[2] };
    } else {
      rgb = hexToRgb(s);
    }
    if (!rgb || [rgb.r, rgb.g, rgb.b].some((n) => !Number.isFinite(n))) return null;
    const hex = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
    return `FF${hex(rgb.r)}${hex(rgb.g)}${hex(rgb.b)}`.toUpperCase();
  }

  function xlsxColumnName(index) {
    let n = index;
    let name = "";
    do {
      name = String.fromCharCode(65 + (n % 26)) + name;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return name;
  }

  /** Our number-format settings -> an Excel number format code (real numbers stay real numbers). */
  function excelFormatCode(fmtCfg, negativeStyle, icon, sacDecimals) {
    const cfg = fmtCfg || {};
    const type = cfg.type || "sac";
    const decimals =
      typeof cfg.decimals === "number" && cfg.decimals >= 0
        ? Math.min(6, Math.floor(cfg.decimals))
        : type === "percent"
          ? 1
          : type === "sac"
            ? sacDecimals || 0
            : 0;
    const body = "#,##0" + (decimals > 0 ? "." + "0".repeat(decimals) : "");
    const quote = (text) => (text ? `"${String(text).replace(/"/g, '""')}"` : "");

    let prefix = "";
    if (cfg.prefix != null) prefix = String(cfg.prefix);
    else if (type === "currency") prefix = CURRENCY_SYMBOLS[cfg.currency || "USD"] || `${cfg.currency || "USD"} `;

    let suffix = cfg.suffix != null ? String(cfg.suffix) : type === "percent" ? "%" : "";
    // A ratio shown as a percent (0.125 -> 12.5%) is exactly what Excel's own % does.
    const excelPercent = type === "percent" && cfg.scale === "ratio" && cfg.suffix == null;

    const pos = quote(icon ? `${icon} ` : "") + quote(prefix) + body + (excelPercent ? "%" : quote(suffix));
    const negParens = (cfg.negativeStyle || negativeStyle) === "parens";
    const negCode = negParens ? `;${quote(icon ? `${icon} ` : "")}(${quote(prefix)}${body}${excelPercent ? "%" : quote(suffix)})` : "";
    return pos + negCode;
  }

  function createXlsxStyles() {
    const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
    const fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>'
    ];
    const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const fontMap = new Map([[fonts[0], 0]]);
    const fillMap = new Map([[fills[0], 0], [fills[1], 1]]);
    const xfMap = new Map([[xfs[0], 0]]);
    const fmtMap = new Map(); // code -> id
    const intern = (list, map, xml) => {
      if (map.has(xml)) return map.get(xml);
      list.push(xml);
      map.set(xml, list.length - 1);
      return list.length - 1;
    };

    /** style = { bg, color, bold, italic, numFmt, align } -> index into cellXfs */
    function styleId(st) {
      if (!st) return 0;
      const fg = toArgb(st.color);
      const bg = toArgb(st.bg);
      const fontXml = `<font>${st.bold ? "<b/>" : ""}${st.italic ? "<i/>" : ""}<sz val="11"/>${
        fg ? `<color rgb="${fg}"/>` : ""
      }<name val="Calibri"/></font>`;
      const fillXml = bg
        ? `<fill><patternFill patternType="solid"><fgColor rgb="${bg}"/><bgColor indexed="64"/></patternFill></fill>`
        : fills[0];
      let numFmtId = 0;
      if (st.numFmt) {
        if (!fmtMap.has(st.numFmt)) fmtMap.set(st.numFmt, 164 + fmtMap.size);
        numFmtId = fmtMap.get(st.numFmt);
      }
      const fontId = intern(fonts, fontMap, fontXml);
      const fillId = intern(fills, fillMap, fillXml);
      const align = st.align
        ? `<alignment horizontal="${st.align}" vertical="center"/>`
        : "";
      const xfXml = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${
        align ? ' applyAlignment="1">' + align + "</xf>" : "/>"
      }`;
      return intern(xfs, xfMap, xfXml);
    }

    function toXml() {
      const fmts = [...fmtMap.entries()]
        .map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xmlEscape(code)}"/>`)
        .join("");
      return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        (fmtMap.size ? `<numFmts count="${fmtMap.size}">${fmts}</numFmts>` : "") +
        `<fonts count="${fonts.length}">${fonts.join("")}</fonts>` +
        `<fills count="${fills.length}">${fills.join("")}</fills>` +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs>` +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        "</styleSheet>"
      );
    }

    return { styleId, toXml };
  }

  /**
   * model = { sheetName, colWidths: [chars], freezeRows, rows: [[cell...]] }
   * cell  = null | { v: string | number | null, style: { bg, color, bold, italic, numFmt, align } }
   * Returns the .xlsx file as a Uint8Array.
   */
  function buildXlsx(model) {
    const styles = createXlsxStyles();
    const enc = new TextEncoder();

    const sheetRows = model.rows
      .map((cells, r) => {
        const cellsXml = cells
          .map((cell, c) => {
            if (!cell) return "";
            const ref = `${xlsxColumnName(c)}${r + 1}`;
            const s = styles.styleId(cell.style);
            const sAttr = s ? ` s="${s}"` : "";
            if (typeof cell.v === "number" && Number.isFinite(cell.v)) {
              return `<c r="${ref}"${sAttr}><v>${cell.v}</v></c>`;
            }
            if (cell.v == null || cell.v === "") return `<c r="${ref}"${sAttr}/>`;
            return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(cell.v)}</t></is></c>`;
          })
          .join("");
        return `<row r="${r + 1}">${cellsXml}</row>`;
      })
      .join("");

    const cols = (model.colWidths || [])
      .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
      .join("");
    const freeze = model.freezeRows
      ? `<pane ySplit="${model.freezeRows}" topLeftCell="A${model.freezeRows + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`
      : "";

    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<sheetViews><sheetView workbookViewId="0">${freeze}</sheetView></sheetViews>` +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      (cols ? `<cols>${cols}</cols>` : "") +
      `<sheetData>${sheetRows}</sheetData></worksheet>`;

    const sheetName = String(model.sheetName || "Table").replace(/[\[\]:*?/\\]/g, " ").slice(0, 31) || "Table";
    const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const files = [
      {
        name: "[Content_Types].xml",
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          "</Types>"
      },
      {
        name: "_rels/.rels",
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
          "</Relationships>"
      },
      {
        name: "xl/workbook.xml",
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_REL}">` +
          `<sheets><sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        text:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          `<Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="${NS_REL}/styles" Target="styles.xml"/>` +
          "</Relationships>"
      },
      { name: "xl/worksheets/sheet1.xml", text: sheetXml },
      { name: "xl/styles.xml", text: styles.toXml() } // last: sheet building registered every style first
    ].map((f) => ({ name: f.name, data: enc.encode(f.text) }));

    return zipStore(files);
  }

  const template = document.createElement("template");
  template.innerHTML = `
    <link id="tabulator-css" rel="stylesheet" href="${TABULATOR_CSS_URL}" />
    <style>
      :host {
        display: block;
        width: 100%;
        height: 100%;
        --tbl-font-family: "72", "Segoe UI", Arial, sans-serif;
        --tbl-font-size: 13px;
        --tbl-header-bg: #eff2f5;
        --tbl-header-color: #1d2d3e;
        --tbl-border-color: #d9dee4;
        --tbl-pad-y: 8px;
        --tbl-pad-x: 10px;
        --tbl-line-h: 20px;
        --tbl-row-min-h: 36px;
        --tbl-stripe-bg: #e9eff5;
        --tbl-hover-bg: #dceafb;
        font-family: var(--tbl-font-family);
        color: #1d2d3e;
        box-sizing: border-box;
      }

      .widget-shell {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        background: #ffffff;
        border: 1px solid var(--tbl-border-color);
        border-radius: 6px;
        overflow: hidden;
        box-sizing: border-box;
      }

      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 12px;
        background: #f5f7f9;
        border-bottom: 1px solid var(--tbl-border-color);
      }

      .toolbar.hidden {
        display: none;
      }

      .toolbar-right {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .search-input {
        flex: 1;
        max-width: 340px;
        padding: 6px 10px;
        border: 1px solid #bcc5ce;
        border-radius: 4px;
        font-family: var(--tbl-font-family);
        font-size: 13px;
        outline: none;
      }

      .search-input.hidden {
        display: none;
      }

      .search-input:focus {
        border-color: #0a6ed1;
        box-shadow: 0 0 0 2px rgba(10, 110, 209, 0.15);
      }

      .export-btn {
        padding: 5px 10px;
        border: 1px solid #bcc5ce;
        border-radius: 4px;
        background: #ffffff;
        color: #1d2d3e;
        font-family: var(--tbl-font-family);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }

      .export-btn:hover {
        background: #ebf3fb;
        border-color: #0a6ed1;
        color: #0a6ed1;
      }

      .tree-arrow {
        display: inline-block;
        width: 14px;
        cursor: pointer;
        color: #5b738b;
        user-select: none;
      }

      .export-btn.hidden {
        display: none;
      }

      .row-count {
        font-size: 12px;
        color: #556b82;
        white-space: nowrap;
      }

      #table-container {
        flex: 1;
        min-height: 160px;
        width: 100%;
      }

      .empty-state {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100%;
        padding: 24px;
        text-align: center;
        color: #556b82;
        font-size: 14px;
      }

      /* Base Tabulator font & border hook (Tabulator adds .tabulator directly onto #table-container!) */
      #table-container.tabulator {
        font-family: var(--tbl-font-family);
        border: none;
      }

      /* Row striping: tabulator_simple leaves even rows white by default */
      #table-container.tabulator .tabulator-row {
        font-family: var(--tbl-font-family);
        font-size: var(--tbl-font-size);
        line-height: var(--tbl-line-h);
        min-height: var(--tbl-row-min-h);
        background-color: #ffffff;
        border-bottom: 1px solid var(--tbl-border-color);
      }

      #table-container.tabulator:not(.no-stripes) .tabulator-row.tabulator-row-even {
        background-color: var(--tbl-stripe-bg) !important;
      }

      #table-container.tabulator.no-stripes .tabulator-row.tabulator-row-even {
        background-color: #ffffff !important;
      }

      #table-container.tabulator .tabulator-row.tabulator-selectable:hover {
        background-color: var(--tbl-hover-bg) !important;
      }

      /* Cell sizing & alignment — transparent lets row striping show through; frozen inherits row bg */
      #table-container.tabulator .tabulator-row .tabulator-cell {
        padding: var(--tbl-pad-y) var(--tbl-pad-x);
        line-height: var(--tbl-line-h);
        box-sizing: border-box;
        vertical-align: middle;
        border-right: 1px solid var(--tbl-border-color);
        position: relative;
        background-color: transparent;
      }

      #table-container.tabulator .tabulator-row .tabulator-cell.tabulator-frozen {
        background-color: inherit;
      }

      /* Border modes */
      #table-container.tabulator.border-horizontal .tabulator-row .tabulator-cell,
      #table-container.tabulator.border-horizontal .tabulator-header .tabulator-col {
        border-right: none;
      }

      #table-container.tabulator.border-none .tabulator-row,
      #table-container.tabulator.border-none .tabulator-row .tabulator-cell,
      #table-container.tabulator.border-none .tabulator-header .tabulator-col {
        border-right: none;
        border-bottom: none;
      }

      /* Text wrapping toggle */
      #table-container.tabulator.wrap-text .tabulator-row .tabulator-cell {
        white-space: normal;
        word-break: break-word;
      }

      #table-container.tabulator:not(.wrap-text) .tabulator-row .tabulator-cell {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* Header & filter styling */
      #table-container.tabulator .tabulator-header {
        background-color: var(--tbl-header-bg);
        color: var(--tbl-header-color);
        border-bottom: 2px solid var(--tbl-border-color);
        font-weight: 600;
        font-size: calc(var(--tbl-font-size) - 1px);
      }

      #table-container.tabulator .tabulator-header .tabulator-col {
        background-color: var(--tbl-header-bg);
        color: var(--tbl-header-color);
        border-right: 1px solid var(--tbl-border-color);
      }

      #table-container.tabulator .tabulator-header .tabulator-col .tabulator-col-content {
        padding: var(--tbl-pad-y) var(--tbl-pad-x);
        box-sizing: border-box;
      }

      #table-container.tabulator .tabulator-header .tabulator-header-filter input {
        padding: 4px 6px;
        border: 1px solid #cbd3dc;
        border-radius: 3px;
        font-family: var(--tbl-font-family);
        font-size: 12px;
        box-sizing: border-box;
      }

      /* Totals / Summary rows (topCalc & bottomCalc) */
      #table-container.tabulator .tabulator-row.tabulator-calcs {
        background-color: #e8edf3 !important;
        font-weight: 700;
        color: #1d2d3e;
        border-top: 2px solid #9aa8b8;
        border-bottom: 2px solid #9aa8b8;
      }

      #table-container.tabulator .tabulator-footer {
        background-color: #f5f7f9;
        border-top: 1px solid var(--tbl-border-color);
        font-family: var(--tbl-font-family);
        font-size: 12px;
      }

      #table-container.tabulator .tabulator-footer .tabulator-calcs-holder {
        border-top: none;
        background-color: #e8edf3;
      }

      /* Stage 2 & 3 inner cell layout (in-cell bars, icons, variance badges) */
      .cell-bar-wrap {
        position: relative;
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        min-height: var(--tbl-line-h);
      }

      .cell-bar-track {
        position: absolute;
        inset: -2px -4px;
        border-radius: 3px;
        overflow: hidden;
        pointer-events: none;
        z-index: 0;
      }

      .cell-bar-fill {
        position: absolute;
        top: 0;
        bottom: 0;
        opacity: 0.22;
        border-radius: 2px;
      }

      .cell-bar-zero {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 1px;
        background: rgba(29, 45, 62, 0.35);
      }

      .cell-fg {
        position: relative;
        z-index: 1;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        max-width: 100%;
      }

      .cell-fg.stacked {
        flex-direction: column;
        align-items: flex-end;
        gap: 1px;
        line-height: 1.25;
      }

      .rule-icon {
        font-size: 0.85em;
        line-height: 1;
      }

      .var-badge {
        font-size: 0.82em;
        font-weight: 600;
        white-space: nowrap;
        padding: 1px 5px;
        border-radius: 3px;
      }

      .var-badge.pos {
        color: #107e3e;
        background: rgba(16, 126, 62, 0.1);
      }

      .var-badge.neg {
        color: #bb0000;
        background: rgba(187, 0, 0, 0.1);
      }

      .var-badge.neu {
        color: #556b82;
        background: rgba(85, 107, 130, 0.1);
      }
    </style>

    <div class="widget-shell">
      <div class="toolbar" id="toolbar">
        <input
          type="search"
          id="search-input"
          class="search-input"
          placeholder="Search all columns..."
          aria-label="Search table"
        />
        <div class="toolbar-right">
          <span class="row-count" id="row-count">0 rows</span>
          <button type="button" id="expand-all-btn" class="export-btn hidden" title="Open every parent row">
            Expand all
          </button>
          <button type="button" id="collapse-all-btn" class="export-btn hidden" title="Close every parent row">
            Collapse all
          </button>
          <button type="button" id="export-xlsx-btn" class="export-btn" title="Download table as Excel, keeping colors">
            Export Excel
          </button>
          <button type="button" id="export-btn" class="export-btn" title="Download table as CSV">
            Export CSV
          </button>
        </div>
      </div>
      <div id="table-container">
        <div class="empty-state">Bind dimensions and measures to display your table.</div>
      </div>
    </div>
  `;

  let tabulatorLoadPromise = null;
  function ensureTabulatorLoaded() {
    if (window.Tabulator) {
      return Promise.resolve(window.Tabulator);
    }
    if (!tabulatorLoadPromise) {
      tabulatorLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = TABULATOR_JS_URL;
        script.async = true;
        script.onload = () => resolve(window.Tabulator);
        script.onerror = () => reject(new Error("Failed to load Tabulator from the vendor folder."));
        document.head.appendChild(script);
      });
    }
    return tabulatorLoadPromise;
  }

  class SacCustomTable extends HTMLElement {
    constructor() {
      super();
      this._shadowRoot = this.attachShadow({ mode: "open" });
      this._shadowRoot.appendChild(template.content.cloneNode(true));

      this._toolbar = this._shadowRoot.getElementById("toolbar");
      this._searchInput = this._shadowRoot.getElementById("search-input");
      this._exportBtn = this._shadowRoot.getElementById("export-btn");
      this._exportXlsxBtn = this._shadowRoot.getElementById("export-xlsx-btn");
      this._expandAllBtn = this._shadowRoot.getElementById("expand-all-btn");
      this._collapseAllBtn = this._shadowRoot.getElementById("collapse-all-btn");
      this._rowCount = this._shadowRoot.getElementById("row-count");
      this._container = this._shadowRoot.getElementById("table-container");
      this._cssLink = this._shadowRoot.getElementById("tabulator-css");
      this._stylesReadyPromise = null;

      this._table = null;
      this._columnFields = [];
      this._colMeta = {};
      this._grouping = null; // set while row groups are on: { detailRows, rebuild, activeCount }
      this._notices = []; // plain-English setup problems (shown next to the row count)
      this._props = {
        pageSize: 10,
        showSearch: true,
        showExport: true,
        stripedRows: true,
        totalsPosition: "none",
        tableStyle: "{}",
        columnConfig: "{}",
        tableRules: "[]",
        rowGroups: "{}",
        sortLevels: "[]",
        columnList: "[]",
        columnValues: "{}"
      };

      this._searchInput.addEventListener("input", () => this._applySearch());
      this._exportBtn.addEventListener("click", () => this.triggerExportCsv());
      this._exportXlsxBtn.addEventListener("click", () => this.triggerExportXlsx());
      this._expandAllBtn.addEventListener("click", () => this._setAllTreeNodes(true));
      this._collapseAllBtn.addEventListener("click", () => this._setAllTreeNodes(false));
    }

    onCustomWidgetBeforeUpdate(changedProperties) {
      this._props = { ...this._props, ...changedProperties };
    }

    onCustomWidgetAfterUpdate(changedProperties) {
      const prevStyle = this._lastTableStyle || DEFAULT_TABLE_STYLE;
      const nextStyle = this._getTableStyle();
      this._applyToolbarAndStyles(nextStyle);

      const bindingChanged = "myDataBinding" in changedProperties;
      const configChanged =
        "columnConfig" in changedProperties ||
        "tableRules" in changedProperties ||
        "rowGroups" in changedProperties ||
        "sortLevels" in changedProperties;
      const totalsChanged = "totalsPosition" in changedProperties;
      const negativeStyleChanged =
        "tableStyle" in changedProperties &&
        prevStyle.negativeStyle !== nextStyle.negativeStyle;
      const pageSizeChanged = "pageSize" in changedProperties;

      this._lastTableStyle = nextStyle;

      if (bindingChanged || configChanged || totalsChanged || negativeStyleChanged || !this._table) {
        this._renderTable();
      } else if (pageSizeChanged) {
        const pageSize = Math.max(1, Number(this._props.pageSize) || 10);
        this._table.setPageSize(pageSize);
      } else if ("tableStyle" in changedProperties) {
        // Redraw in-place so density/font/wrap changes adjust row heights without losing sorts/filters.
        this._table.redraw(true);
      }
    }

    onCustomWidgetResize() {
      if (this._table) {
        this._table.redraw(true);
      }
    }

    triggerExportCsv() {
      if (this._table) {
        this._table.download("csv", "sac-custom-table-export.csv");
      }
    }

    triggerExportXlsx() {
      if (!this._table) return;
      const bytes = this.buildXlsxBytes();
      const blob = new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "sac-custom-table-export.xlsx";
      this._shadowRoot.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    /**
     * Build the .xlsx for what's on screen: every row that passes the search (not just the
     * current page), in the current column order, with each cell's final colors, bold/italic,
     * icon and number format. Real numbers stay numbers so Excel can still calculate on them.
     * Not carried over: in-cell bars, variance badges, compact K/M/B (full numbers are exported).
     */
    buildXlsxBytes() {
      const style = this._lastTableStyle || this._getTableStyle();
      const negStyle = style.negativeStyle;
      const fields = this._table
        .getColumns()
        .map((c) => c.getField())
        .filter((f) => this._colMeta[f]);
      // A tree exports every row (closed parents included): Excel has no collapsed view here.
      const data =
        this._grouping && this._grouping.nodes
          ? this._grouping.nodes.map((node) => node.row)
          : this._table.getData("active");

      // Header row
      const headerBg = style.headerBg || DEFAULT_TABLE_STYLE.headerBg;
      const headerColor = style.headerColor || DEFAULT_TABLE_STYLE.headerColor;
      const rows = [
        fields.map((f) => ({
          v: this._colMeta[f].title,
          style: {
            bg: headerBg,
            color: headerColor,
            bold: true,
            align: this._colMeta[f].kind === "measure" ? "right" : "left"
          }
        }))
      ];

      // For "SAC" formatted measures we don't know the decimals, so pick 0 or 2 from the data itself.
      const sacDecimals = {};
      fields.forEach((f) => {
        if (this._colMeta[f].kind !== "measure") return;
        // rows with their own format (e.g. a calculated "margin %" row) don't vote on the decimals
        sacDecimals[f] = data.every((d) => d._format || d[f] == null || Number.isInteger(d[f]))
          ? 0
          : 2;
      });

      data.forEach((rowData) => {
        const synthetic = Boolean(rowData._rowType);
        const rowStyle = synthetic ? rowData._style || {} : null;
        const rowBase = rowStyle
          ? {
              bg: rowStyle.bg || null,
              color: rowStyle.color || (rowStyle.bg ? getContrastText(rowStyle.bg) : null),
              bold: rowStyle.bold !== false,
              italic: Boolean(rowStyle.italic)
            }
          : {};

        rows.push(
          fields.map((f) => {
            const meta = this._colMeta[f];
            if (meta.kind === "measure") {
              const cellState = this._computeMeasureCell(f, meta, rowData);
              const st = cellState.style;
              const numFmt = excelFormatCode(
                cellState.fmtCfg,
                negStyle,
                st.icon,
                sacDecimals[f]
              );
              return {
                v: typeof rowData[f] === "number" ? rowData[f] : null,
                style: {
                  bg: st.bg || rowBase.bg,
                  color: st.color || rowBase.color,
                  bold: st.bold || rowBase.bold,
                  italic: st.italic || rowBase.italic,
                  numFmt,
                  align: meta.align === "left" ? "left" : meta.align === "center" ? "center" : "right"
                }
              };
            }
            const cellState = this._computeDimCell(f, meta, rowData);
            const st = cellState.style;
            return {
              v: (st.icon ? `${st.icon} ` : "") + String(rowData[f] ?? ""),
              style: {
                bg: st.bg || rowBase.bg,
                color: st.color || rowBase.color,
                bold: st.bold || rowBase.bold,
                italic: st.italic || rowBase.italic,
                align: meta.align === "right" ? "right" : meta.align === "center" ? "center" : "left"
              }
            };
          })
        );
      });

      // Grand totals row, only when the table itself shows one. Detail rows only, so
      // subtotals and calculated rows are never double counted.
      const totalsPos = ["top", "bottom", "both"].includes(this._props.totalsPosition)
        ? this._props.totalsPosition
        : "none";
      if (totalsPos !== "none") {
        const detail = data.filter((d) => !d._rowType);
        const totalStyle = { bg: "#e7ecf1", bold: true };
        const totalRow = fields.map((f, i) => {
          const meta = this._colMeta[f];
          if (meta.kind !== "measure") {
            return { v: i === 0 ? "Total" : "", style: totalStyle };
          }
          const agg = meta.colCfg.agg || "sum";
          const value = aggregateValues(detail.map((d) => d[f]), agg);
          const fmtCfg =
            meta.colCfg.format && meta.colCfg.format.type !== "sac"
              ? meta.colCfg.format
              : { type: "number", decimals: agg === "avg" ? 1 : 0 };
          return {
            v: value,
            style: {
              ...totalStyle,
              numFmt: excelFormatCode(fmtCfg, negStyle, null, 0),
              align: "right"
            }
          };
        });
        if (totalsPos === "top" || totalsPos === "both") rows.splice(1, 0, totalRow);
        if (totalsPos === "bottom" || totalsPos === "both") rows.push(totalRow);
      }

      const colWidths = fields.map((f) => {
        const meta = this._colMeta[f];
        if (meta.colCfg.width) return Math.max(8, Math.min(60, Math.round(Number(meta.colCfg.width) / 7)));
        return meta.kind === "measure" ? 16 : 22;
      });

      return buildXlsx({ sheetName: "Table", colWidths, freezeRows: 1, rows });
    }

    _getTableStyle() {
      const parsed = safeJsonParse(this._props.tableStyle, {}, "tableStyle");
      return { ...DEFAULT_TABLE_STYLE, ...parsed };
    }

    _parseColumnConfig() {
      return safeJsonParse(this._props.columnConfig, {}, "columnConfig");
    }

    _applyToolbarAndStyles(style) {
      const showSearch = this._props.showSearch !== false;
      const showExport = this._props.showExport !== false;

      this._toolbar.classList.toggle("hidden", !showSearch && !showExport);
      this._searchInput.classList.toggle("hidden", !showSearch);
      this._exportBtn.classList.toggle("hidden", !showExport);
      this._exportXlsxBtn.classList.toggle("hidden", !showExport);

      this._container.classList.toggle("no-stripes", this._props.stripedRows === false);
      this._container.classList.toggle("wrap-text", Boolean(style.wrapText));

      this._container.classList.remove("border-all", "border-horizontal", "border-none");
      const borderMode = ["all", "horizontal", "none"].includes(style.borderStyle)
        ? style.borderStyle
        : "all";
      this._container.classList.add(`border-${borderMode}`);

      const d = DENSITY_MAP[style.density] || DENSITY_MAP.normal;
      const fontSize = Math.max(10, Math.min(20, Number(style.fontSize) || 13));

      this.style.setProperty("--tbl-font-family", style.fontFamily || DEFAULT_TABLE_STYLE.fontFamily);
      this.style.setProperty("--tbl-font-size", `${fontSize}px`);
      this.style.setProperty("--tbl-header-bg", style.headerBg || DEFAULT_TABLE_STYLE.headerBg);
      this.style.setProperty("--tbl-header-color", style.headerColor || DEFAULT_TABLE_STYLE.headerColor);
      this.style.setProperty("--tbl-border-color", style.borderColor || DEFAULT_TABLE_STYLE.borderColor);
      this.style.setProperty("--tbl-pad-y", d.padY);
      this.style.setProperty("--tbl-pad-x", d.padX);
      this.style.setProperty("--tbl-line-h", d.lineH);
      this.style.setProperty("--tbl-row-min-h", d.minH);
    }

    _computeMeasureStats(rows, measFeedKeys) {
      const stats = {};
      measFeedKeys.forEach((key) => {
        let min = Infinity;
        let max = -Infinity;
        let absMax = 0;

        rows.forEach((row) => {
          const val = row[key];
          if (typeof val === "number" && Number.isFinite(val)) {
            if (val < min) min = val;
            if (val > max) max = val;
            const abs = Math.abs(val);
            if (abs > absMax) absMax = abs;
          }
        });

        stats[key] =
          min === Infinity ? { min: 0, max: 0, absMax: 0 } : { min, max, absMax };
      });
      return stats;
    }

    /**
     * Everything that decides how one MEASURE cell looks, before it's drawn (so the screen
     * and the Excel export always agree). `meta` is this column's entry in this._colMeta.
     * Subtotal / calculated rows skip color scales and bars (their totals aren't comparable
     * with detail rows) but still get number formats, rules and the row's own format override.
     */
    _computeMeasureCell(field, meta, rowData) {
      const synthetic = Boolean(rowData._rowType);
      const rawValue = rowData[field];
      const fmtCfg = rowData._format || meta.colCfg.format;
      const text = formatNumberValue(
        rawValue,
        fmtCfg,
        meta.tableStyle.negativeStyle,
        rowData[`${field}__formatted`]
      );
      const style = this._resolveCellStyle(rawValue, meta.colCfg, meta.stats, synthetic);
      mergeTableRule(style, findTableRule(meta.tableRules, rowData, field));
      return { rawValue, text, fmtCfg, style, synthetic };
    }

    /** Same idea for DIMENSION cells. */
    _computeDimCell(field, meta, rowData) {
      const colCfg = meta.colCfg;
      const style = {
        bg: null,
        color: colCfg.color || null,
        bold: Boolean(colCfg.bold),
        italic: Boolean(colCfg.italic),
        icon: null
      };
      mergeTableRule(style, findTableRule(meta.tableRules, rowData, field));
      return { text: rowData[field], style };
    }

    /** Styles whole subtotal / calculated rows (shading, bold). Cell colors still win over this. */
    _formatSyntheticRow(row) {
      const el = row.getElement();
      ["background-color", "color", "font-weight", "font-style"].forEach((p) =>
        el.style.removeProperty(p)
      );
      const data = row.getData();
      if (!data._rowType) return;
      const s = data._style || {};
      if (s.bg) el.style.setProperty("background-color", s.bg, "important");
      const color = s.color || (s.bg ? getContrastText(s.bg) : "");
      if (color) el.style.setProperty("color", color);
      if (s.bold !== false) el.style.setProperty("font-weight", "700");
      if (s.italic) el.style.setProperty("font-style", "italic");
    }

    _resolveCellStyle(rawValue, colCfg, stats, skipScale) {
      const result = { bg: null, color: null, bold: false, italic: false, icon: null };

      // Base column font overrides
      if (colCfg.bold) result.bold = true;
      if (colCfg.italic) result.italic = true;
      if (colCfg.color) result.color = colCfg.color;

      if (rawValue == null || !Number.isFinite(Number(rawValue))) return result;
      const num = Number(rawValue);

      // Continuous color scale (full dataset min/max)
      if (
        !skipScale &&
        colCfg.colorScale &&
        colCfg.colorScale.minColor &&
        colCfg.colorScale.maxColor
      ) {
        const span = stats.max - stats.min;
        const t = span > 0 ? (num - stats.min) / span : 0.5;
        let bg = "";
        if (colCfg.colorScale.midColor) {
          bg =
            t < 0.5
              ? interpolateColor(colCfg.colorScale.minColor, colCfg.colorScale.midColor, t * 2)
              : interpolateColor(
                  colCfg.colorScale.midColor,
                  colCfg.colorScale.maxColor,
                  (t - 0.5) * 2
                );
        } else {
          bg = interpolateColor(colCfg.colorScale.minColor, colCfg.colorScale.maxColor, t);
        }
        result.bg = bg;
        result.color = getContrastText(bg);
      }

      // Threshold rules (first match wins, like SQL CASE WHEN)
      if (Array.isArray(colCfg.rules)) {
        for (let i = 0; i < colCfg.rules.length; i++) {
          const rule = colCfg.rules[i];
          if (evaluateRule(num, rule)) {
            if (rule.bg) result.bg = rule.bg;
            if (rule.color) result.color = rule.color;
            if (rule.bold != null) result.bold = Boolean(rule.bold);
            if (rule.icon) result.icon = rule.icon;
            break;
          }
        }
      }

      return result;
    }

    _buildVarianceHtml(rawValue, rowData, varianceCfg, fmtCfg, globalNegStyle, idToField) {
      if (!varianceCfg || !varianceCfg.compareTo) return "";
      const refField = idToField[varianceCfg.compareTo] || varianceCfg.compareTo;
      const planVal = rowData[refField];

      if (
        rawValue == null ||
        planVal == null ||
        !Number.isFinite(Number(rawValue)) ||
        !Number.isFinite(Number(planVal))
      ) {
        return "";
      }

      const actual = Number(rawValue);
      const plan = Number(planVal);
      const delta = actual - plan;
      const pct = plan !== 0 ? (delta / Math.abs(plan)) * 100 : null;

      const invert = Boolean(varianceCfg.invert);
      const isGood = invert ? delta < 0 : delta > 0;
      const isBad = invert ? delta > 0 : delta < 0;
      const tone = isGood ? "pos" : isBad ? "neg" : "neu";
      const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "•";
      const sign = delta > 0 ? "+" : "";

      const mode = varianceCfg.mode || "pct"; // "pct" | "delta" | "both"
      const parts = [];

      if (mode === "delta" || mode === "both") {
        const deltaFmt = {
          ...(fmtCfg || {}),
          type: (fmtCfg && fmtCfg.type) || "number",
          compact: fmtCfg && fmtCfg.compact !== undefined ? fmtCfg.compact : true
        };
        const formattedDelta = formatNumberValue(delta, deltaFmt, globalNegStyle);
        parts.push(`${delta > 0 ? "+" : ""}${formattedDelta}`);
      }

      if ((mode === "pct" || mode === "both") && pct != null) {
        parts.push(`${sign}${pct.toFixed(1)}%`);
      }

      if (!parts.length) return "";
      return `<span class="var-badge ${tone}">${escapeHtml(parts.join(" "))} ${arrow}</span>`;
    }

    /**
     * Unified 3-stage measure formatter pipeline:
     *   Stage 1: Format numeric value (currency, decimals, compact K/M/B, parens)
     *   Stage 2: Apply conditional formatting (color scale, threshold rules, icon)
     *   Stage 3: Render visual overlays (in-cell bar chart, Actual vs. Plan variance)
     */
    _buildMeasureFormatter(field, meta, idToField) {
      const { colCfg, tableStyle } = meta;
      return (cell) => {
        const rowData = cell.getRow().getData();
        const el = cell.getElement();

        // Reset inline cell styles before re-evaluating (important for virtual redraws)
        el.style.backgroundColor = "";
        el.style.color = "";
        el.style.fontWeight = "";
        el.style.fontStyle = "";

        // Stages 1 + 2: number format, then column styling with table-wide rules layered on top
        const {
          rawValue,
          text: formattedText,
          style: cond,
          synthetic
        } = this._computeMeasureCell(field, meta, rowData);
        if (cond.bg) el.style.backgroundColor = cond.bg;
        if (cond.color) el.style.color = cond.color;
        if (cond.bold) el.style.fontWeight = "700";
        if (cond.italic) el.style.fontStyle = "italic";

        const iconHtml = cond.icon
          ? `<span class="rule-icon">${escapeHtml(cond.icon)}</span>`
          : "";

        // Stage 3: Variance badge & in-cell bar chart (calculated rows are formulas, so no variance;
        // subtotal/calculated rows also skip bars since their totals dwarf the detail rows)
        const varHtml =
          rowData._rowType === "calc"
            ? ""
            : this._buildVarianceHtml(
                rawValue,
                rowData,
                colCfg.variance,
                colCfg.format,
                tableStyle.negativeStyle,
                idToField
              );

        const fgClass =
          colCfg.variance && colCfg.variance.display === "stacked"
            ? "cell-fg stacked"
            : "cell-fg";
        const contentHtml = `<span class="${fgClass}"><span>${iconHtml}${
          iconHtml ? " " : ""
        }${escapeHtml(formattedText)}</span>${varHtml}</span>`;

        if (
          !synthetic &&
          colCfg.bar &&
          colCfg.bar.enabled &&
          rawValue != null &&
          Number.isFinite(Number(rawValue))
        ) {
          const stats = meta.stats;
          const val = Number(rawValue);
          const barCfg = colCfg.bar;
          const explicitMax = Number(barCfg.max);
          const hasNeg = stats.min < 0;

          let fillStyle = "";
          let zeroLineHtml = "";

          if (hasNeg) {
            const bound = explicitMax > 0 ? explicitMax : stats.absMax || 1;
            const halfPct = Math.min(50, (Math.abs(val) / bound) * 50);
            const color = val < 0 ? barCfg.negativeColor || "#bb0000" : barCfg.color || "#0a6ed1";
            fillStyle =
              val < 0
                ? `right:50%;width:${halfPct.toFixed(1)}%;background:${color};`
                : `left:50%;width:${halfPct.toFixed(1)}%;background:${color};`;
            zeroLineHtml = `<span class="cell-bar-zero" style="left:50%;"></span>`;
          } else {
            const maxVal = explicitMax > 0 ? explicitMax : stats.max || 1;
            const pct = Math.max(0, Math.min(100, (val / maxVal) * 100));
            const color = barCfg.color || "#0a6ed1";
            fillStyle = `left:0;width:${pct.toFixed(1)}%;background:${color};`;
          }

          return `<div class="cell-bar-wrap"><div class="cell-bar-track">${zeroLineHtml}<div class="cell-bar-fill" style="${fillStyle}"></div></div>${contentHtml}</div>`;
        }

        if (cond.icon || varHtml) {
          return contentHtml;
        }
        return escapeHtml(formattedText);
      };
    }

    _transformData(binding) {
      const metadata = binding.metadata || {};
      const feeds = metadata.feeds || {};
      const dimFeedKeys = (feeds.dimensions && feeds.dimensions.values) || [];
      const measFeedKeys = (feeds.measures && feeds.measures.values) || [];

      const dimMeta = metadata.dimensions || {};
      const measMeta = metadata.mainStructureMembers || {};
      const columnConfig = this._parseColumnConfig();
      const tableStyle = this._getTableStyle();

      const totalsPos = ["top", "bottom", "both"].includes(this._props.totalsPosition)
        ? this._props.totalsPosition
        : "none";
      const showTopCalc = totalsPos === "top" || totalsPos === "both";
      const showBottomCalc = totalsPos === "bottom" || totalsPos === "both";

      // Map stable SAC IDs -> feed keys (e.g., "TARGET" -> "measures_1")
      const idToField = {};
      dimFeedKeys.forEach((key) => {
        const info = dimMeta[key] || {};
        if (info.id) idToField[info.id] = key;
      });
      measFeedKeys.forEach((key) => {
        const info = measMeta[key] || {};
        if (info.id) idToField[info.id] = key;
      });

      // 1. Flatten rows first so dataset-wide stats cover ALL rows.
      const rows = (binding.data || []).map((srcRow, index) => {
        const flat = { _rowId: index };

        dimFeedKeys.forEach((key) => {
          const cell = srcRow[key];
          flat[key] = cell ? cell.label ?? cell.id ?? "" : "";
        });

        measFeedKeys.forEach((key) => {
          const cell = srcRow[key];
          flat[key] = cell && typeof cell.raw === "number" ? cell.raw : null;
          flat[`${key}__formatted`] =
            cell && cell.formatted != null ? cell.formatted : null;
        });

        return flat;
      });

      // Color-scale / bar stats come from the real detail rows only (never subtotals)
      const measureStats = this._computeMeasureStats(rows, measFeedKeys);
      const columns = [];
      const colMeta = {};

      // Table-wide conditional rules (dimensions use text checks, measures use number checks)
      const fieldKinds = {};
      dimFeedKeys.forEach((key) => (fieldKinds[key] = "text"));
      measFeedKeys.forEach((key) => (fieldKinds[key] = "number"));
      const tableRules = compileTableRules(
        safeJsonParseArray(this._props.tableRules, [], "tableRules"),
        idToField,
        fieldKinds
      );

      // Row groups: subtotal rows per group + calculated rows (see compileRowGroups)
      const groupingCfg = compileRowGroups(
        safeJsonParse(this._props.rowGroups, {}, "rowGroups"),
        idToField,
        dimFeedKeys
      );
      const notices = [...groupingCfg.notices];
      const sortCfg = compileSortLevels(
        safeJsonParseArray(this._props.sortLevels, [], "sortLevels"),
        idToField,
        fieldKinds,
        groupingCfg.enabled ? groupingCfg.groupKey : null,
        groupingCfg.enabled ? [groupingCfg.groupKey, ...groupingCfg.subLevelKeys] : null
      );
      notices.push(...sortCfg.notices);
      const aggByKey = {};
      measFeedKeys.forEach((key) => {
        const info = measMeta[key] || {};
        const cfg = (info.id && columnConfig[info.id]) || columnConfig[key] || {};
        aggByKey[key] = cfg.agg || "sum";
      });

      let displayRows = rows;
      let grouping = null;
      if (!groupingCfg.enabled) {
        // No grouping: every level sorts the detail rows. (Header clicks still re-sort afterwards.)
        const cmp = makeSortComparator(sortCfg.rowLevels, (r, f) => r[f]);
        if (cmp) rows.sort(cmp);
      }
      if (groupingCfg.enabled) {
        const spec = {
          groupKey: groupingCfg.groupKey,
          dimKeys: dimFeedKeys,
          measKeys: measFeedKeys,
          aggByKey,
          detail: groupingCfg.detail,
          subtotalLabel: groupingCfg.subtotalLabel,
          subtotalStyle: groupingCfg.subtotalStyle,
          calcRows: groupingCfg.calcRows,
          rowSortLevels: sortCfg.rowLevels,
          groupSortLevels: sortCfg.groupLevels,
          subLevelKeys: groupingCfg.subLevelKeys,
          tree: groupingCfg.tree
        };
        const built = buildGroupedRows(rows, spec);
        displayRows = built.rows;
        built.notices.forEach((n) => {
          notices.push(n);
          console.warn(`[sac-custom-table] ${n}`);
        });
        // Which parent rows are open. Kept on the widget so it survives searches and re-renders;
        // reset when the grouping setup itself changes.
        const treeSig = JSON.stringify([groupingCfg.groupKey, groupingCfg.subLevelKeys, groupingCfg.startOpen]);
        if (!this._treeState || this._treeState.sig !== treeSig) {
          this._treeState = { sig: treeSig, open: new Map() };
        }
        const openMap = this._treeState.open;
        grouping = {
          detailRows: rows,
          tree: groupingCfg.tree,
          startOpen: groupingCfg.startOpen,
          nodes: built.nodes,
          activeRows: rows, // the detail rows behind the table right now (all of them, or the search matches)
          forceOpen: false, // true while a search is active, so matches aren't hidden in closed parents
          isOpen: (node) => (openMap.has(node.id) ? openMap.get(node.id) : node.depth < groupingCfg.startOpen),
          // The rows to show right now: closed parents hide everything beneath them
          visible: () => {
            if (!grouping.nodes) return displayRows;
            const openParents = new Set();
            const shown = [];
            grouping.nodes.forEach((node) => {
              if (node.parentId != null && !openParents.has(node.parentId)) return;
              shown.push(node.row);
              if (node.isParent) {
                const open = grouping.forceOpen || grouping.isOpen(node);
                node.row._open = open;
                if (open) openParents.add(node.id);
              }
            });
            return shown;
          },
          toggle: (id) => {
            const node = (grouping.nodes || []).find((x) => x.id === id);
            if (node) openMap.set(id, !grouping.isOpen(node));
          },
          setAll: (open) => (grouping.nodes || []).forEach((x) => x.isParent && openMap.set(x.id, open)),
          // Re-run with a filtered subset (search) so subtotals always match what's visible
          rebuild: (subset) => {
            grouping.activeRows = subset;
            const b = buildGroupedRows(subset, { ...spec, knownGroups: built.knownGroups });
            grouping.nodes = b.nodes;
            return grouping.tree ? grouping.visible() : b.rows;
          }
        };
        if (grouping.tree) displayRows = grouping.visible();
      }

      // 2. Dimension columns
      const levelKeysAll = groupingCfg.enabled ? [groupingCfg.groupKey, ...groupingCfg.subLevelKeys] : [];
      dimFeedKeys.forEach((key, idx) => {
        const info = dimMeta[key] || {};
        const colCfg = (info.id && columnConfig[info.id]) || columnConfig[key] || {};
        const align = colCfg.align || "left";
        const meta = {
          kind: "dimension",
          title: colCfg.title || info.description || info.label || key,
          colCfg,
          align,
          tableRules,
          tableStyle
        };
        colMeta[key] = meta;

        const colDef = {
          title: meta.title,
          field: key,
          sorter: "string",
          hozAlign: align,
          headerHozAlign: colCfg.headerAlign || align,
          headerFilter: "input",
          headerFilterPlaceholder: "Filter...",
          frozen: Boolean(colCfg.frozen)
        };

        if (colCfg.width) colDef.width = Number(colCfg.width);
        if (colCfg.minWidth) colDef.minWidth = Number(colCfg.minWidth);

        const isTreeLevel = Boolean(grouping && grouping.tree && levelKeysAll.includes(key));
        if (colCfg.bold || colCfg.italic || colCfg.color || tableRules.length || isTreeLevel) {
          colDef.formatter = (cell) => {
            const el = cell.getElement();
            const rowData = cell.getRow().getData();
            const { style: state } = this._computeDimCell(key, meta, rowData);

            el.style.backgroundColor = state.bg || "";
            el.style.color = state.color || "";
            el.style.fontWeight = state.bold ? "700" : "";
            el.style.fontStyle = state.italic ? "italic" : "";

            let text = escapeHtml(cell.getValue());
            if (state.icon) text = `<span class="rule-icon">${escapeHtml(state.icon)}</span> ${text}`;
            if (isTreeLevel && rowData._rowType === "subtotal" && rowData._levelKey === key) {
              const arrow = rowData._hasChildren ? (rowData._open ? "▾" : "▸") : "";
              return `<span class="tree-indent" style="padding-left:${(rowData._depth || 0) * 14}px"></span><span class="tree-arrow">${arrow}</span>${text}`;
            }
            return text;
          };
        }
        if (isTreeLevel) {
          colDef.cellClick = (_e, cell) => {
            const rowData = cell.getRow().getData();
            if (rowData._rowType === "subtotal" && rowData._levelKey === key && rowData._hasChildren) {
              this._toggleTreeNode(rowData._nodeId);
            }
          };
        }

        if (idx === 0) {
          if (showTopCalc) colDef.topCalc = () => "Total";
          if (showBottomCalc) colDef.bottomCalc = () => "Total";
        }

        columns.push(colDef);
      });

      // 3. Measure columns
      measFeedKeys.forEach((key) => {
        const info = measMeta[key] || {};
        const colCfg = (info.id && columnConfig[info.id]) || columnConfig[key] || {};
        const stats = measureStats[key] || { min: 0, max: 0, absMax: 0 };
        const align = colCfg.align || "right";

        const meta = {
          kind: "measure",
          title: colCfg.title || info.label || info.description || key,
          colCfg,
          align,
          stats,
          tableRules,
          tableStyle
        };
        colMeta[key] = meta;

        const colDef = {
          title: meta.title,
          field: key,
          sorter: "number",
          hozAlign: align,
          headerHozAlign: colCfg.headerAlign || align,
          frozen: Boolean(colCfg.frozen),
          formatter: this._buildMeasureFormatter(key, meta, idToField)
        };

        if (colCfg.width) colDef.width = Number(colCfg.width);
        if (colCfg.minWidth) colDef.minWidth = Number(colCfg.minWidth);

        // Totals aggregation (top / bottom / both)
        const agg = colCfg.agg || "sum";
        if (agg !== "none" && (showTopCalc || showBottomCalc)) {
          const calcFmt =
            colCfg.format && colCfg.format.type !== "sac"
              ? colCfg.format
              : { type: "number", decimals: agg === "avg" ? 1 : 0 };
          const fmtFn = (cell) =>
            escapeHtml(formatNumberValue(cell.getValue(), calcFmt, tableStyle.negativeStyle));
          // With row groups on, the table also holds subtotal / calculated rows. The grand total
          // must only read the real detail rows, or everything would be counted twice.
          // In a tree, closed parents hide their detail rows, so read them from the grouping itself.
          const calcFn = groupingCfg.enabled
            ? (values, data) =>
                grouping && grouping.tree
                  ? aggregateValues(grouping.activeRows.map((d) => d[key]), agg)
                  : aggregateValues(
                      Array.isArray(data)
                        ? data.filter((d) => !d._rowType).map((d) => d[key])
                        : values,
                      agg
                    )
            : agg;

          if (showTopCalc) {
            colDef.topCalc = calcFn;
            colDef.topCalcFormatter = fmtFn;
          }
          if (showBottomCalc) {
            colDef.bottomCalc = calcFn;
            colDef.bottomCalcFormatter = fmtFn;
          }
        }

        columns.push(colDef);
      });

      // Subtotals only make sense in the order we built them, so sorting and per-column header
      // filters are switched off while row groups are on (the toolbar search still works).
      if (groupingCfg.enabled) {
        columns.forEach((c) => {
          c.headerSort = false;
          delete c.headerFilter;
          delete c.headerFilterPlaceholder;
        });
      }

      return { columns, rows: displayRows, grouping, notices, colMeta };
    }

    _rowMatchesSearch(data, term) {
      return this._columnFields.some((field) => {
        const val = data[field];
        const formatted = data[`${field}__formatted`];
        return (
          String(val ?? "").toLowerCase().includes(term) ||
          String(formatted ?? "").toLowerCase().includes(term)
        );
      });
    }

    /** Open or close one parent row of the tree. */
    _toggleTreeNode(id) {
      const g = this._grouping;
      if (!g || !g.tree || !this._table) return;
      g.toggle(id);
      this._table.replaceData(g.visible());
      this._updateRowCount();
    }

    _setAllTreeNodes(open) {
      const g = this._grouping;
      if (!g || !g.tree || !this._table) return;
      g.setAll(open);
      this._table.replaceData(g.visible());
      this._updateRowCount();
    }

    _applySearch() {
      if (!this._table) return;
      const term = this._searchInput.value.trim().toLowerCase();

      if (this._grouping) {
        // Row groups: search the DETAIL rows, then rebuild so subtotals and calculated rows
        // always add up what's visible.
        const g = this._grouping;
        const subset = term
          ? g.detailRows.filter((row) => this._rowMatchesSearch(row, term))
          : g.detailRows;
        g.activeCount = subset.length;
        g.forceOpen = Boolean(term);
        this._table.replaceData(g.rebuild(subset));
        this._updateRowCount();
        return;
      }

      if (!term) {
        this._table.clearFilter(true);
      } else {
        this._table.setFilter((data) => this._rowMatchesSearch(data, term));
      }

      this._updateRowCount();
    }

    _updateRowCount() {
      const showTree = Boolean(this._grouping && this._grouping.tree);
      this._expandAllBtn.classList.toggle("hidden", !showTree);
      this._collapseAllBtn.classList.toggle("hidden", !showTree);
      let text;
      if (!this._table) {
        text = "0 rows";
      } else if (this._grouping) {
        const total = this._grouping.detailRows.length;
        const active = this._grouping.activeCount ?? total;
        text = active === total ? `${total} rows` : `${active} of ${total} rows`;
      } else {
        const total = this._table.getDataCount("data");
        const active = this._table.getDataCount("active");
        text = active === total ? `${total} rows` : `${active} of ${total} rows`;
      }
      if (this._notices.length) {
        const n = this._notices.length;
        text += ` · ⚠ ${n} setup issue${n > 1 ? "s" : ""}`;
        this._rowCount.title = this._notices.join("\n");
      } else {
        this._rowCount.title = "";
      }
      this._rowCount.textContent = text;
    }

    _ensureStylesLoaded() {
      if (!this._cssLink || this._cssLink.sheet) {
        return Promise.resolve();
      }
      if (!this._stylesReadyPromise) {
        this._stylesReadyPromise = new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            resolve();
          };
          this._cssLink.addEventListener("load", finish, { once: true });
          this._cssLink.addEventListener("error", finish, { once: true });
          setTimeout(finish, 2000);
        });
      }
      return this._stylesReadyPromise;
    }

    /**
     * Tell the Styling panel which dimensions/measures are bound, so its dropdowns can
     * list them. The panel is a separate component and can't see this table's data
     * binding, so the list travels through the hidden `columnList` property.
     * Only fires when the list actually changed (no update loop).
     */
    _publishColumnList(binding) {
      try {
        const metadata = (binding && binding.metadata) || {};
        const feeds = metadata.feeds || {};
        const dimKeys = (feeds.dimensions && feeds.dimensions.values) || [];
        const measKeys = (feeds.measures && feeds.measures.values) || [];
        const dimMeta = metadata.dimensions || {};
        const measMeta = metadata.mainStructureMembers || {};
        const list = [];
        dimKeys.forEach((key) => {
          const info = dimMeta[key] || {};
          list.push({ id: info.id || key, label: info.description || info.label || info.id || key, type: "dimension" });
        });
        measKeys.forEach((key) => {
          const info = measMeta[key] || {};
          list.push({ id: info.id || key, label: info.label || info.description || info.id || key, type: "measure" });
        });
        // Distinct values of each dimension (in order of appearance), so the panel can offer
        // "fill custom order from data". Capped so a huge dimension can't bloat the property.
        const values = {};
        dimKeys.forEach((key) => {
          const info = dimMeta[key] || {};
          const seen = new Set();
          for (const row of (binding && binding.data) || []) {
            const cell = row[key];
            const v = cell ? cell.label ?? cell.id ?? "" : "";
            if (v !== "" && !seen.has(v)) {
              seen.add(v);
              if (seen.size > 200) break;
            }
          }
          if (seen.size <= 200) values[info.id || key] = Array.from(seen);
        });
        const next = JSON.stringify(list);
        const nextValues = JSON.stringify(values);
        if (next === this._props.columnList && nextValues === this._props.columnValues) return;
        this._props = { ...this._props, columnList: next, columnValues: nextValues };
        console.info("[sac-custom-table] publishing column list to the Styling panel:", next);
        this.dispatchEvent(
          new CustomEvent("propertiesChanged", {
            detail: { properties: { columnList: next, columnValues: nextValues } }
          })
        );
      } catch (err) {
        console.warn("[sac-custom-table] Could not publish the column list for the Styling panel.", err);
      }
    }

    async _renderTable() {
      const binding = this.myDataBinding;

      if (!binding || binding.state !== "success" || !Array.isArray(binding.data)) {
        if (this._table) {
          this._table.destroy();
          this._table = null;
        }
        this._container.innerHTML =
          '<div class="empty-state">Bind dimensions and measures to display your table.</div>';
        this._grouping = null;
        this._notices = [];
        this._rowCount.title = "";
        this._rowCount.textContent = "0 rows";
        return;
      }

      try {
        const [TabulatorLib] = await Promise.all([
          ensureTabulatorLoaded(),
          this._ensureStylesLoaded()
        ]);
        this._publishColumnList(binding);
        const { columns, rows, grouping, notices, colMeta } = this._transformData(binding);
        this._columnFields = columns.map((c) => c.field);
        this._colMeta = colMeta;
        this._grouping = grouping;
        this._notices = notices;

        if (this._table) {
          this._table.destroy();
          this._table = null;
        }

        this._container.innerHTML = "";
        const pageSize = Math.max(1, Number(this._props.pageSize) || 10);

        this._table = new TabulatorLib(this._container, {
          data: rows,
          columns: columns,
          layout: "fitColumns",
          height: "100%",
          pagination: true,
          paginationMode: "local",
          paginationSize: pageSize,
          paginationSizeSelector: [5, 10, 25, 50],
          movableColumns: true,
          columnCalcs: "table",
          rowFormatter: (row) => this._formatSyntheticRow(row),
          placeholder: "No matching rows found."
        });

        this._table.on("rowClick", (_event, row) => {
          this.dispatchEvent(
            new CustomEvent("onRowClick", {
              detail: row.getData()
            })
          );
        });

        this._table.on("dataFiltered", () => this._updateRowCount());
        this._table.on("tableBuilt", () => {
          this._table.redraw(true);
          if (this._searchInput.value.trim()) {
            this._applySearch();
          } else {
            this._updateRowCount();
          }
        });
      } catch (err) {
        this._container.innerHTML = `<div class="empty-state">Could not load Tabulator: ${escapeHtml(
          err.message
        )}</div>`;
      }
    }
  }

  customElements.define("sac-custom-table", SacCustomTable);
})();

