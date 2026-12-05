# Declutter the UI: tidy in place (design)

Date: 2026-12-05 · Status: approved 2026-12-05 · Size: small change

## Intent

Make Inventory calmer and better looking by removing clutter, without
changing what the app can do. Every capability stays reachable and works as it
does today. The layout of each screen stays the same (no restructuring).

## Goals

- Fewer controls in the Dashboard toolbar, and one less row above the cards.
- Fewer visual-effect switches in Settings.
- No dead code that silently affects the UI.

## Non-goals

- No screen restructuring: the Dashboard keeps its cards and four charts, Scan/Catalog keeps
  its History pane, the "All items" window and the Charts tab stay.
- No theme redesign, no new themes, no data-format or API change.

## Anti-goals (failure even if it "works")

- Any existing action becomes unreachable, or needs editing rights it didn't
  need before.
- A theme (any of the 10, light and dark) looks broken after the change.
- The read-only "Edit" / "Stop editing" flow changes.

## Approaches considered

- **A. Tidy what's there (chosen).** Shrink toolbars and settings and delete
  dead code; keep the layout. Low risk because the theme CSS hooks stay.
- B. Rework the busiest screens (charts only on the Charts tab, drop duplicate
  History pane and All-items window, one shared filter bar). Bigger win, but
  every theme's Dashboard styling would need re-checking. Not chosen.
- C. Full redesign. Would mean rebuilding all 10 themes. Ruled out.

## The changes

1. **Dashboard toolbar.**
   - Today: Cards/Table · category chips · FEFO/FIFO + "?" · Print · expand · Columns/Sort, then a
     second row with Search · Batch delete.
   - After: one row: Cards/Table · category chips · Search · Sort (cards) or Columns (table) ·
     **⋯ menu** (Print, Open all items in a large window) · Batch delete.
   - Sort and Columns stay as their own buttons, not inside the ⋯ menu. They
     already swap with the view, and nesting a menu inside a menu is clumsy.
   - Batch delete shows only in Table view, the only view that has selection
     checkboxes. It stays disabled until rows are selected, as today.
   - All element IDs (`#printBtn`, `#expandAll`, `#dashSearch`,
     `#batchDeleteBtn`, `#sortBtn`, `#colBtn`) are kept, so the handlers keep
     working.
2. **FEFO/FIFO moves to Settings ▸ Workspace** as "Quick logout order", with
   the same help text. It is already a shared setting
   (`settings.quickLogoutMode`), and the `#qlMode` handler is unchanged.
3. **One "Effects" control replaces Motion override + Graphics** in
   Settings ▸ Appearance:
   - **Low**: same as Graphics Low today.
   - **Standard**: Graphics High; animation follows the Windows
     reduced-motion setting.
   - **Full**: Graphics High plus Motion override on.

   This covers every meaningful combination today (on Low, motion has no
   effect). It still stores `invGraphics` / `invMotionOverride`, so existing
   per-computer choices carry over. Genshin's "Blurred backdrop" switch stays
   as is, and is only shown on Genshin.
4. **Dead code removed:**
   - The hidden chart-toggle row (`#dashTokens`, `#chartsPick`,
     `renderChartsPick`).
   - The `prefs.charts` gating. An old saved "off" flag can currently hide a
     Dashboard chart with no way to turn it back on. After this change the
     charts always render, which matches the documented intent.
   - The header **Edit** button is *not* dead: it is the read-only "take
     editing" button. It stays.
5. **Docs:** update `AI-HANDOFF.md` §10 and `README.md` for the toolbar,
   Settings and Effects changes.

## Left to the builder

- Exact styling of the ⋯ menu: reuse the existing `.colPick` popover look.
- Making the single toolbar row wrap cleanly at the narrowest supported width
  (1080 px), and how the category chips truncate or scroll if there are many.
- Verification: run the release build and check every theme in light and dark at
  100% and 140% scale. Check Dashboard (cards and table), Print, All items,
  Batch delete, quick logout under FEFO and FIFO, the Effects levels, and
  read-only mode.
