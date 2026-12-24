# Work log

Newest first. Short, plain-words notes on what changed and why.

## 2026-12-23: Drill-down hierarchy (commit 2560e33)

**What was built**
- Row groups can now nest: "Region, then Country, then Product". New `rowGroups` keys:
  - `subLevels`: the extra "Then by" dimensions, in order.
  - `startOpen`: how many levels are open when the table first loads (0 = all closed).
  - `expandable`: turns on open/close arrows even with just one group level.
- Each parent row shows its own totals above its children, with an arrow to open or close it.
- New "Expand all" and "Collapse all" buttons (only shown when the table is a tree).
- Search opens every parent while a search term is typed, so matches are never hidden.
- The grand total still counts every detail row, even ones inside closed parents.
- Excel export writes every row (closed parents included).
- Sorting can order groups at any level, by name or by a measure's subtotal.
- Styling panel: new "Drill-down levels" section with "Then by" dropdowns,
  "Levels open at start", and an "Expandable" checkbox.

**Why**
- Lets a report start as a short summary and drill in, instead of one long flat list.

**Status**
- Tested in headless Chrome. Pushed to `main`; GitHub Pages build passed.
- Not yet tested in real SAC. No `widget.json` change was needed (it all lives inside
  the existing `rowGroups` property), so no re-upload should be needed. A hard refresh is still needed.
