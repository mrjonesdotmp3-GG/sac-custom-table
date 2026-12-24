# sac-custom-table: rules for Claude Code

Alec's custom SAP Analytics Cloud (SAC) table widget. Web component on Tabulator 6.3.1, hosted on GitHub Pages.
Alec is learning as he goes. Explain new things in plain words, keep answers a happy medium in length, and prefer simple.

## How we work (build mode)

This project is in **build mode**. Once a plan is approved, work freely inside it, including commits and pushes, while Alec is away.

**Stop and ask first for:**
- New decisions the plan didn't cover, or anything off-plan
- Deleting files or removing features
- Changes to `widget.json` properties (see "SAC quirks": it forces him to re-upload and re-add the widget)
- Anything that touches company data (never put any in this repo)

**Plan first, review together:** for any new feature, write a short plan with pros/cons for the real choices, review it with Alec, and wait for his go-ahead. Never jump ahead after he said he wants to review. Check he is happy before moving to the next step.

**Keep a log:** after each piece of work, add a short plain-words entry to `WORK_LOG.md` (what changed and why, newest first) so we can review it together.

Reading and exploring files, and pointing out errors or improvements, never needs asking.

## Project facts

- Files: `main.js` (the table), `styling.js` (Story Designer panel), `widget.json` (SAC manifest), `preview.html` (local demo, mock data only), `vendor/` (bundled Tabulator).
- Hosting: GitHub Pages from branch `main`, root: https://mrjonesdotmp3-gg.github.io/sac-custom-table/ . A push needs the Actions "pages build and deployment" run to go green, then SAC needs a hard refresh (Ctrl+Shift+R) or a private window.
- The repo is **public**. Mock data only, no company data, ever.
- Files use **CRLF** line endings. Keep them, so diffs in GitHub Desktop stay small.
- Features so far: table-wide conditional rules, group subtotals, calculated rows (safe formula parser, no eval), custom sorting, drill-down hierarchy (`rowGroups.subLevels`, `startOpen`, `expandable`), Excel export with colors (own .xlsx writer).
- Parked: pivot mode, integrity hash (SAC shows an "in development" notice without one), speed on very large tables (hundreds of thousands of rows), testing at volume in real SAC.

## SAC quirks learned the hard way

- SAC upload takes the `widget.json` file itself, not a URL. After changing its properties: re-download it fresh from GitHub, re-upload, and delete and re-add the widget in the story (new properties only appear on new instances).
- Do NOT add `exportCsv` / `exportExcel` methods to `widget.json`: SAC rejects them ("method body contains errors"). The export buttons live in `main.js`.
- The styling panel gets its values through `onCustomWidgetBeforeUpdate/AfterUpdate`, not just setters. The table sends its column list to the panel through the `columnList` property.
- Browser and SAC cache files for several minutes after a push. An "old behavior" report is usually a cached copy.

## Testing

There are no automated tests in this repo yet. Check changes in `preview.html` (open it from the folder) and then in real SAC. Adding a small test folder would be a good plan to propose.
