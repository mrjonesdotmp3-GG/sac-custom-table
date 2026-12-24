/**
 * SAC Custom Flat Table — Story Designer Styling Panel (<sac-custom-table-styling>)
 *
 * Author-only panel shown in SAC Edit Mode. At runtime, end users see only
 * the clean table with the applied styling.
 *
 * Supports:
 *   - General & Totals settings
 *   - Table-wide appearance (font, size, density, borders, colors, negative style)
 *   - Point-and-click per-column formatting (number format, totals agg, frozen,
 *     alignment, in-cell bars, Actual vs. Plan variances, color scales, and
 *     threshold rules)
 *   - Collapsible Advanced JSON view for inspecting or copying configs
 */
(function () {
  const DEFAULT_STYLE = {
    fontFamily: '"72", "Segoe UI", Arial, sans-serif',
    fontSize: 13,
    density: "normal",
    borderStyle: "all",
    borderColor: "#d9dee4",
    headerBg: "#eff2f5",
    headerColor: "#1d2d3e",
    wrapText: false,
    negativeStyle: "minus"
  };

  function safeParseObj(raw) {
    if (!raw) return {};
    if (typeof raw === "object" && !Array.isArray(raw)) return { ...raw };
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch (_err) {
      return {};
    }
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj || {}));
  }

  function safeParseArr(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return clone(raw);
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  // Operators offered in the rule builder (must match main.js NUMBER_OPS / TEXT_OPS)
  const NUMBER_OP_LABELS = [
    ["gt", "is greater than"],
    ["gte", "is at least"],
    ["lt", "is less than"],
    ["lte", "is at most"],
    ["eq", "equals"],
    ["neq", "does not equal"],
    ["between", "is between"]
  ];
  const TEXT_OP_LABELS = [
    ["eq", "equals"],
    ["neq", "does not equal"],
    ["in", "is one of"],
    ["contains", "contains"],
    ["notContains", "does not contain"],
    ["startsWith", "starts with"]
  ];

  // Tiny DOM helper: h("select", { class: "x" }, [child, ...])
  function h(tag, props, kids) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.style.cssText = v;
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    });
    [].concat(kids || []).forEach((kid) => {
      if (kid) el.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    });
    return el;
  }

  function option(value, label) {
    return h("option", { value, text: label });
  }

  const template = document.createElement("template");
  template.innerHTML = `
    <style>
      :host {
        display: block;
        font-family: "72", "Segoe UI", Arial, sans-serif;
        font-size: 12px;
        color: #1d2d3e;
        padding: 8px;
        box-sizing: border-box;
      }

      details.section {
        margin-bottom: 10px;
        border: 1px solid #e2e7ed;
        border-radius: 5px;
        background: #fafbfc;
        overflow: hidden;
      }

      details.section > summary {
        list-style: none;
        cursor: pointer;
        padding: 8px 10px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #354a5f;
        background: #eef2f6;
        user-select: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      details.section > summary::after {
        content: "▸";
        font-size: 11px;
        color: #556b82;
        transition: transform 0.15s ease;
      }

      details.section[open] > summary::after {
        transform: rotate(90deg);
      }

      .section-body {
        padding: 10px;
        background: #ffffff;
      }

      .sub-box {
        margin-top: 10px;
        padding: 8px;
        border: 1px solid #e5eaf0;
        border-radius: 4px;
        background: #f8fafc;
      }

      .sub-title {
        font-size: 11px;
        font-weight: 700;
        color: #354a5f;
        margin: 0 0 6px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .grid-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 7px;
      }

      .grid-3 {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 6px;
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin-bottom: 7px;
      }

      .field:last-child {
        margin-bottom: 0;
      }

      .field label {
        font-size: 11px;
        font-weight: 600;
        color: #556b82;
      }

      .checkbox-row {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-bottom: 5px;
        cursor: pointer;
        font-size: 12px;
      }

      .checkbox-row input {
        margin: 0;
      }

      .col-picker-row {
        display: flex;
        gap: 6px;
        align-items: stretch;
        margin-bottom: 6px;
      }

      input[type="text"],
      input[type="number"],
      select,
      textarea {
        padding: 5px 6px;
        border: 1px solid #bcc5ce;
        border-radius: 4px;
        font-family: inherit;
        font-size: 12px;
        color: #1d2d3e;
        background: #ffffff;
        box-sizing: border-box;
        width: 100%;
      }

      input[type="color"] {
        width: 100%;
        height: 26px;
        padding: 1px 2px;
        border: 1px solid #bcc5ce;
        border-radius: 4px;
        background: #ffffff;
        cursor: pointer;
        box-sizing: border-box;
      }

      textarea {
        font-family: Consolas, monospace;
        font-size: 11px;
        min-height: 140px;
        resize: vertical;
        line-height: 1.4;
      }

      .btn {
        padding: 5px 9px;
        border: 1px solid #bcc5ce;
        border-radius: 4px;
        background: #ffffff;
        color: #1d2d3e;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }

      .btn:hover {
        background: #ebf3fb;
        border-color: #0a6ed1;
        color: #0a6ed1;
      }

      .btn.primary {
        border-color: #0a6ed1;
        background: #0a6ed1;
        color: #ffffff;
      }

      .btn.primary:hover {
        background: #0854a0;
      }

      .btn.danger {
        color: #bb0000;
        border-color: #e0b4b4;
      }

      .btn.danger:hover {
        background: #fdf2f2;
        border-color: #bb0000;
      }

      .btn-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin-top: 6px;
      }

      .rule-card {
        padding: 6px;
        margin-bottom: 6px;
        border: 1px solid #d9dee4;
        border-radius: 4px;
        background: #ffffff;
      }

      .rule-top {
        display: grid;
        grid-template-columns: 64px 1fr 24px;
        gap: 4px;
        margin-bottom: 5px;
      }

      .rule-bottom {
        display: grid;
        grid-template-columns: 1fr 1fr 56px auto;
        gap: 4px;
        align-items: center;
      }

      .icon-del {
        padding: 0;
        width: 24px;
        height: 26px;
        border: 1px solid #e0b4b4;
        border-radius: 4px;
        background: #ffffff;
        color: #bb0000;
        cursor: pointer;
        font-weight: 700;
      }

      .icon-del:hover {
        background: #fdf2f2;
      }

      /* Table-wide rule cards */
      .trule-card {
        margin-bottom: 8px;
        border: 1px solid #d9dee4;
        border-radius: 5px;
        background: #ffffff;
        overflow: hidden;
      }

      .trule-card.off .trule-body {
        opacity: 0.5;
      }

      .trule-head {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 5px 6px;
        background: #eef2f6;
        border-bottom: 1px solid #e2e7ed;
      }

      .trule-head .trule-title {
        flex: 1;
        margin: 0;
        font-size: 11px;
        font-weight: 700;
        color: #354a5f;
      }

      .trule-body {
        padding: 8px;
      }

      .trule-label {
        margin: 8px 0 3px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: #6a7d91;
      }

      .trule-label:first-child {
        margin-top: 0;
      }

      .trule-row {
        display: grid;
        gap: 4px;
        margin-bottom: 4px;
      }

      .trule-row.two {
        grid-template-columns: 1fr 1fr;
      }

      .trule-row.style-opts {
        grid-template-columns: 70px auto auto;
        align-items: center;
      }

      .col-checks {
        display: flex;
        flex-direction: column;
        gap: 2px;
        max-height: 110px;
        overflow-y: auto;
        padding: 4px 6px;
        border: 1px solid #e2e7ed;
        border-radius: 4px;
        background: #fafbfc;
      }

      .col-checks .checkbox-row {
        margin: 0;
      }

      .mini-btn {
        width: 22px;
        height: 22px;
        padding: 0;
        border: 1px solid #bcc5ce;
        border-radius: 4px;
        background: #ffffff;
        color: #354a5f;
        font-size: 11px;
        line-height: 1;
        cursor: pointer;
      }

      .mini-btn:hover:not(:disabled) {
        background: #ebf3fb;
        border-color: #0a6ed1;
      }

      .mini-btn:disabled {
        opacity: 0.3;
        cursor: default;
      }

      .mini-btn.del {
        color: #bb0000;
        border-color: #e0b4b4;
      }

      .muted {
        font-size: 11px;
        color: #6a7d91;
      }

      .hidden {
        display: none !important;
      }

      .status {
        font-size: 11px;
        color: #556b82;
      }

      .status.ok {
        color: #107e3e;
      }

      .status.err {
        color: #bb0000;
      }
    </style>

    <!-- 1. General & Totals -->
    <details class="section" open>
      <summary>General &amp; Totals</summary>
      <div class="section-body">
        <div class="grid-2">
          <div class="field">
            <label for="pageSize">Rows per page</label>
            <input id="pageSize" type="number" min="1" max="500" value="10" />
          </div>
          <div class="field">
            <label for="totalsPosition">Totals row</label>
            <select id="totalsPosition">
              <option value="none">None</option>
              <option value="top">Top</option>
              <option value="bottom">Bottom</option>
              <option value="both">Top &amp; Bottom</option>
            </select>
          </div>
        </div>

        <label class="checkbox-row">
          <input id="showSearch" type="checkbox" checked />
          Show search bar
        </label>
        <label class="checkbox-row">
          <input id="showExport" type="checkbox" checked />
          Show CSV export button
        </label>
        <label class="checkbox-row">
          <input id="stripedRows" type="checkbox" checked />
          Striped rows
        </label>
        <label class="checkbox-row">
          <input id="wrapText" type="checkbox" />
          Wrap long cell text
        </label>
      </div>
    </details>

    <!-- 2. Table Appearance -->
    <details class="section">
      <summary>Table Appearance</summary>
      <div class="section-body">
        <div class="field">
          <label for="fontFamily">Font family</label>
          <select id="fontFamily">
            <option value='"72", "Segoe UI", Arial, sans-serif'>SAP 72 / Segoe UI</option>
            <option value='Arial, Helvetica, sans-serif'>Arial</option>
            <option value='Georgia, serif'>Georgia (Serif)</option>
            <option value='Consolas, "Courier New", monospace'>Consolas (Mono)</option>
          </select>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="fontSize">Font size (px)</label>
            <input id="fontSize" type="number" min="10" max="20" value="13" />
          </div>
          <div class="field">
            <label for="density">Row density</label>
            <select id="density">
              <option value="compact">Compact</option>
              <option value="normal" selected>Normal</option>
              <option value="comfortable">Comfortable</option>
            </select>
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="borderStyle">Borders</label>
            <select id="borderStyle">
              <option value="all" selected>Full grid</option>
              <option value="horizontal">Horizontal only</option>
              <option value="none">None</option>
            </select>
          </div>
          <div class="field">
            <label for="negativeStyle">Negative numbers</label>
            <select id="negativeStyle">
              <option value="minus" selected>Minus (-$100)</option>
              <option value="parens">Parens ($100)</option>
            </select>
          </div>
        </div>

        <div class="grid-3">
          <div class="field">
            <label for="headerBg">Header bg</label>
            <input id="headerBg" type="color" value="#eff2f5" />
          </div>
          <div class="field">
            <label for="headerColor">Header text</label>
            <input id="headerColor" type="color" value="#1d2d3e" />
          </div>
          <div class="field">
            <label for="borderColor">Borders</label>
            <input id="borderColor" type="color" value="#d9dee4" />
          </div>
        </div>
      </div>
    </details>

    <!-- 3. Point-and-Click Column Formatting -->
    <details class="section" open>
      <summary>Column Formatting</summary>
      <div class="section-body">
        <div class="field">
          <label for="colSelect">Selected column</label>
          <div class="col-picker-row">
            <select id="colSelect"></select>
            <button type="button" class="btn danger" id="btnResetCol" title="Clear formatting for this column">Reset</button>
          </div>
        </div>

        <div class="col-picker-row">
          <input id="newColId" type="text" placeholder="Add column ID (e.g. COST)" />
          <button type="button" class="btn" id="btnAddCol">+ Add</button>
        </div>

        <div id="colEditorBody">
          <!-- Layout & Text -->
          <div class="sub-box">
            <div class="sub-title">Layout &amp; Text</div>
            <div class="field">
              <label for="colTitle">Header label override</label>
              <input id="colTitle" type="text" placeholder="Use SAC default" />
            </div>
            <div class="grid-2">
              <div class="field">
                <label for="colAlign">Align</label>
                <select id="colAlign">
                  <option value="">Default</option>
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </div>
              <div class="field">
                <label for="colMinWidth">Min width (px)</label>
                <input id="colMinWidth" type="number" min="40" max="800" placeholder="Auto" />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label for="colColor">Text color</label>
                <div class="col-picker-row" style="margin-bottom:0;">
                  <input id="colColor" type="color" value="#1d2d3e" />
                  <button type="button" class="btn" id="btnClearColor" title="Use default text color">×</button>
                </div>
              </div>
              <div class="field" style="justify-content:flex-end;">
                <label class="checkbox-row"><input id="colBold" type="checkbox" /> Bold</label>
                <label class="checkbox-row"><input id="colItalic" type="checkbox" /> Italic</label>
              </div>
            </div>
            <label class="checkbox-row" style="margin-top:4px;">
              <input id="colFrozen" type="checkbox" />
              Pin / freeze column to left
            </label>
          </div>

          <!-- Number Format & Totals -->
          <div class="sub-box" id="measureSections">
            <div class="sub-title">Number Format &amp; Totals</div>
            <div class="grid-2">
              <div class="field">
                <label for="fmtType">Format</label>
                <select id="fmtType">
                  <option value="sac">SAC default</option>
                  <option value="number">Number</option>
                  <option value="currency">Currency</option>
                  <option value="percent">Percent (%)</option>
                </select>
              </div>
              <div class="field">
                <label for="colAgg">Totals agg</label>
                <select id="colAgg">
                  <option value="sum">Sum</option>
                  <option value="avg">Average</option>
                  <option value="min">Min</option>
                  <option value="max">Max</option>
                  <option value="count">Count</option>
                  <option value="none">None</option>
                </select>
              </div>
            </div>

            <div class="grid-2">
              <div class="field" id="fmtCurrencyWrap">
                <label for="fmtCurrency">Currency</label>
                <select id="fmtCurrency">
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="JPY">JPY (¥)</option>
                  <option value="CAD">CAD (C$)</option>
                  <option value="AUD">AUD (A$)</option>
                  <option value="CHF">CHF</option>
                </select>
              </div>
              <div class="field">
                <label for="fmtDecimals">Decimals</label>
                <input id="fmtDecimals" type="number" min="0" max="6" value="0" />
              </div>
            </div>

            <label class="checkbox-row">
              <input id="fmtCompact" type="checkbox" />
              Compact scale (K / M / B)
            </label>
          </div>

          <!-- In-Cell Bar Chart -->
          <div class="sub-box" id="barSection">
            <div class="sub-title">
              <label class="checkbox-row" style="margin:0;">
                <input id="barEnabled" type="checkbox" />
                In-Cell Bar Chart
              </label>
            </div>
            <div id="barControls">
              <div class="grid-3">
                <div class="field">
                  <label for="barColor">Pos color</label>
                  <input id="barColor" type="color" value="#0a6ed1" />
                </div>
                <div class="field">
                  <label for="barNegColor">Neg color</label>
                  <input id="barNegColor" type="color" value="#bb0000" />
                </div>
                <div class="field">
                  <label for="barMax">Max cap</label>
                  <input id="barMax" type="number" placeholder="Auto" />
                </div>
              </div>
            </div>
          </div>

          <!-- Actual vs. Plan Variance -->
          <div class="sub-box" id="varSection">
            <div class="sub-title">
              <label class="checkbox-row" style="margin:0;">
                <input id="varEnabled" type="checkbox" />
                In-Cell Variance
              </label>
            </div>
            <div id="varControls">
              <div class="field">
                <label for="varCompareTo">Compare to column</label>
                <select id="varCompareTo"></select>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label for="varMode">Show</label>
                  <select id="varMode">
                    <option value="pct">Percent (%)</option>
                    <option value="delta">Delta</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div class="field">
                  <label for="varDisplay">Layout</label>
                  <select id="varDisplay">
                    <option value="inline">Inline</option>
                    <option value="stacked">Stacked</option>
                  </select>
                </div>
              </div>
              <label class="checkbox-row">
                <input id="varInvert" type="checkbox" />
                Invert polarity (lower is green)
              </label>
            </div>
          </div>

          <!-- Conditional Formatting -->
          <div class="sub-box" id="condSection">
            <div class="sub-title">Conditional Formatting</div>
            <label class="checkbox-row">
              <input id="scaleEnabled" type="checkbox" />
              Continuous color scale
            </label>
            <div id="scaleControls" class="grid-3" style="margin-bottom:8px;">
              <div class="field">
                <label for="scaleMin">Low</label>
                <input id="scaleMin" type="color" value="#fef7e0" />
              </div>
              <div class="field">
                <label for="scaleMid">Mid</label>
                <input id="scaleMid" type="color" value="#e6f4ea" />
              </div>
              <div class="field">
                <label for="scaleMax">High</label>
                <input id="scaleMax" type="color" value="#a8dab5" />
              </div>
            </div>

            <div class="sub-title" style="margin-top:8px;">
              <span>Threshold Rules</span>
              <button type="button" class="btn" id="btnAddRule">+ Add Rule</button>
            </div>
            <div id="rulesList"></div>
          </div>
        </div>
      </div>
    </details>

    <!-- 4. Table-wide Conditional Rules -->
    <details class="section" open>
      <summary>Conditional Rules (Table-wide)</summary>
      <div class="section-body">
        <p class="muted" style="margin:0 0 8px;">
          Check a dimension or a measure, then color a cell, chosen columns, or the whole
          row. Rules run top to bottom; the first match wins for each cell.
        </p>
        <div id="tableRulesList"></div>
        <button type="button" class="btn primary" id="btnAddTableRule">+ Add Rule</button>
      </div>
    </details>

    <!-- 4b. Row groups & calculated rows -->
    <details class="section" open>
      <summary>Row Groups &amp; Calculated Rows</summary>
      <div class="section-body">
        <p class="muted" style="margin:0 0 8px;">
          Add a subtotal row for each group of a dimension (e.g. Account Group). Then add
          calculated rows that do math on those group totals. While this is on, header
          sorting and header filters are turned off.
        </p>
        <div class="grid-2">
          <div class="field">
            <label for="rgDimension">Group by</label>
            <select id="rgDimension"></select>
          </div>
          <div class="field">
            <label for="rgDetail">Detail rows</label>
            <select id="rgDetail">
              <option value="show">Show</option>
              <option value="hide">Hide (subtotals only)</option>
            </select>
          </div>
        </div>
        <div class="field" id="rgLabelWrap">
          <label for="rgLabel">Subtotal label</label>
          <input id="rgLabel" type="text" placeholder="{group} Total" />
        </div>
        <div class="sub-title" style="margin-top:10px;">Drill-down levels</div>
        <p class="muted" style="margin:0 0 8px;">
          Add "Then by" dimensions to nest the table (e.g. Region, then Country, then Product).
          Each parent row gets an arrow to open or close it, and its own totals. With none added,
          the table keeps the plain subtotal layout above.
        </p>
        <div id="subLevelsList"></div>
        <button type="button" class="btn" id="btnAddSubLevel">+ Add "Then by" level</button>
        <div class="grid-2" style="margin-top:8px;">
          <div class="field">
            <label for="rgStartOpen">Levels open at start</label>
            <input id="rgStartOpen" type="number" min="0" max="10" step="1" placeholder="0 = all closed" />
          </div>
          <div class="field">
            <label class="checkbox-row" style="margin-top:20px;">
              <input id="rgExpandable" type="checkbox" /> Expandable (even with one level)
            </label>
          </div>
        </div>
        <div class="sub-title" style="margin-top:10px;">Calculated rows</div>
        <p class="muted" style="margin:0 0 8px;">
          Use group names or earlier calculated rows in [brackets], e.g.
          [Gross Sales] - [Sales Costs]. Supports + - * / and ( ).
        </p>
        <div id="calcRowsList"></div>
        <button type="button" class="btn primary" id="btnAddCalcRow">+ Add Calculated Row</button>
      </div>
    </details>

    <!-- 4c. Sorting -->
    <details class="section" open>
      <summary>Sorting</summary>
      <div class="section-body">
        <p class="muted" style="margin:0 0 8px;">
          Sort levels run top to bottom: the first is the main sort, the next ones break ties.
          A dimension can use a custom order (e.g. Pass, Review, Fail). Blanks always go last.
          Clicking a column header still re-sorts the table on screen.
        </p>
        <div id="sortLevelsList"></div>
        <button type="button" class="btn primary" id="btnAddSortLevel">+ Add Sort Level</button>
      </div>
    </details>

    <!-- 5. Advanced JSON -->
    <details class="section">
      <summary>Advanced (Raw JSON)</summary>
      <div class="section-body">
        <p class="muted" style="margin:0 0 6px;">
          Column formatting. Synced with the controls above. Useful for copying configs across widgets.
        </p>
        <textarea id="columnConfig" spellcheck="false">{}</textarea>
        <div class="btn-row">
          <button type="button" class="btn primary" id="applyConfigBtn">Apply JSON</button>
          <span class="status" id="configStatus">Ready</span>
        </div>

        <p class="muted" style="margin:12px 0 6px;">Table-wide conditional rules.</p>
        <textarea id="tableRulesJson" spellcheck="false">[]</textarea>
        <div class="btn-row">
          <button type="button" class="btn primary" id="applyRulesBtn">Apply JSON</button>
          <span class="status" id="rulesStatus">Ready</span>
        </div>

        <p class="muted" style="margin:12px 0 6px;">Row groups &amp; calculated rows.</p>
        <textarea id="rowGroupsJson" spellcheck="false">{}</textarea>
        <div class="btn-row">
          <button type="button" class="btn primary" id="applyGroupsBtn">Apply JSON</button>
          <span class="status" id="groupsStatus">Ready</span>
        </div>

        <p class="muted" style="margin:12px 0 6px;">Sort levels.</p>
        <textarea id="sortLevelsJson" spellcheck="false">[]</textarea>
        <div class="btn-row">
          <button type="button" class="btn primary" id="applySortBtn">Apply JSON</button>
          <span class="status" id="sortStatus">Ready</span>
        </div>
      </div>
    </details>
  `;

  class SacCustomTableStyling extends HTMLElement {
    constructor() {
      super();
      this._shadowRoot = this.attachShadow({ mode: "open" });
      this._shadowRoot.appendChild(template.content.cloneNode(true));

      const id = (n) => this._shadowRoot.getElementById(n);
      this._el = {
        pageSize: id("pageSize"),
        totalsPosition: id("totalsPosition"),
        showSearch: id("showSearch"),
        showExport: id("showExport"),
        stripedRows: id("stripedRows"),
        wrapText: id("wrapText"),
        fontFamily: id("fontFamily"),
        fontSize: id("fontSize"),
        density: id("density"),
        borderStyle: id("borderStyle"),
        borderColor: id("borderColor"),
        headerBg: id("headerBg"),
        headerColor: id("headerColor"),
        negativeStyle: id("negativeStyle"),
        colSelect: id("colSelect"),
        newColId: id("newColId"),
        btnAddCol: id("btnAddCol"),
        btnResetCol: id("btnResetCol"),
        colEditorBody: id("colEditorBody"),
        colTitle: id("colTitle"),
        colAlign: id("colAlign"),
        colMinWidth: id("colMinWidth"),
        colColor: id("colColor"),
        btnClearColor: id("btnClearColor"),
        colBold: id("colBold"),
        colItalic: id("colItalic"),
        colFrozen: id("colFrozen"),
        measureSections: id("measureSections"),
        fmtType: id("fmtType"),
        fmtCurrencyWrap: id("fmtCurrencyWrap"),
        fmtCurrency: id("fmtCurrency"),
        fmtDecimals: id("fmtDecimals"),
        fmtCompact: id("fmtCompact"),
        colAgg: id("colAgg"),
        barSection: id("barSection"),
        barEnabled: id("barEnabled"),
        barControls: id("barControls"),
        barColor: id("barColor"),
        barNegColor: id("barNegColor"),
        barMax: id("barMax"),
        varSection: id("varSection"),
        varEnabled: id("varEnabled"),
        varControls: id("varControls"),
        varCompareTo: id("varCompareTo"),
        varMode: id("varMode"),
        varDisplay: id("varDisplay"),
        varInvert: id("varInvert"),
        condSection: id("condSection"),
        scaleEnabled: id("scaleEnabled"),
        scaleControls: id("scaleControls"),
        scaleMin: id("scaleMin"),
        scaleMid: id("scaleMid"),
        scaleMax: id("scaleMax"),
        btnAddRule: id("btnAddRule"),
        rulesList: id("rulesList"),
        columnConfig: id("columnConfig"),
        applyConfigBtn: id("applyConfigBtn"),
        configStatus: id("configStatus"),
        tableRulesList: id("tableRulesList"),
        btnAddTableRule: id("btnAddTableRule"),
        tableRulesJson: id("tableRulesJson"),
        applyRulesBtn: id("applyRulesBtn"),
        rulesStatus: id("rulesStatus"),
        rgDimension: id("rgDimension"),
        rgDetail: id("rgDetail"),
        rgLabel: id("rgLabel"),
        rgLabelWrap: id("rgLabelWrap"),
        subLevelsList: id("subLevelsList"),
        btnAddSubLevel: id("btnAddSubLevel"),
        rgStartOpen: id("rgStartOpen"),
        rgExpandable: id("rgExpandable"),
        calcRowsList: id("calcRowsList"),
        btnAddCalcRow: id("btnAddCalcRow"),
        rowGroupsJson: id("rowGroupsJson"),
        applyGroupsBtn: id("applyGroupsBtn"),
        groupsStatus: id("groupsStatus"),
        sortLevelsList: id("sortLevelsList"),
        btnAddSortLevel: id("btnAddSortLevel"),
        sortLevelsJson: id("sortLevelsJson"),
        applySortBtn: id("applySortBtn"),
        sortStatus: id("sortStatus")
      };

      this._styleState = { ...DEFAULT_STYLE };
      this._configObj = {};
      this._tableRules = [];
      this._rowGroups = {};
      this._sortLevels = [];
      this._columnValues = {};
      this._availableColumns = []; // [{ id, label, type: "dimension" | "measure" }]
      this._selectedColId = "";
      this._isSyncing = false;

      this._bindGlobalControls();
      this._bindColumnControls();
      this._bindTableRuleControls();
      this._renderTableRules();
      this._bindRowGroupControls();
      this._renderRowGroups();
      this._bindSortControls();
      this._renderSortLevels();
    }

    _bindGlobalControls() {
      const ids = [
        "pageSize",
        "totalsPosition",
        "showSearch",
        "showExport",
        "stripedRows",
        "wrapText",
        "fontFamily",
        "fontSize",
        "density",
        "borderStyle",
        "borderColor",
        "headerBg",
        "headerColor",
        "negativeStyle"
      ];
      ids.forEach((key) => {
        const el = this._el[key];
        el.addEventListener("change", () => this._emitProperties());
        if (el.type === "color") {
          el.addEventListener("input", () => this._emitProperties());
        }
      });

      this._el.applyConfigBtn.addEventListener("click", () => {
        try {
          const parsed = JSON.parse(this._el.columnConfig.value || "{}");
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Root must be a JSON object");
          }
          this._configObj = parsed;
          this._rebuildColumnDropdown();
          this._loadSelectedColumnIntoUI();
          this._syncJsonTextarea();
          this._el.configStatus.textContent = "Applied";
          this._el.configStatus.className = "status ok";
          this._emitProperties({ columnConfig: JSON.stringify(this._configObj) });
        } catch (_err) {
          this._el.configStatus.textContent = "Invalid JSON";
          this._el.configStatus.className = "status err";
        }
      });
    }

    _bindColumnControls() {
      const e = this._el;

      e.colSelect.addEventListener("change", () => {
        this._selectedColId = e.colSelect.value;
        this._loadSelectedColumnIntoUI();
      });

      e.btnAddCol.addEventListener("click", () => {
        const newId = e.newColId.value.trim();
        if (!newId) return;
        if (!this._configObj[newId]) this._configObj[newId] = {};
        this._selectedColId = newId;
        e.newColId.value = "";
        this._rebuildColumnDropdown();
        this._loadSelectedColumnIntoUI();
        this._syncJsonTextarea();
        this._emitProperties({ columnConfig: JSON.stringify(this._configObj) });
      });

      e.btnResetCol.addEventListener("click", () => {
        if (!this._selectedColId) return;
        delete this._configObj[this._selectedColId];
        this._loadSelectedColumnIntoUI();
        this._syncJsonTextarea();
        this._emitProperties({ columnConfig: JSON.stringify(this._configObj) });
      });

      e.btnClearColor.addEventListener("click", () => {
        const cfg = this._ensureSelectedCfg();
        if (!cfg) return;
        delete cfg.color;
        e.colColor.dataset.active = "false";
        e.colColor.value = "#1d2d3e";
        this._commitColumnConfig();
      });

      e.colColor.addEventListener("input", () => {
        e.colColor.dataset.active = "true";
        this._saveSelectedColumnFromUI();
      });

      const directInputs = [
        "colTitle",
        "colAlign",
        "colMinWidth",
        "colBold",
        "colItalic",
        "colFrozen",
        "fmtType",
        "fmtCurrency",
        "fmtDecimals",
        "fmtCompact",
        "colAgg",
        "barEnabled",
        "barColor",
        "barNegColor",
        "barMax",
        "varEnabled",
        "varCompareTo",
        "varMode",
        "varDisplay",
        "varInvert",
        "scaleEnabled",
        "scaleMin",
        "scaleMid",
        "scaleMax"
      ];

      directInputs.forEach((key) => {
        const el = e[key];
        el.addEventListener("change", () => this._saveSelectedColumnFromUI());
        if (el.type === "color") {
          el.addEventListener("input", () => this._saveSelectedColumnFromUI());
        }
      });

      e.btnAddRule.addEventListener("click", () => {
        const cfg = this._ensureSelectedCfg();
        if (!cfg) return;
        if (!Array.isArray(cfg.rules)) cfg.rules = [];
        cfg.rules.push({
          op: "gte",
          value: 0,
          color: "#107e3e",
          bg: "",
          icon: "▲",
          bold: false
        });
        this._renderRulesList(cfg.rules);
        this._commitColumnConfig();
      });
    }

    _getMergedColumns() {
      const seen = new Set();
      const list = [];

      this._availableColumns.forEach((col) => {
        if (!col || !col.id || seen.has(col.id)) return;
        seen.add(col.id);
        list.push({
          id: col.id,
          label: col.label || col.id,
          type: col.type || "measure"
        });
      });

      Object.keys(this._configObj || {}).forEach((key) => {
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ id: key, label: key, type: "measure" });
        }
      });

      return list;
    }

    _rebuildColumnDropdown() {
      const cols = this._getMergedColumns();
      const select = this._el.colSelect;
      select.innerHTML = "";

      if (!cols.length) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Add a column ID below...";
        select.appendChild(opt);
        this._selectedColId = "";
        return;
      }

      cols.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.label === c.id ? c.id : `${c.label} (${c.id})`;
        select.appendChild(opt);
      });

      if (!this._selectedColId || !cols.some((c) => c.id === this._selectedColId)) {
        const preferred =
          cols.find((c) => c.type === "measure" && this._configObj[c.id]) ||
          cols.find((c) => c.type === "measure") ||
          cols[0];
        this._selectedColId = preferred.id;
      }

      select.value = this._selectedColId;
    }

    _rebuildCompareToDropdown(selectedId) {
      const cols = this._getMergedColumns().filter(
        (c) => c.id !== selectedId && c.type !== "dimension"
      );
      const select = this._el.varCompareTo;
      select.innerHTML = "";

      if (!cols.length) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "No other measures";
        select.appendChild(opt);
        return;
      }

      cols.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.label === c.id ? c.id : `${c.label} (${c.id})`;
        select.appendChild(opt);
      });
    }

    _ensureSelectedCfg() {
      if (!this._selectedColId) return null;
      if (!this._configObj[this._selectedColId]) {
        this._configObj[this._selectedColId] = {};
      }
      return this._configObj[this._selectedColId];
    }

    _updateConditionalVisibility() {
      const e = this._el;
      const colMeta = this._getMergedColumns().find((c) => c.id === this._selectedColId);
      const isDim = colMeta && colMeta.type === "dimension";

      e.colEditorBody.classList.toggle("hidden", !this._selectedColId);
      e.measureSections.classList.toggle("hidden", Boolean(isDim));
      e.barSection.classList.toggle("hidden", Boolean(isDim));
      e.varSection.classList.toggle("hidden", Boolean(isDim));
      e.condSection.classList.toggle("hidden", Boolean(isDim));

      e.fmtCurrencyWrap.classList.toggle("hidden", e.fmtType.value !== "currency");
      e.barControls.classList.toggle("hidden", !e.barEnabled.checked);
      e.varControls.classList.toggle("hidden", !e.varEnabled.checked);
      e.scaleControls.classList.toggle("hidden", !e.scaleEnabled.checked);
    }

    _loadSelectedColumnIntoUI() {
      this._isSyncing = true;
      const e = this._el;
      const cfg = this._configObj[this._selectedColId] || {};

      this._rebuildCompareToDropdown(this._selectedColId);

      e.colTitle.value = cfg.title || "";
      e.colAlign.value = cfg.align || "";
      e.colMinWidth.value = cfg.minWidth || "";
      e.colBold.checked = Boolean(cfg.bold);
      e.colItalic.checked = Boolean(cfg.italic);
      e.colFrozen.checked = Boolean(cfg.frozen);
      if (cfg.color) {
        e.colColor.value = cfg.color;
        e.colColor.dataset.active = "true";
      } else {
        e.colColor.value = "#1d2d3e";
        e.colColor.dataset.active = "false";
      }

      const fmt = cfg.format || {};
      e.fmtType.value = fmt.type || "sac";
      e.fmtCurrency.value = fmt.currency || "USD";
      e.fmtDecimals.value = typeof fmt.decimals === "number" ? fmt.decimals : 0;
      e.fmtCompact.checked = Boolean(fmt.compact);
      e.colAgg.value = cfg.agg || "sum";

      const bar = cfg.bar || {};
      e.barEnabled.checked = Boolean(bar.enabled);
      e.barColor.value = bar.color || "#0a6ed1";
      e.barNegColor.value = bar.negativeColor || "#bb0000";
      e.barMax.value = bar.max != null && bar.max !== "" ? bar.max : "";

      const variance = cfg.variance || {};
      e.varEnabled.checked = Boolean(variance.compareTo);
      if (variance.compareTo) {
        const hasOpt = Array.from(e.varCompareTo.options).some(
          (o) => o.value === variance.compareTo
        );
        if (!hasOpt) {
          const opt = document.createElement("option");
          opt.value = variance.compareTo;
          opt.textContent = variance.compareTo;
          e.varCompareTo.appendChild(opt);
        }
        e.varCompareTo.value = variance.compareTo;
      }
      e.varMode.value = variance.mode || "pct";
      e.varDisplay.value = variance.display || "inline";
      e.varInvert.checked = Boolean(variance.invert);

      const scale = cfg.colorScale || {};
      e.scaleEnabled.checked = Boolean(scale.minColor && scale.maxColor);
      e.scaleMin.value = scale.minColor || "#fef7e0";
      e.scaleMid.value = scale.midColor || "#e6f4ea";
      e.scaleMax.value = scale.maxColor || "#a8dab5";

      this._renderRulesList(Array.isArray(cfg.rules) ? cfg.rules : []);
      this._updateConditionalVisibility();
      this._isSyncing = false;
    }

    _renderRulesList(rules) {
      const container = this._el.rulesList;
      container.innerHTML = "";

      if (!rules.length) {
        const empty = document.createElement("div");
        empty.className = "muted";
        empty.textContent = "No threshold rules yet.";
        container.appendChild(empty);
        return;
      }

      rules.forEach((rule, idx) => {
        const card = document.createElement("div");
        card.className = "rule-card";

        const top = document.createElement("div");
        top.className = "rule-top";

        const opSel = document.createElement("select");
        [
          ["gt", ">"],
          ["gte", ">="],
          ["lt", "<"],
          ["lte", "<="],
          ["eq", "="],
          ["neq", "!="]
        ].forEach(([val, lbl]) => {
          const o = document.createElement("option");
          o.value = val;
          o.textContent = lbl;
          opSel.appendChild(o);
        });
        opSel.value = rule.op || "gte";

        const valInput = document.createElement("input");
        valInput.type = "number";
        valInput.value = rule.value != null ? rule.value : 0;

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "icon-del";
        delBtn.title = "Remove rule";
        delBtn.textContent = "×";

        top.appendChild(opSel);
        top.appendChild(valInput);
        top.appendChild(delBtn);

        const bottom = document.createElement("div");
        bottom.className = "rule-bottom";

        const colorInput = document.createElement("input");
        colorInput.type = "color";
        colorInput.title = "Text color";
        colorInput.value = rule.color || "#107e3e";

        const bgInput = document.createElement("input");
        bgInput.type = "color";
        bgInput.title = "Background tint";
        bgInput.value = rule.bg || "#ffffff";

        const iconSel = document.createElement("select");
        [
          ["", "Icon"],
          ["▲", "▲"],
          ["▼", "▼"],
          ["●", "●"],
          ["★", "★"]
        ].forEach(([val, lbl]) => {
          const o = document.createElement("option");
          o.value = val;
          o.textContent = lbl;
          iconSel.appendChild(o);
        });
        iconSel.value = rule.icon || "";

        const boldLbl = document.createElement("label");
        boldLbl.className = "checkbox-row";
        boldLbl.style.margin = "0";
        const boldChk = document.createElement("input");
        boldChk.type = "checkbox";
        boldChk.checked = Boolean(rule.bold);
        boldLbl.appendChild(boldChk);
        boldLbl.appendChild(document.createTextNode("B"));

        bottom.appendChild(colorInput);
        bottom.appendChild(bgInput);
        bottom.appendChild(iconSel);
        bottom.appendChild(boldLbl);

        card.appendChild(top);
        card.appendChild(bottom);
        container.appendChild(card);

        const updateRule = () => {
          const cfg = this._ensureSelectedCfg();
          if (!cfg || !Array.isArray(cfg.rules) || !cfg.rules[idx]) return;
          cfg.rules[idx] = {
            op: opSel.value,
            value: Number(valInput.value) || 0,
            color: colorInput.value,
            bg: bgInput.value !== "#ffffff" ? bgInput.value : undefined,
            icon: iconSel.value || undefined,
            bold: boldChk.checked
          };
          this._commitColumnConfig();
        };

        opSel.addEventListener("change", updateRule);
        valInput.addEventListener("change", updateRule);
        colorInput.addEventListener("input", updateRule);
        bgInput.addEventListener("input", updateRule);
        iconSel.addEventListener("change", updateRule);
        boldChk.addEventListener("change", updateRule);

        delBtn.addEventListener("click", () => {
          const cfg = this._ensureSelectedCfg();
          if (!cfg || !Array.isArray(cfg.rules)) return;
          cfg.rules.splice(idx, 1);
          if (!cfg.rules.length) delete cfg.rules;
          this._renderRulesList(cfg.rules || []);
          this._commitColumnConfig();
        });
      });
    }

    _saveSelectedColumnFromUI() {
      if (this._isSyncing || !this._selectedColId) return;
      const e = this._el;
      const prev = this._configObj[this._selectedColId] || {};
      const next = {};

      if (e.colTitle.value.trim()) next.title = e.colTitle.value.trim();
      if (e.colAlign.value) next.align = e.colAlign.value;
      if (e.colMinWidth.value) next.minWidth = Number(e.colMinWidth.value);
      if (e.colBold.checked) next.bold = true;
      if (e.colItalic.checked) next.italic = true;
      if (e.colFrozen.checked) next.frozen = true;
      if (e.colColor.dataset.active === "true") next.color = e.colColor.value;

      const colMeta = this._getMergedColumns().find((c) => c.id === this._selectedColId);
      const isDim = colMeta && colMeta.type === "dimension";

      if (!isDim) {
        if (e.fmtType.value && e.fmtType.value !== "sac") {
          next.format = {
            type: e.fmtType.value,
            decimals: Math.max(0, Math.min(6, Number(e.fmtDecimals.value) || 0)),
            compact: e.fmtCompact.checked
          };
          if (e.fmtType.value === "currency") {
            next.format.currency = e.fmtCurrency.value;
          }
        } else if (e.fmtCompact.checked) {
          next.format = { type: "number", compact: true };
        }

        if (e.colAgg.value && e.colAgg.value !== "sum") {
          next.agg = e.colAgg.value;
        }

        if (e.barEnabled.checked) {
          next.bar = {
            enabled: true,
            color: e.barColor.value,
            negativeColor: e.barNegColor.value
          };
          if (e.barMax.value !== "") {
            next.bar.max = Number(e.barMax.value);
          }
        }

        if (e.varEnabled.checked && e.varCompareTo.value) {
          next.variance = {
            compareTo: e.varCompareTo.value,
            mode: e.varMode.value,
            display: e.varDisplay.value,
            invert: e.varInvert.checked
          };
        }

        if (e.scaleEnabled.checked) {
          next.colorScale = {
            minColor: e.scaleMin.value,
            midColor: e.scaleMid.value,
            maxColor: e.scaleMax.value
          };
        }

        if (Array.isArray(prev.rules) && prev.rules.length) {
          next.rules = prev.rules;
        }
      }

      if (Object.keys(next).length) {
        this._configObj[this._selectedColId] = next;
      } else {
        delete this._configObj[this._selectedColId];
      }

      this._updateConditionalVisibility();
      this._commitColumnConfig();
    }

    // ------------------------------------------------------------------
    // Table-wide conditional rules
    //   rule = { enabled?, when:{field,op,value|compareTo}, applyTo:{scope,columns?},
    //            style:{bg?,color?,bold?,italic?,icon?} }   (same shape main.js reads)
    // ------------------------------------------------------------------
    _bindTableRuleControls() {
      this._el.btnAddTableRule.addEventListener("click", () => {
        this._tableRules.push(this._newTableRule());
        this._renderTableRules();
        this._commitTableRules();
      });

      this._el.applyRulesBtn.addEventListener("click", () => {
        try {
          const parsed = JSON.parse(this._el.tableRulesJson.value || "[]");
          if (!Array.isArray(parsed)) throw new Error("Root must be a JSON array");
          this._tableRules = parsed;
          this._renderTableRules();
          this._el.rulesStatus.textContent = "Applied";
          this._el.rulesStatus.className = "status ok";
          this._emitProperties({ tableRules: JSON.stringify(this._tableRules) });
        } catch (_err) {
          this._el.rulesStatus.textContent = "Invalid JSON";
          this._el.rulesStatus.className = "status err";
        }
      });
    }

    _kindOf(colId) {
      const col = this._getMergedColumns().find((c) => c.id === colId);
      return col && col.type === "dimension" ? "text" : "number";
    }

    _newTableRule() {
      const cols = this._getMergedColumns();
      const field = cols.length ? cols[0].id : "";
      const kind = this._kindOf(field);
      return {
        enabled: true,
        when: { field, op: kind === "text" ? "eq" : "gt", value: kind === "text" ? "" : 0 },
        applyTo: { scope: "cell" },
        style: { bg: "#fde8e8", color: "#bb0000" }
      };
    }

    _syncRulesJsonTextarea() {
      this._el.tableRulesJson.value = JSON.stringify(this._tableRules, null, 2);
      this._el.rulesStatus.textContent = "Synced";
      this._el.rulesStatus.className = "status ok";
    }

    _commitTableRules() {
      this._syncRulesJsonTextarea();
      this._emitProperties({ tableRules: JSON.stringify(this._tableRules) });
    }

    _renderTableRules() {
      const list = this._el.tableRulesList;
      list.innerHTML = "";

      if (!this._tableRules.length) {
        list.appendChild(h("div", { class: "muted", style: "margin-bottom:8px;", text: "No table rules yet." }));
        return;
      }

      const cols = this._getMergedColumns();
      this._tableRules.forEach((rule, idx) => {
        list.appendChild(this._buildTableRuleCard(rule, idx, cols));
      });
    }

    _buildTableRuleCard(rule, idx, cols) {
      // Make sure every part exists so the controls below can always read/write it
      rule.when = rule.when || {};
      rule.applyTo = rule.applyTo || { scope: "cell" };
      rule.style = rule.style || {};
      const when = rule.when;
      const applyTo = rule.applyTo;
      const style = rule.style;

      const kind = this._kindOf(when.field);
      const colLabel = (c) => (c.label === c.id ? c.id : `${c.label} (${c.id})`);
      const sameKindOthers = cols.filter(
        (c) => c.id !== when.field && this._kindOf(c.id) === kind
      );
      const rerender = () => {
        this._renderTableRules();
        this._commitTableRules();
      };
      const commit = () => this._commitTableRules();

      // ---- header: on/off, title, move up/down, delete ----
      const card = h("div", { class: "trule-card" + (rule.enabled === false ? " off" : "") });
      const enabledChk = h("input", { type: "checkbox", checked: rule.enabled !== false, title: "Rule on/off" });
      const upBtn = h("button", { type: "button", class: "mini-btn", title: "Move up", text: "↑", disabled: idx === 0 });
      const downBtn = h("button", {
        type: "button",
        class: "mini-btn",
        title: "Move down",
        text: "↓",
        disabled: idx === this._tableRules.length - 1
      });
      const delBtn = h("button", { type: "button", class: "mini-btn del", title: "Remove rule", text: "×" });
      card.appendChild(
        h("div", { class: "trule-head" }, [
          enabledChk,
          h("div", { class: "trule-title", text: rule.name ? `${idx + 1}. ${rule.name}` : `Rule ${idx + 1}` }),
          upBtn,
          downBtn,
          delBtn
        ])
      );

      const body = h("div", { class: "trule-body" });
      card.appendChild(body);

      // ---- WHEN ----
      body.appendChild(h("div", { class: "trule-label", text: "When" }));

      const fieldSel = h("select");
      if (when.field && !cols.some((c) => c.id === when.field)) {
        fieldSel.appendChild(option(when.field, when.field)); // unknown ID: keep it visible
      }
      cols.forEach((c) => fieldSel.appendChild(option(c.id, colLabel(c))));
      fieldSel.value = when.field || "";
      body.appendChild(h("div", { class: "trule-row" }, [fieldSel]));

      const opSel = h("select");
      (kind === "number" ? NUMBER_OP_LABELS : TEXT_OP_LABELS).forEach(([v, l]) =>
        opSel.appendChild(option(v, l))
      );
      opSel.value = when.op || (kind === "number" ? "gt" : "eq");

      const usesValueOnly = when.op === "between" || when.op === "in";
      const modeSel = h("select");
      modeSel.appendChild(option("value", "a value"));
      modeSel.appendChild(option("column", "another column"));
      modeSel.value = when.compareTo !== undefined && when.compareTo !== null ? "column" : "value";

      body.appendChild(
        h("div", { class: "trule-row" + (usesValueOnly ? "" : " two") }, [
          opSel,
          usesValueOnly ? null : modeSel
        ])
      );

      // value / two values / compare-to column
      if (when.op === "between") {
        const arr = Array.isArray(when.value) ? when.value : [0, 0];
        const lo = h("input", { type: "number", value: arr[0] ?? 0, placeholder: "From" });
        const hi = h("input", { type: "number", value: arr[1] ?? 0, placeholder: "To" });
        const save = () => {
          when.value = [Number(lo.value) || 0, Number(hi.value) || 0];
          commit();
        };
        lo.addEventListener("change", save);
        hi.addEventListener("change", save);
        body.appendChild(h("div", { class: "trule-row two" }, [lo, hi]));
      } else if (when.compareTo !== undefined && when.compareTo !== null && !usesValueOnly) {
        const cmpSel = h("select");
        if (when.compareTo && !sameKindOthers.some((c) => c.id === when.compareTo)) {
          cmpSel.appendChild(option(when.compareTo, when.compareTo));
        }
        sameKindOthers.forEach((c) => cmpSel.appendChild(option(c.id, colLabel(c))));
        cmpSel.value = when.compareTo || (sameKindOthers[0] ? sameKindOthers[0].id : "");
        when.compareTo = cmpSel.value;
        cmpSel.addEventListener("change", () => {
          when.compareTo = cmpSel.value;
          commit();
        });
        body.appendChild(h("div", { class: "trule-row" }, [cmpSel]));
      } else {
        const valInput =
          kind === "number"
            ? h("input", { type: "number", value: when.value ?? "", placeholder: "Value" })
            : h("input", {
                type: "text",
                value: Array.isArray(when.value) ? when.value.join(", ") : when.value ?? "",
                placeholder: when.op === "in" ? "e.g. Pass, Review" : "Text"
              });
        valInput.addEventListener("change", () => {
          when.value = kind === "number" ? (valInput.value === "" ? "" : Number(valInput.value)) : valInput.value;
          commit();
        });
        body.appendChild(h("div", { class: "trule-row" }, [valInput]));
      }

      // ---- COLOR ----
      body.appendChild(h("div", { class: "trule-label", text: "Color" }));
      const scopeSel = h("select");
      scopeSel.appendChild(option("cell", "This column's cell"));
      scopeSel.appendChild(option("columns", "Selected columns"));
      scopeSel.appendChild(option("row", "The whole row"));
      scopeSel.value = ["cell", "columns", "row"].includes(applyTo.scope) ? applyTo.scope : "cell";
      body.appendChild(h("div", { class: "trule-row" }, [scopeSel]));

      if (scopeSel.value === "columns") {
        const chosen = new Set(Array.isArray(applyTo.columns) ? applyTo.columns : []);
        const checks = h("div", { class: "col-checks" });
        cols.forEach((c) => {
          const chk = h("input", { type: "checkbox", checked: chosen.has(c.id) });
          chk.addEventListener("change", () => {
            if (chk.checked) chosen.add(c.id);
            else chosen.delete(c.id);
            applyTo.columns = cols.map((x) => x.id).filter((id) => chosen.has(id));
            commit();
          });
          checks.appendChild(h("label", { class: "checkbox-row" }, [chk, colLabel(c)]));
        });
        body.appendChild(checks);
      }

      // text color + fill (each can be cleared)
      const colorPicker = (key, title, fallback) => {
        const input = h("input", { type: "color", title, value: style[key] || fallback });
        const clear = h("button", { type: "button", class: "mini-btn", title: `No ${title.toLowerCase()}`, text: "×" });
        input.addEventListener("input", () => {
          style[key] = input.value;
          commit();
        });
        clear.addEventListener("click", () => {
          delete style[key];
          input.value = fallback;
          commit();
        });
        return h("div", { class: "col-picker-row", style: "margin:0;" }, [input, clear]);
      };
      body.appendChild(
        h("div", { class: "trule-row two", style: "margin-top:6px;" }, [
          colorPicker("color", "Text color", "#1d2d3e"),
          colorPicker("bg", "Fill color", "#ffffff")
        ])
      );

      // bold / italic / icon
      const iconSel = h("select");
      [["", "Icon"], ["▲", "▲"], ["▼", "▼"], ["●", "●"], ["★", "★"], ["⚠", "⚠"]].forEach(([v, l]) =>
        iconSel.appendChild(option(v, l))
      );
      iconSel.value = style.icon || "";
      iconSel.addEventListener("change", () => {
        if (iconSel.value) style.icon = iconSel.value;
        else delete style.icon;
        commit();
      });
      const flag = (key, label) => {
        const chk = h("input", { type: "checkbox", checked: Boolean(style[key]) });
        chk.addEventListener("change", () => {
          if (chk.checked) style[key] = true;
          else delete style[key];
          commit();
        });
        return h("label", { class: "checkbox-row", style: "margin:0;" }, [chk, label]);
      };
      body.appendChild(
        h("div", { class: "trule-row style-opts" }, [iconSel, flag("bold", "Bold"), flag("italic", "Italic")])
      );
      if (scopeSel.value === "row") {
        body.appendChild(h("div", { class: "muted", text: "Icons are skipped on whole-row rules." }));
      }

      // ---- events that change the card's shape (re-render) ----
      fieldSel.addEventListener("change", () => {
        const newKind = this._kindOf(fieldSel.value);
        when.field = fieldSel.value;
        if (newKind !== kind) {
          // different kind of column: old operator/value no longer make sense
          when.op = newKind === "text" ? "eq" : "gt";
          when.value = newKind === "text" ? "" : 0;
          delete when.compareTo;
        } else if (when.compareTo === when.field) {
          delete when.compareTo;
        }
        rerender();
      });

      opSel.addEventListener("change", () => {
        const prev = when.op;
        when.op = opSel.value;
        if (when.op === "between") {
          delete when.compareTo;
          when.value = Array.isArray(when.value) ? when.value : [0, 0];
        } else if (when.op === "in") {
          delete when.compareTo;
          when.value = Array.isArray(when.value) ? when.value.join(", ") : when.value ?? "";
        } else if (prev === "between") {
          when.value = kind === "number" ? 0 : "";
        }
        rerender();
      });

      modeSel.addEventListener("change", () => {
        if (modeSel.value === "column") {
          delete when.value;
          when.compareTo = sameKindOthers[0] ? sameKindOthers[0].id : "";
        } else {
          delete when.compareTo;
          when.value = kind === "number" ? 0 : "";
        }
        rerender();
      });

      scopeSel.addEventListener("change", () => {
        applyTo.scope = scopeSel.value;
        if (applyTo.scope === "columns" && !Array.isArray(applyTo.columns)) applyTo.columns = [];
        if (applyTo.scope !== "columns") delete applyTo.columns;
        rerender();
      });

      enabledChk.addEventListener("change", () => {
        rule.enabled = enabledChk.checked;
        card.classList.toggle("off", !enabledChk.checked);
        commit();
      });

      const move = (delta) => {
        const target = idx + delta;
        if (target < 0 || target >= this._tableRules.length) return;
        const [item] = this._tableRules.splice(idx, 1);
        this._tableRules.splice(target, 0, item);
        rerender();
      };
      upBtn.addEventListener("click", () => move(-1));
      downBtn.addEventListener("click", () => move(1));
      delBtn.addEventListener("click", () => {
        this._tableRules.splice(idx, 1);
        rerender();
      });

      return card;
    }

    // ------------------------------------------------------------------
    // Row groups & calculated rows
    //   rowGroups = { dimension, detail:"show"|"hide", subtotalLabel,
    //                 calcRows:[{ label, formula, after?, format?, style?, enabled? }] }
    // ------------------------------------------------------------------
    _bindRowGroupControls() {
      const e = this._el;
      e.rgDimension.addEventListener("change", () => {
        if (e.rgDimension.value) this._rowGroups.dimension = e.rgDimension.value;
        else delete this._rowGroups.dimension;
        this._renderRowGroups();
        this._commitRowGroups();
      });
      e.rgDetail.addEventListener("change", () => {
        if (e.rgDetail.value === "hide") this._rowGroups.detail = "hide";
        else delete this._rowGroups.detail;
        e.rgLabel.placeholder = e.rgDetail.value === "hide" ? "{group}" : "{group} Total";
        this._commitRowGroups();
      });
      e.rgLabel.addEventListener("input", () => {
        const v = e.rgLabel.value.trim();
        if (v) this._rowGroups.subtotalLabel = v;
        else delete this._rowGroups.subtotalLabel;
        this._commitRowGroups();
      });
      e.btnAddSubLevel.addEventListener("click", () => {
        this._rowGroups.subLevels = Array.isArray(this._rowGroups.subLevels) ? this._rowGroups.subLevels : [];
        const used = [this._rowGroups.dimension, ...this._rowGroups.subLevels];
        const next = this._getMergedColumns().find((c) => c.type === "dimension" && !used.includes(c.id));
        if (!next) return; // every dimension is already a level
        this._rowGroups.subLevels.push(next.id);
        this._renderRowGroups();
        this._commitRowGroups();
      });
      e.rgStartOpen.addEventListener("input", () => {
        const n = Math.floor(Number(e.rgStartOpen.value));
        if (e.rgStartOpen.value !== "" && n > 0) this._rowGroups.startOpen = n;
        else delete this._rowGroups.startOpen;
        this._commitRowGroups();
      });
      e.rgExpandable.addEventListener("change", () => {
        if (e.rgExpandable.checked) this._rowGroups.expandable = true;
        else delete this._rowGroups.expandable;
        this._commitRowGroups();
      });
      e.btnAddCalcRow.addEventListener("click", () => {
        this._rowGroups.calcRows = this._rowGroups.calcRows || [];
        this._rowGroups.calcRows.push({ label: "New row", formula: "" });
        this._renderRowGroups();
        this._commitRowGroups();
      });
      e.applyGroupsBtn.addEventListener("click", () => {
        try {
          const parsed = JSON.parse(e.rowGroupsJson.value || "{}");
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Root must be a JSON object");
          }
          this._rowGroups = parsed;
          this._renderRowGroups();
          e.groupsStatus.textContent = "Applied";
          e.groupsStatus.className = "status ok";
          this._emitProperties({ rowGroups: JSON.stringify(this._rowGroups) });
        } catch (_err) {
          e.groupsStatus.textContent = "Invalid JSON";
          e.groupsStatus.className = "status err";
        }
      });
    }

    _commitRowGroups() {
      this._el.rowGroupsJson.value = JSON.stringify(this._rowGroups, null, 2);
      this._el.groupsStatus.textContent = "Synced";
      this._el.groupsStatus.className = "status ok";
      this._emitProperties({ rowGroups: JSON.stringify(this._rowGroups) });
    }

    _renderRowGroups() {
      const e = this._el;
      const rg = this._rowGroups;

      // Group-by dropdown: dimensions only
      const dims = this._getMergedColumns().filter((c) => c.type === "dimension");
      e.rgDimension.innerHTML = "";
      e.rgDimension.appendChild(option("", "(off: no grouping)"));
      if (rg.dimension && !dims.some((c) => c.id === rg.dimension)) {
        e.rgDimension.appendChild(option(rg.dimension, rg.dimension)); // unknown ID: keep it visible
      }
      dims.forEach((c) => e.rgDimension.appendChild(option(c.id, c.label === c.id ? c.id : `${c.label} (${c.id})`)));
      e.rgDimension.value = rg.dimension || "";
      e.rgDetail.value = rg.detail === "hide" ? "hide" : "show";
      e.rgLabel.value = rg.subtotalLabel || "";
      e.rgLabel.placeholder = rg.detail === "hide" ? "{group}" : "{group} Total";
      e.rowGroupsJson.value = JSON.stringify(rg, null, 2);

      // Drill-down levels: one dropdown per "Then by" level
      const subs = Array.isArray(rg.subLevels) ? rg.subLevels : [];
      e.subLevelsList.innerHTML = "";
      subs.forEach((val, idx) => {
        const sel = h("select");
        if (val && !dims.some((c) => c.id === val)) sel.appendChild(option(val, val));
        dims.forEach((c) => sel.appendChild(option(c.id, c.label === c.id ? c.id : `${c.label} (${c.id})`)));
        sel.value = val;
        sel.addEventListener("change", () => {
          subs[idx] = sel.value;
          this._commitRowGroups();
        });
        const del = h("button", { type: "button", class: "mini-btn del", title: "Remove this level", text: "×" });
        del.addEventListener("click", () => {
          subs.splice(idx, 1);
          if (!subs.length) delete rg.subLevels;
          this._renderRowGroups();
          this._commitRowGroups();
        });
        e.subLevelsList.appendChild(
          h("div", { class: "trule-row", style: "margin-bottom:6px;align-items:center;" }, [
            h("span", { class: "muted", style: "min-width:54px;", text: "Then by" }),
            sel,
            del
          ])
        );
      });
      e.rgStartOpen.value = Number(rg.startOpen) > 0 ? String(rg.startOpen) : "";
      e.rgExpandable.checked = rg.expandable === true;

      const list = e.calcRowsList;
      list.innerHTML = "";
      const calcs = Array.isArray(rg.calcRows) ? rg.calcRows : [];
      if (!calcs.length) {
        list.appendChild(h("div", { class: "muted", style: "margin-bottom:8px;", text: "No calculated rows yet." }));
      }
      calcs.forEach((row, idx) => list.appendChild(this._buildCalcRowCard(row, idx, calcs)));
    }

    _buildCalcRowCard(row, idx, calcs) {
      row.style = row.style || {};
      const style = row.style;
      const commit = () => this._commitRowGroups();
      const rerender = () => {
        this._renderRowGroups();
        this._commitRowGroups();
      };

      const card = h("div", { class: "trule-card" + (row.enabled === false ? " off" : "") });
      const enabledChk = h("input", { type: "checkbox", checked: row.enabled !== false, title: "Row on/off" });
      const upBtn = h("button", { type: "button", class: "mini-btn", title: "Move up", text: "↑", disabled: idx === 0 });
      const downBtn = h("button", { type: "button", class: "mini-btn", title: "Move down", text: "↓", disabled: idx === calcs.length - 1 });
      const delBtn = h("button", { type: "button", class: "mini-btn del", title: "Remove row", text: "×" });
      const title = h("div", { class: "trule-title", text: row.label || `Row ${idx + 1}` });
      card.appendChild(h("div", { class: "trule-head" }, [enabledChk, title, upBtn, downBtn, delBtn]));

      const body = h("div", { class: "trule-body" });
      card.appendChild(body);

      body.appendChild(h("div", { class: "trule-label", text: "Row name" }));
      const labelInput = h("input", { type: "text", value: row.label || "", placeholder: "e.g. Net Sales" });
      labelInput.addEventListener("input", () => {
        row.label = labelInput.value;
        title.textContent = row.label || `Row ${idx + 1}`;
        commit();
      });
      body.appendChild(h("div", { class: "trule-row" }, [labelInput]));

      body.appendChild(h("div", { class: "trule-label", text: "Formula" }));
      const formulaInput = h("input", { type: "text", value: row.formula || "", placeholder: "[Gross Sales] - [Sales Costs]" });
      formulaInput.addEventListener("input", () => {
        row.formula = formulaInput.value;
        commit();
      });
      body.appendChild(h("div", { class: "trule-row" }, [formulaInput]));

      body.appendChild(h("div", { class: "trule-label", text: "Place after (group or row name, blank = at the end)" }));
      const afterInput = h("input", { type: "text", value: row.after || "", placeholder: "e.g. Sales Costs" });
      afterInput.addEventListener("input", () => {
        const v = afterInput.value.trim();
        if (v) row.after = v;
        else delete row.after;
        commit();
      });
      body.appendChild(h("div", { class: "trule-row" }, [afterInput]));

      // number format
      body.appendChild(h("div", { class: "trule-label", text: "Number format" }));
      const FORMATS = [
        ["", "Same as column"],
        ["num0", "Number, 0 decimals"],
        ["num2", "Number, 2 decimals"],
        ["pct1", "Percent of a ratio (0.25 → 25.0%)"],
        ["pctw1", "Percent, already ×100 (25 → 25.0%)"]
      ];
      const fmtSel = h("select");
      FORMATS.forEach(([v, l]) => fmtSel.appendChild(option(v, l)));
      const f = row.format || {};
      let cur = "";
      if (f.type === "percent") cur = f.scale === "ratio" ? "pct1" : "pctw1";
      else if (f.type === "number") cur = Number(f.decimals) === 2 ? "num2" : "num0";
      fmtSel.value = FORMATS.some(([v]) => v === cur) ? cur : "";
      fmtSel.addEventListener("change", () => {
        const v = fmtSel.value;
        if (v === "num0") row.format = { type: "number", decimals: 0 };
        else if (v === "num2") row.format = { type: "number", decimals: 2 };
        else if (v === "pct1") row.format = { type: "percent", decimals: 1, scale: "ratio" };
        else if (v === "pctw1") row.format = { type: "percent", decimals: 1 };
        else delete row.format;
        commit();
      });
      body.appendChild(h("div", { class: "trule-row" }, [fmtSel]));

      // style
      body.appendChild(h("div", { class: "trule-label", text: "Row style (blank = default blue)" }));
      const colorPicker = (key, titleText, fallback) => {
        const input = h("input", { type: "color", value: style[key] || fallback, title: titleText });
        const clear = h("button", { type: "button", class: "mini-btn", title: `Default ${titleText.toLowerCase()}`, text: "×" });
        input.addEventListener("input", () => { style[key] = input.value; commit(); });
        clear.addEventListener("click", () => { delete style[key]; input.value = fallback; commit(); });
        return h("div", { class: "col-picker-row", style: "margin:0;" }, [input, clear]);
      };
      body.appendChild(
        h("div", { class: "trule-row two", style: "margin-top:6px;" }, [
          colorPicker("color", "Text color", "#1d2d3e"),
          colorPicker("bg", "Fill color", "#dbe9f6")
        ])
      );
      const flag = (key, text) => {
        const chk = h("input", { type: "checkbox", checked: Boolean(style[key]) });
        chk.addEventListener("change", () => {
          if (chk.checked) style[key] = true;
          else delete style[key];
          commit();
        });
        return h("label", { class: "checkbox-row", style: "margin:0;" }, [chk, text]);
      };
      body.appendChild(h("div", { class: "trule-row style-opts" }, [flag("bold", "Bold"), flag("italic", "Italic")]));

      enabledChk.addEventListener("change", () => {
        row.enabled = enabledChk.checked;
        card.classList.toggle("off", !enabledChk.checked);
        commit();
      });
      const move = (delta) => {
        const t = idx + delta;
        if (t < 0 || t >= calcs.length) return;
        const [item] = calcs.splice(idx, 1);
        calcs.splice(t, 0, item);
        rerender();
      };
      upBtn.addEventListener("click", () => move(-1));
      downBtn.addEventListener("click", () => move(1));
      delBtn.addEventListener("click", () => {
        calcs.splice(idx, 1);
        rerender();
      });
      return card;
    }

    // ------------------------------------------------------------------
    // Sorting
    //   sortLevels = [{ field, dir:"asc"|"desc", target?:"groups", order?:[...], enabled? }]
    // ------------------------------------------------------------------
    _bindSortControls() {
      const e = this._el;
      e.btnAddSortLevel.addEventListener("click", () => {
        const first = this._getMergedColumns()[0];
        this._sortLevels.push({ field: first ? first.id : "", dir: "asc" });
        this._renderSortLevels();
        this._commitSortLevels();
      });
      e.applySortBtn.addEventListener("click", () => {
        try {
          const parsed = JSON.parse(e.sortLevelsJson.value || "[]");
          if (!Array.isArray(parsed)) throw new Error("Root must be a JSON array");
          this._sortLevels = parsed.filter((x) => x && typeof x === "object");
          this._renderSortLevels();
          e.sortStatus.textContent = "Applied";
          e.sortStatus.className = "status ok";
          this._emitProperties({ sortLevels: JSON.stringify(this._sortLevels) });
        } catch (_err) {
          e.sortStatus.textContent = "Invalid JSON";
          e.sortStatus.className = "status err";
        }
      });
    }

    _commitSortLevels() {
      this._el.sortLevelsJson.value = JSON.stringify(this._sortLevels, null, 2);
      this._el.sortStatus.textContent = "Synced";
      this._el.sortStatus.className = "status ok";
      this._emitProperties({ sortLevels: JSON.stringify(this._sortLevels) });
    }

    _renderSortLevels() {
      const e = this._el;
      e.sortLevelsJson.value = JSON.stringify(this._sortLevels, null, 2);
      const list = e.sortLevelsList;
      list.innerHTML = "";
      if (!this._sortLevels.length) {
        list.appendChild(h("div", { class: "muted", style: "margin-bottom:8px;", text: "No sorting yet: rows stay in the order SAC sends them." }));
      }
      this._sortLevels.forEach((lv, idx) => list.appendChild(this._buildSortCard(lv, idx)));
    }

    _buildSortCard(lv, idx) {
      const levels = this._sortLevels;
      const cols = this._getMergedColumns();
      const colMeta = cols.find((c) => c.id === lv.field);
      const isDim = colMeta ? colMeta.type === "dimension" : false;
      const commit = () => this._commitSortLevels();
      const rerender = () => { this._renderSortLevels(); this._commitSortLevels(); };

      const card = h("div", { class: "trule-card" + (lv.enabled === false ? " off" : "") });
      const enabledChk = h("input", { type: "checkbox", checked: lv.enabled !== false, title: "Level on/off" });
      const upBtn = h("button", { type: "button", class: "mini-btn", title: "Move up", text: "↑", disabled: idx === 0 });
      const downBtn = h("button", { type: "button", class: "mini-btn", title: "Move down", text: "↓", disabled: idx === levels.length - 1 });
      const delBtn = h("button", { type: "button", class: "mini-btn del", title: "Remove level", text: "×" });
      const label = colMeta ? colMeta.label : lv.field || "(choose a field)";
      const title = h("div", { class: "trule-title", text: `${idx + 1}. ${label} ${lv.dir === "desc" ? "↓" : "↑"}` });
      card.appendChild(h("div", { class: "trule-head" }, [enabledChk, title, upBtn, downBtn, delBtn]));
      const body = h("div", { class: "trule-body" });
      card.appendChild(body);

      body.appendChild(h("div", { class: "trule-label", text: "Sort by" }));
      const fieldSel = h("select");
      if (lv.field && !colMeta) fieldSel.appendChild(option(lv.field, lv.field)); // unknown id stays visible
      cols.forEach((c) => fieldSel.appendChild(option(c.id, `${c.label === c.id ? c.id : `${c.label} (${c.id})`} · ${c.type}`)));
      fieldSel.value = lv.field || "";
      fieldSel.addEventListener("change", () => {
        lv.field = fieldSel.value;
        const m = cols.find((c) => c.id === lv.field);
        if (!m || m.type !== "dimension") delete lv.order;
        rerender();
      });
      body.appendChild(h("div", { class: "trule-row" }, [fieldSel]));

      body.appendChild(h("div", { class: "trule-label", text: "Direction" }));
      const dirSel = h("select");
      dirSel.appendChild(option("asc", isDim ? "Ascending (A → Z, or your custom order)" : "Ascending (low → high)"));
      dirSel.appendChild(option("desc", isDim ? "Descending (Z → A, or your order reversed)" : "Descending (high → low)"));
      dirSel.value = lv.dir === "desc" ? "desc" : "asc";
      dirSel.addEventListener("change", () => {
        lv.dir = dirSel.value;
        title.textContent = `${idx + 1}. ${label} ${lv.dir === "desc" ? "↓" : "↑"}`;
        commit();
      });
      body.appendChild(h("div", { class: "trule-row" }, [dirSel]));

      body.appendChild(h("div", { class: "trule-label", text: "When row groups are on, this level sorts" }));
      const targetSel = h("select");
      targetSel.appendChild(option("rows", "The rows inside each group"));
      targetSel.appendChild(option("groups", "The groups themselves (by subtotal)"));
      targetSel.value = lv.target === "groups" ? "groups" : "rows";
      targetSel.addEventListener("change", () => {
        if (targetSel.value === "groups") lv.target = "groups";
        else delete lv.target;
        commit();
      });
      body.appendChild(h("div", { class: "trule-row" }, [targetSel]));

      if (isDim) {
        body.appendChild(h("div", { class: "trule-label", text: "Custom order (one value per line, blank = normal A–Z)" }));
        const ta = h("textarea", { spellcheck: "false", rows: "4", style: "min-height:72px;width:100%;box-sizing:border-box;", placeholder: "Pass\nReview\nFail" });
        ta.value = Array.isArray(lv.order) ? lv.order.join("\n") : "";
        ta.addEventListener("input", () => {
          const vals = ta.value.split("\n").map((v) => v.trim()).filter((v) => v !== "");
          if (vals.length) lv.order = vals;
          else delete lv.order;
          commit();
        });
        const fill = h("button", { type: "button", class: "btn", text: "Fill from data" });
        const msg = h("span", { class: "status", text: "" });
        fill.addEventListener("click", () => {
          const vals = this._columnValues[lv.field];
          if (!Array.isArray(vals) || !vals.length) {
            msg.textContent = "No values available";
            msg.className = "status err";
            return;
          }
          lv.order = vals.slice();
          ta.value = lv.order.join("\n");
          msg.textContent = `${vals.length} values`;
          msg.className = "status ok";
          commit();
        });
        body.appendChild(h("div", { class: "trule-row" }, [ta]));
        body.appendChild(h("div", { class: "btn-row" }, [fill, msg]));
      }

      enabledChk.addEventListener("change", () => {
        lv.enabled = enabledChk.checked;
        card.classList.toggle("off", !enabledChk.checked);
        commit();
      });
      const move = (delta) => {
        const to = idx + delta;
        if (to < 0 || to >= levels.length) return;
        const [item] = levels.splice(idx, 1);
        levels.splice(to, 0, item);
        rerender();
      };
      upBtn.addEventListener("click", () => move(-1));
      downBtn.addEventListener("click", () => move(1));
      delBtn.addEventListener("click", () => { levels.splice(idx, 1); rerender(); });
      return card;
    }

    _syncJsonTextarea() {
      this._el.columnConfig.value = JSON.stringify(this._configObj, null, 2);
      this._el.configStatus.textContent = "Synced";
      this._el.configStatus.className = "status ok";
    }

    _commitColumnConfig() {
      this._syncJsonTextarea();
      this._emitProperties({ columnConfig: JSON.stringify(this._configObj) });
    }

    _readTableStyle() {
      const e = this._el;
      return {
        fontFamily: e.fontFamily.value,
        fontSize: Number(e.fontSize.value) || 13,
        density: e.density.value,
        borderStyle: e.borderStyle.value,
        borderColor: e.borderColor.value,
        headerBg: e.headerBg.value,
        headerColor: e.headerColor.value,
        wrapText: e.wrapText.checked,
        negativeStyle: e.negativeStyle.value
      };
    }

    _emitProperties(extra = {}) {
      this._styleState = this._readTableStyle();
      this.dispatchEvent(
        new CustomEvent("propertiesChanged", {
          detail: {
            properties: {
              pageSize: Number(this._el.pageSize.value) || 10,
              totalsPosition: this._el.totalsPosition.value,
              showSearch: this._el.showSearch.checked,
              showExport: this._el.showExport.checked,
              stripedRows: this._el.stripedRows.checked,
              tableStyle: JSON.stringify(this._styleState),
              ...extra
            }
          }
        })
      );
    }

    // Host/preview can provide bound column metadata so the dropdown shows friendly labels.
    set availableColumns(cols) {
      this._availableColumns = Array.isArray(cols) ? cols : [];
      this._rebuildColumnDropdown();
      this._loadSelectedColumnIntoUI();
      this._renderTableRules();
      this._renderRowGroups();
      this._renderSortLevels();
    }
    get availableColumns() {
      return this._availableColumns;
    }

    set pageSize(v) {
      this._el.pageSize.value = v;
    }
    get pageSize() {
      return Number(this._el.pageSize.value) || 10;
    }

    set totalsPosition(v) {
      this._el.totalsPosition.value = v || "none";
    }
    get totalsPosition() {
      return this._el.totalsPosition.value;
    }

    set showSearch(v) {
      this._el.showSearch.checked = Boolean(v);
    }
    get showSearch() {
      return this._el.showSearch.checked;
    }

    set showExport(v) {
      this._el.showExport.checked = Boolean(v);
    }
    get showExport() {
      return this._el.showExport.checked;
    }

    set stripedRows(v) {
      this._el.stripedRows.checked = Boolean(v);
    }
    get stripedRows() {
      return this._el.stripedRows.checked;
    }

    set tableStyle(v) {
      const s = { ...DEFAULT_STYLE, ...safeParseObj(v) };
      this._styleState = s;
      const e = this._el;
      e.fontFamily.value = s.fontFamily;
      e.fontSize.value = s.fontSize;
      e.density.value = s.density;
      e.borderStyle.value = s.borderStyle;
      e.borderColor.value = s.borderColor;
      e.headerBg.value = s.headerBg;
      e.headerColor.value = s.headerColor;
      e.wrapText.checked = Boolean(s.wrapText);
      e.negativeStyle.value = s.negativeStyle;
    }
    get tableStyle() {
      return JSON.stringify(this._readTableStyle());
    }

    set columnConfig(v) {
      this._configObj = clone(safeParseObj(v));
      this._rebuildColumnDropdown();
      this._loadSelectedColumnIntoUI();
      this._syncJsonTextarea();
    }
    get columnConfig() {
      return JSON.stringify(this._configObj);
    }

    set tableRules(v) {
      this._tableRules = safeParseArr(v);
      this._renderTableRules();
      this._syncRulesJsonTextarea();
    }
    get tableRules() {
      return JSON.stringify(this._tableRules);
    }

    // SAC hands a styling panel its saved values through these two hooks (the preview page
    // uses the plain setters below instead). Both routes end up in the same setters.
    onCustomWidgetBeforeUpdate(changedProperties) {
      this._applyIncoming(changedProperties);
    }
    onCustomWidgetAfterUpdate(changedProperties) {
      this._applyIncoming(changedProperties);
    }
    _applyIncoming(changed) {
      if (!changed || typeof changed !== "object") return;
      const keys = [
        "columnList", "pageSize", "totalsPosition", "showSearch", "showExport",
        "stripedRows", "tableStyle", "columnConfig", "tableRules", "rowGroups",
        "sortLevels", "columnValues"
      ];
      keys.forEach((key) => {
        if (!(key in changed) || changed[key] === undefined) return;
        const incoming = changed[key];
        // Skip echoes of what this panel just sent, so typing isn't interrupted by a re-render.
        if (typeof incoming === "string" && incoming === this[key]) return;
        if (typeof incoming !== "string" && incoming === this[key]) return;
        if (key === "columnList") {
          console.info("[sac-custom-table styling] received column list from the table:", incoming);
        }
        this[key] = incoming;
      });
    }

    // Filled in by the table itself (SAC can't pass its data binding to this panel)
    set columnList(v) {
      let arr = [];
      try {
        arr = typeof v === "string" ? JSON.parse(v || "[]") : v;
      } catch (_e) {
        arr = [];
      }
      this.availableColumns = Array.isArray(arr) ? arr : [];
    }
    get columnList() {
      return JSON.stringify(this._availableColumns);
    }

    set sortLevels(v) {
      const arr = safeParseArr(v);
      this._sortLevels = arr.filter((x) => x && typeof x === "object");
      this._renderSortLevels();
    }
    get sortLevels() {
      return JSON.stringify(this._sortLevels);
    }
    set columnValues(v) {
      this._columnValues = safeParseObj(v);
    }
    get columnValues() {
      return JSON.stringify(this._columnValues);
    }

    set rowGroups(v) {
      this._rowGroups = safeParseObj(v);
      this._renderRowGroups();
    }
    get rowGroups() {
      return JSON.stringify(this._rowGroups);
    }
  }

  customElements.define("sac-custom-table-styling", SacCustomTableStyling);
})();
