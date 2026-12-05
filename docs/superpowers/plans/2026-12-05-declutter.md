# Declutter (option A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tidy the Inventory UI in place:
- a one-row Dashboard toolbar with a ⋯ menu;
- FEFO/FIFO moved to Settings;
- one Effects control;
- the dead chart-toggle code removed.

Every capability must still work.

**Architecture:** All product changes are in `ui/index.html`: markup, CSS and inline JS. Existing element IDs and their handlers are kept and moved, not rewritten. Behaviour is checked in a browser preview: a small Python server serves the real `ui/index.html` with a stubbed `/api`, and a checks module runs DOM assertions in the page.

**Tech Stack:**
- Vanilla HTML/CSS/JS in one file.
- Rust/WebView2 host (unchanged).
- Python 3 stdlib for the preview server.

**Spec:** `docs/superpowers/specs/2026-12-05-declutter-design.md`

## Global Constraints

- Preserve existing behaviour. Every action stays reachable, and the read-only Edit / Stop editing flow is unchanged.
- No change to `inventory.json` format, the `/api` contract or `src/*.rs`.
- Keep these element IDs: `#printBtn`, `#expandAll`, `#dashSearch`, `#batchDeleteBtn`, `#sortBtn`, `#colBtn`, `#qlMode`, `#genshinBlurToggle`.
- Effects levels and storage:
  - **Low**: `invGraphics=low`, `invMotionOverride=0`.
  - **Standard**: `invGraphics=high`, `invMotionOverride=0`.
  - **Full**: `invGraphics=high`, `invMotionOverride=1`.
- The Blurred backdrop row stays Genshin-only.
- No ambient glows or radial washes in any theme (AI-HANDOFF §10).
- After every task (project rule):
  - run `cargo build --release`;
  - copy `target\release\Inventory.exe` to the repo root, where the example data lives.
- `.winBtn` keeps no `:active` transform. Window-control geometry is untouched.
- The user has uncommitted work in `ui/index.html`, `src/main.rs`, `README.md` and `AI-HANDOFF.md`:
  - Do not revert it.
  - Commit only the hunks your task made: use `git add -p`, or commit after the user has committed their work.

## Review Focus

1. **Narrowest window (1080 px wide, 140% scale):** the single toolbar row wraps onto a second line without overlapping, and the search keeps at least 140 px.
2. **Read-only session:**
   - Print and Open all items in the ⋯ menu still work.
   - Batch delete stays disabled.
   - FEFO/FIFO in Settings changes the local preview but does not save, the same as today.
3. **Mixed stored effects:** a computer with `invGraphics=low` and `invMotionOverride=1` (possible today) shows **Low** selected, and nothing breaks.
4. **⋯ menu:**
   - Escape and an outside click close it.
   - Choosing Print closes it before the print dialog, so the menu never appears in the printout.
5. **Genshin:** the Blurred backdrop row is shown only on Genshin, and its help text and toast mention "Effects", not "Graphics".

---

### Task 1: Preview harness and checks module

**Files:**
- Create: `dev/preview_server.py`
- Create: `dev/ui-checks.js`
- Create: `.claude/launch.json`

**Interfaces:**
- Produces:
  - `python dev/preview_server.py [--port 8765] [--readonly] [--data PATH]`, which serves the UI at `http://localhost:8765/`.
  - `dev/ui-checks.js`, an ES module exporting `async function run(group?: string): Promise<{name:string, pass:boolean, detail?:string}[]>`. Each later task adds its checks under a group name (`toolbar`, `qlorder`, `effects`, `charts`).
  - Run it in the page with `(await import('/dev/ui-checks.js?'+Date.now())).run('toolbar')`.

- [ ] **Step 1: Write `dev/preview_server.py`**
  - Use `http.server`. Serve `/` and `/index.html` from `ui/index.html`, and `/dev/*` from `dev/`.
  - Mirror the asset map in `src/main.rs:294-312` (`/fonts/...`, `/theme/...`, `/cursors/...`, `/build/icon.png`) to the files in `fonts/`, `assets/`, `cursors/` and `zh-cn.ttf`.
  - `POST /api/<m>` returns JSON:

    | Method | Response |
    |---|---|
    | `load` | `{ok:true, data, status}`. `data` is read from `--data` (default `inventory.json` beside the repo root `Inventory.exe`). If that file is missing, use `{items:[],transactions:[],catalogLog:[],settings:{}}`. |
    | `save` | keep the body in memory only; never write it to disk. Return `{ok:true}`. |
    | `lock` | `{ok: not readonly, status}` |
    | `unlock`, `activity` | `{ok:true}` (with `status` for `unlock`) |
    | `backup-status` | `{ok:true, path:"(preview)", isDefault:true, exists:true}` |
    | `window-*`, `resize` | `{ok:true, maximized:true, width:1496, height:946}` |
    | anything else | `{ok:false, error:"preview stub"}` |

  - `status` is `{owned: not readonly, user:"preview", lock:null, dataFile:"(preview)"}`.
  - Bind to `127.0.0.1` only.
- [ ] **Step 2: Write `dev/ui-checks.js`** with `run(group)` and one smoke check in group `smoke`: `document.querySelector('#items')` exists, and `window.desk` is defined.
- [ ] **Step 3: Add `.claude/launch.json`** with the configuration `{"name":"ui-preview","runtimeExecutable":"python","runtimeArgs":["dev/preview_server.py","--port","8765"],"port":8765}`.
- [ ] **Step 4: Verify.** `preview_start {name:"ui-preview"}`, then in the page run `(await import('/dev/ui-checks.js')).run('smoke')`.
  - Expected: every check has `pass:true`.
  - Expected: the Dashboard renders cards from the example data.
  - Expected: `read_console_messages` shows no errors (failed `update-*` calls are expected and fine).
- [ ] **Step 5: Commit** `dev/`, `.claude/launch.json`: "Add browser preview harness for UI checks"

### Task 2: One-row Dashboard toolbar with ⋯ menu

**Files:**
- Modify `ui/index.html`:
  - markup `1946-1959` (`.viewBar`, `.dashSearchRow`);
  - CSS `795`, `851-852`, `1409-1410`, `1647-1650`;
  - JS `renderItems()` `2619`.
- Test: `dev/ui-checks.js` (group `toolbar`)

**Interfaces:**
- Produces:
  - `#moreBtn` (button, `aria-haspopup="menu"`, `aria-label="More actions"`);
  - `#moreMenu` (`.colPick.moreMenu`, `role="menu"`) inside a `.colWrap.moreWrap`, which contains `#printBtn` and `#expandAll` as menu rows.

- [ ] **Step 1: Write the `toolbar` checks**
  - `.dashSearchRow` no longer exists.
  - `#dashSearch`, `#batchDeleteBtn`, `#sortBtn`, `#colBtn` and `#moreBtn` are all inside `.viewBar`.
  - `#printBtn` and `#expandAll` are inside `#moreMenu`.
  - Clicking `#moreBtn` adds `.open` to `#moreMenu`. A `mousedown` on `document.body` removes it.
  - With `prefs.catView='card'` followed by `renderItems()`, `#batchDeleteBtn` has `.hide`. With `'table'` it does not.
  - Clicking `#expandAll` opens `#allModal`. Close it after the check.
- [ ] **Step 2: Run** `run('toolbar')`. Expected: the new checks fail.
- [ ] **Step 3: Implement**
  - New `.viewBar` order: `#viewToggle`, `#catFilter`, `.grow`, the search wrap, `#batchDeleteBtn`, Columns `.colWrap`, Sort `.colWrap`, `.moreWrap`.
  - Delete `.qlModeWrap` from the toolbar. Task 3 re-adds `#qlMode` in Settings, so keep the markup to hand.
  - Delete `.dashSearchRow` and its CSS.
  - Menu rows reuse the `.colPick` popover look. Drop the inline `style` on `#expandAll`. Its row label is "Open all items".
  - `#moreBtn` toggles `#moreMenu.open` and `aria-expanded`, and calls `stopPropagation`. The existing `mousedown` and `closeTransientPopups` handlers already close any `.colWrap .colPick`.
  - Add `closeTransientPopups()` before the print call in the `#printBtn` handler (`3354`). Add a close in the `#expandAll` handler too.
  - In `renderItems()`, add `$('#batchDeleteBtn').classList.toggle('hide',prefs.catView!=='table')`.
  - The search wrap flexes `1 1 220px` (min 140 px, max 340 px).
- [ ] **Step 4: Run** `run('toolbar')` and `run('smoke')`. Expected: all pass.
- [ ] **Step 5: Visual check.**
  - Themes: Glass, Genshin, ZZZ and Cyberpunk, each in light and dark.
  - Widths: 1496 and 1080 (`resize_window`).
  - Expected: one row at 1496, a clean wrap at 1080, and the menu not clipped. Take screenshots.
- [ ] **Step 6: Build, copy the exe, commit:** "Fold the dashboard toolbar into one row with a More menu"

### Task 3: Quick logout order in Settings ▸ Workspace

**Files:**
- Modify `ui/index.html`: Workspace markup `2079-2082`, CSS `1712`.
- Test: `dev/ui-checks.js` (group `qlorder`)

**Interfaces:**
- Consumes: `renderQuickLogout()` (`3804`) and the `#qlMode` click handler (`3805`), unchanged.

- [ ] **Step 1: Write the `qlorder` checks**
  - `#qlMode` is inside `#settings .workspaceCard`.
  - Clicking `[data-mode=fifo]` sets `db.settings.quickLogoutMode==='fifo'` and marks that button `.active`. Click `[data-mode=fefo]` afterwards to restore.
- [ ] **Step 2: Run** `run('qlorder')`. Expected: fail.
- [ ] **Step 3: Implement**
  - Add a third `.workspaceBlock` spanning the full grid row (`grid-column:1/-1`): `<h3 class="helpTitle">Quick logout order <helpDot/></h3>` followed by the `#qlMode` seg toggle.
  - The help text is copied verbatim from the old `.qlHelp` `data-help`.
  - Do not add the `write` class. Read-only sessions keep today's preview-without-save behaviour.
  - Delete the `.qlModeWrap`/`.qlHelp` CSS.
- [ ] **Step 4: Run** `run('qlorder')`, `run('toolbar')`, `run('smoke')`. Expected: all pass.
- [ ] **Step 5: Read-only check.** Restart the preview with `--readonly`, click FIFO, then confirm that no `POST /api/save` appears in `read_network_requests`.
- [ ] **Step 6: Build, copy the exe, commit:** "Move FEFO/FIFO to Settings as Quick logout order"

### Task 4: One Effects control

**Files:**
- Modify `ui/index.html`:
  - Appearance markup `2071-2075`;
  - CSS `1090`;
  - JS `3712-3736` and init `4304`;
  - comment `624`.
- Test: `dev/ui-checks.js` (group `effects`)

**Interfaces:**
- Produces:
  - `effectsLevel(): 'low'|'standard'|'full'`, derived from storage. `invGraphics==='low'` gives `'low'`. Otherwise `invMotionOverride==='1'` gives `'full'`. Otherwise `'standard'`.
  - `setEffectsLevel(level)`: writes both keys per Global Constraints, calls `applyGraphics()` and `applyMotion()`, rebuilds or resets the Genshin stars as the old motion handler did, re-renders the buttons and toasts once.
  - `initEffects()`: replaces `initMotion()` and `initGraphics()` in the start-up line.
  - `#effectsMode` (`.segToggle`, buttons `data-effects="low|standard|full"`).
- Keeps `motionOverrideOn()`, `graphicsQuality()`, `applyMotion()` and `applyGraphics()`. Other code calls them; strip their references to the removed controls.

- [ ] **Step 1: Write the `effects` checks**
  - For each level, `setEffectsLevel(x)` gives these `<html>` attributes:
    - `low`: `data-graphics=low`, `data-motion=auto`;
    - `standard`: `data-graphics=high`, `data-motion=auto`;
    - `full`: `data-graphics=high`, `data-motion=on`.
  - It also stores the matching `localStorage` keys, and the matching button gets `.active` and `aria-pressed=true`.
  - With `localStorage` set to `invGraphics=low` and `invMotionOverride=1`, `effectsLevel()==='low'`.
  - `#motionToggle` and `#graphicsMode` no longer exist.
  - `#genshinBlurRow` is hidden unless `data-family=genshin`.
  - Restore the original `localStorage` values at the end.
- [ ] **Step 2: Run** `run('effects')`. Expected: fail.
- [ ] **Step 3: Implement**
  - Replace the Motion override switch and the Graphics row with an "Effects" `.graphicsRow` holding `#effectsMode` and a help dot. Help text: "Low turns off decorative overlays, blur, shadows and animation for slower computers. Standard shows the full theme and follows Windows' reduce-animation setting. Full also animates when Windows asks for reduced motion. Stored on this computer only."
  - In the Blurred backdrop help text and toast, replace "Graphics is set to Low" with "Effects is set to Low".
- [ ] **Step 4: Run** `run('effects')` and all earlier groups. Expected: all pass.
- [ ] **Step 5: Visual check.**
  - Settings in Genshin, Glass and Liquid, each in light and dark.
  - Switch Low → Full → Standard on Genshin: the stars clear on Low and come back on Standard/Full.
  - No console errors.
- [ ] **Step 6: Build, copy the exe, commit:** "Replace Motion override and Graphics with one Effects control"

### Task 5: Remove the dead chart-toggle code

**Files:**
- Modify `ui/index.html`:
  - markup `1964` (`#dashTokens`);
  - CSS `1080`, `1085`, `1586` (the `#chartsPick` selectors only), `1657`;
  - JS `2374` (`PREFD.charts`), `2376` (`prefs.charts` merge), `2522`, `2624` (`renderChartsPick`), `2861` (`applyChartToggles`), `3965`, `3972`, `3983`, `4304` (`renderChartsPick()` call).
- Test: `dev/ui-checks.js` (group `charts`)

- [ ] **Step 1: Write the `charts` checks**
  - `#dashTokens` and `#chartsPick` no longer exist.
  - `typeof applyChartToggles==='undefined'` and `typeof renderChartsPick==='undefined'`.
  - After setting `prefs.charts={monthly:false}` and calling `render()` (defined at `2517`, it holds line `2522`), the `[data-panel=monthly]` panel is visible on the Dashboard (`offsetParent!==null`). Before this change an old saved flag could hide it.
  - After `go('charts')`, all six panels are visible. Go back with `go('dashboard')`.
- [ ] **Step 2: Run** `run('charts')`. Expected: fail.
- [ ] **Step 3: Implement**
  - Line `2522`: the dashboard always renders monthly, expiry, cover and stock. It still skips usage and top, which CSS `1609` hides on the Dashboard; the Charts tab renders them itself.
  - Delete the listed code.
  - The `.chartOff` CSS rules (`781`, `1628`, and the Cyberpunk counter at `256`) may stay as harmless leftovers or go. The builder decides; just leave no reference behind that breaks.
- [ ] **Step 4: Run** every group. Expected: all pass, with no console errors on Dashboard, Charts, Scan, Count, History and Settings.
- [ ] **Step 5: Build, copy the exe, commit:** "Remove the hidden chart-toggle row and per-chart flags"

### Task 6: Docs and full theme sweep

**Files:**
- Modify `AI-HANDOFF.md` §10 (the dashboard toolbar, `#dashTokens`, Graphics/Motion and FEFO bullets) and §14 (session note).
- Modify `README.md` Features: Graphics, Motion override, search row, Batch delete and FEFO/FIFO mentions.

- [ ] **Step 1: Update the docs** so they describe:
  - the one-row toolbar and ⋯ menu;
  - Batch delete in Table view only;
  - Quick logout order in Settings;
  - Effects Low/Standard/Full and its storage keys;
  - the removed chart flags.

  Remove the statements these changes make false.
- [ ] **Step 2: Sweep.** In the real exe at the repo root, run each of the 10 themes in light and dark at 100% and 140%.
  - Dashboard in cards and table views; open the ⋯ menu.
  - Print preview: only the reagent table shows.
  - All items window.
  - Batch delete with 2 items selected, then undo from the toast/history.
  - Quick logout under FEFO and FIFO.
  - All three Effects levels.
  - Read-only mode: launch a second copy, then Edit / Stop editing.

  Note anything off and fix it inside the task that owns it.
- [ ] **Step 3: Build, copy the exe, commit:** "Document the decluttered toolbar and settings"
