# Inventory

A portable laboratory inventory application for Windows. The complete desktop
host is written in Rust; the original HTML interface runs inside the Microsoft
Edge WebView2 control. Release builds run without a console window.

Current version: **1.0.32** (see [Releases](https://github.com/meowyourhead/inventory-tracker/releases)).

## Quick start

1. Download `Inventory.exe` from the
   [latest release](https://github.com/meowyourhead/inventory-tracker/releases/latest).
2. Put it in any writable folder (a local folder or a USB stick) and
   double-click it.
3. The app creates its data beside the executable and starts maximized.

No installer and no configuration file are required. For a desktop shortcut,
right-click `Inventory.exe` → **Send to → Desktop (create shortcut)**.

```
E:\Inventory\
├── Inventory.exe
├── inventory.json            created on first launch
├── inventory.lock.json       exists only while someone is editing
└── AutoBackups\              created after the first saved change
```

Keep the folder writable. If the stick is write-protected the app cannot create
`inventory.json` and shows an error dialog.

`AutoBackups\` is the default automatic-backup folder. In **Settings → Data &
backup → Automatic backups** you can choose a different folder (for example a local drive, a USB
disk or a shared path) and open it in Explorer. The choice is stored in the
inventory settings, so it is shared by every client that opens the same
`inventory.json`; use a path every client can reach.

## Updates

Inventory updates itself from this repository's GitHub Releases.
**Settings → Updates** shows the installed version, build date, latest
version and when it last checked, with a **Check for updates** button.

- With **Install automatically** on (the default, stored per computer), the
  app checks about 4 seconds after start-up and every 6 hours.
- When a newer release exists it downloads `Inventory.exe` with a progress
  bar, verifies its size and SHA-256 checksum, replaces the running exe in
  place (via the `self-replace` crate), then restarts into the new version.
  The usual close steps run first: automatic backup and lock release.
- Only the exe is replaced. `inventory.json`, `AutoBackups\` and
  `inventory.config.json` beside it are never touched.
- The exe's folder must be writable for an update to install. A computer
  without internet access keeps working; the check just reports that GitHub
  is unreachable.

### Publishing a new version

1. Bump `version` in `Cargo.toml` (for example `1.1.0`) and run `cargo check`
   to refresh `Cargo.lock`.
2. Run `powershell -NoProfile -File .\release.ps1` from the source folder.
   For a checkout in `Inventory (Rust)\rust`, the script tests and builds
   the app, then installs a SHA-256 verified copy at
   `Inventory (Rust)\Inventory.exe`. In other layouts the destination defaults to the
   checkout itself. Use `-Destination` to choose an existing folder.
   Close the deployed app first. The script leaves data and backups alone.
3. Publish both standard build files under a tag matching the version.
   The checksum file lets older clients verify the download when the GitHub
   response lacks an asset digest. Keep personal builds private.

```bat
gh release create v1.1.0 target\release\Inventory.exe target\release\Inventory.exe.sha256 --title "Inventory 1.1.0" --notes "What changed"
cargo test --locked verify_live_channel -- --ignored --nocapture
```

Running clients pick the release up on their next check.

Version 1.0.26 uses the native Windows URLMon downloader for update checks and
downloads. If an older version reports `UnknownIssuer`, close Inventory and
replace only the EXE with the latest release, keeping its filename. A manual
replacement with the public build does not carry over personal embedded fonts.

## Requirements

- Windows 10 or Windows 11, 64-bit.
- Microsoft Edge WebView2 Runtime (Evergreen). It is already present on current
  Windows 10/11 installations and on machines with Microsoft Edge. If it is
  missing, the app shows a clear message; install the runtime from
  <https://developer.microsoft.com/microsoft-edge/webview2/> and start it again.
- The first start on a machine creates the WebView2 profile in
  `%LOCALAPPDATA%\Inventory\WebView2`. Inventory data itself stays beside the
  executable.

## Features

- **Count → Separate by lot** groups receipts by lot and expiry by default.
  Click a lot number to open the editor or add a new lot. Enter each quantity
  (including zeros), then review shortages and surpluses independently.
  Shortages consume the oldest receipts in that group first. The optional
  new-lot field opens receipt details during review. Typing a replacement
  item total clears its lot breakdown. Drafts stay on the current computer.
  Scan labels during review to fill surplus details or assign shortages.
  Print scale starts at 85%. Use minus and plus to adjust it or click the
  percentage to reset it.
- **Scan → Batch** recovers an unfinished queue locally for the same user
  and inventory. Review it before confirming or use Clear to discard it.
  In a catalog item, expand **Additional barcodes** for comma-separated
  aliases. Each code identifies the same item without changing pack size.
- **Catalog → Edit item → Barcode recognition** lets you scan a label,
  select its product reference (240), GTIN (01) or customer code (241),
  and choose **Remember selected code**. Save the item to teach the
  inventory. An existing catalog number stays unchanged.
  Use **Add rule** for exceptions. For example, when the lot starts with
  AA, read (240) and remove the prefix XX. The resulting code should
  match this item's catalog number, alias or taught identifier. For a
  barcode format, use `#` for one digit and `?` for one character.
  Character positions start at 1. Test a sample before saving.
- **Settings → Scanning** previews a barcode without changing stock,
  lists configured reagents first and controls shared recognition defaults.
  Lot conditions run before other rules, followed by the reagent default,
  exact matches and global preferences. Conflicting products require a
  choice before a scan is applied. Admins can lock shared defaults and
  reagent rules in **Admin access**. Existing supplier mappings still work.
- In **Settings → Scanning → Batch by category**, select one or more
  categories and change the default identifier, custom rules, or both.
  Preview the affected reagents before applying. Changes apply once to
  current items. Taught codes and catalog numbers are preserved. Fixed
  replacement codes are specific to individual reagents.
- Expired units remain in physical balances. Routine log-out blocks them
  and quick log-out skips them. Use a stock count to record a disposal.
- **Dashboard → ⋯** includes recent cards and Clear filters. Copy codes
  from a stock card and lot numbers from expanded entries. Ctrl+N creates
  an item, Ctrl+Enter submits the focused dialog form, and Ctrl+Z uses
  Count undo or a recent eligible action outside text inputs.
- **Settings → Data & Backup** has a read-only stock health check and
  automatic snapshots after edits (default every 30 minutes, configurable
  per user and inventory). Snapshots share the 30-file retention limit.
  Batch edits, batch deletes, batch scans, counts and JSON restores require
  a successful safety copy. JSON restore shows a comparison first.

- Item catalogue, stock entries, lots, expiry dates and stock movement history.
- Catalog and history rows open their edit dialog when clicked. Per-row edit
  buttons were removed; undo, restore and remove actions remain as buttons.
- In Count, **How to count** opens a five-step guide. Use **Next** and
  **Back** or the arrow keys. Press **Esc** to exit without changing the draft.
  Rows start blank. Type the shelf quantity or press ✓ when it
  matches the system. Find or scan an item to jump to its row, filter by
  category and show All / Not counted / Differences. The count in progress is
  kept on this computer until **Review & apply** (which lists every change
  first) or **Discard count**. Past stock counts are listed below the table.
  Click **Item**, **Category**, **Catalog no.** or **System** to sort. Click
  the same heading again to reverse the order.
- **Review & apply** lets you record a surplus with its lot, expiry, log-in
  date, user and remarks. A blank lot becomes **ADJUSTMENT** and a blank
  expiry means no expiry. For a shortage, enter the amount to remove from
  each receipt or use **Use lot** to fill the remaining amount up to the
  available balance. A single receipt is prefilled for review. **Back to
  count** keeps your draft without changing stock.
- **Ctrl+F** focuses the title-bar search on every tab. It searches the
  current view by default. **Search all** groups matches across the app.
  Select an item to open its stock card, or use **Catalog** or **Count**
  to find it in that view. Switching tabs returns to local search.
- History has searchable date, action, category, item and user filters.
  **Custom date range** includes both selected dates. Choose **Newest
  first** or **Oldest first** to change the order. In History, Catalog and Categories,
  the page icon next to the page number opens **Detailed rows**, **Compact
  view** and **Continuous scrolling**. Each view remembers its own choices.
- Settings groups controls under **General**, **Appearance**, **Scanning**, **Data &
  backup**, **Admin access** and **Updates**. Search for a setting to open
  the corresponding card. Search Charts by chart or item name.
- The progress bar on an **Undo** notification counts down for 12 seconds.
  Hover over the notification to pause it and move away to resume.
- Undo stock transactions newest first for each item, across all lots.
  The app uses the time of recording, even for backdated entries. A completed
  count locks quantities through the count adjustment for every counted
  item, including exact matches. Use a new adjustment to correct stock.
  For older counts, only items with identifiable count adjustment entries
  can be protected retroactively.
- Select **Catalog** beside a stock card's title to clear Catalog filters
  and briefly highlight that item on the correct page.
- Choose **Overview** on a stock card to see total stock on hand, including
  expired units, broken down by expiry and compared with the par level.
  Each bar shows how much of the original receipt remains. **Classic** uses
  a solid bar and **Overview** uses segments coloured by expiry. Both show
  the log-in date and user. Expand a receipt for signed log-ins and log-outs.
  The **Classic** and **Overview** choice stays on this computer.
- With editing enabled, choose **Settings → Appearance → App icon** to save one of eleven
  animal portraits with the inventory. This changes the running
  window, taskbar and the launched executable in File Explorer. The folder
  must be writable. Selecting the same portrait again refreshes the file.
  The app reapplies the saved choice when a new build first starts. The
  personalized executable has a different SHA-256 from the release download.
  Verify the downloaded file before launching it.
- Saving **Inventory name** under **Settings → General** also renames
  the running Windows executable in its current folder. Existing files
  are never overwritten. Update shortcuts and reopen the renamed app
  before installing updates. The inventory data file keeps its name.
- **Print sheet** in Count previews the current search, category and count
  status in table order. Switch between **Portrait** and **Landscape**,
  browse pages or zoom in. Compact rows and Item, Category, System and Counted
  are selected by default. Choose Standard for extra writing space or select
  Catalog no. and Difference. The preview estimates A4 page breaks. Other
  paper sizes and printer margins can change pagination. The black-and-white
  sheet includes entered counts (including zero) and leaves uncounted
  cells blank. **Clear filters** shows the full inventory without changing
  the draft or sort order. **Review & apply** covers the entire draft,
  including counts hidden by filters.
- **Settings → Admin access** provides a 15-minute password session. Enable
  editing to change the initial password, register the current Windows
  account, remove accounts or select restricted settings. Under **Admin accounts**,
  enter a domain (or the local PC name) and a Windows username to add another
  user. Windows must be able to resolve the account. Registered users
  are recognized by Windows SID on launch. Sign out to use standard access
  for the rest of the session. Themes and display preferences stay available.
  Keep `inventory.access.json` alongside the inventory when moving it.
  It contains the password verifier, account list and restrictions, independent
  of data restores. The controls apply inside the app. Anyone with direct
  write access to the files can change the data or reset these restrictions.
- **Settings → General → Scan/Catalog → Show History tab** enables the optional scan
  history on this device. The main History tab is always available.
- **Scan/Catalog → Categories** starts with groups collapsed. Search by
  category, item or catalog number to expand matches. Expand a group to open stock cards, edit items,
  or click the category name to change its name or colour. **New category** starts with its first
  item. The Dashboard **⋯** menu links here. Renaming updates all items in the
  category. The dialog shows the affected count. Use **Undo** or the
  corresponding **History** entry to reverse a rename while the category
  still contains the same items. Past count records retain their original
  category names.
- Dashboard card view has a **Sort** menu (name, low stock first, least/most
  stock, expiring soonest, category). It shares the table's sort order.
- Scan/Catalog tab: choosing an item shows its open lots (earliest expiry
  first); click one to fill Lot and Expiry. Quantity has −/+ steppers and
  "By" shows who is recorded when left blank.
- **Batch Scan** keeps different lot numbers on separate rows. Repeating a
  scan for the same item and lot increases its quantity unless the expiry
  dates conflict. A matching open lot defaults to **Out**. A new lot defaults
  to **In**. Review the direction and quantity before confirming. Scans
  without a lot retain the usual default stock selection.
- The **Charts** handle at the bottom center of the Dashboard slides the chart drawer open and closed.
  The choice stays on this device for the current user and inventory.
  The separate Charts tab remains available.
- **Bars** compares balances within each category. Each segment represents
  a receipt. Hover for lot details or click a row to open its stock card.
- The icons beside Sort open the print preview, clear filters and open
  All Items. The preview uses the filtered inventory in its current sort
  order and lets you choose columns, scale, row spacing and orientation.
- **Trends** in Dashboard and All Items shows daily closing stock by item
  over one, three, six or twelve months within the global data scope.
  Each graph uses its own scale. Hover to inspect a date and quantity.
  A dashed line marks par. Current usable stock excludes expired units.
  Click a graph to open the stock card.
- Dashboard table view supports checkbox selection, a **Batch delete** button
  in the toolbar (shown only in Table view), and a compact
  single-line layout with **Balance** after **Status**. Dashboard cards use
  dense spacing and compact quantity bars. Printing (⋯ → Print) always outputs
  the compact reagent table, even from card view, with the rest of the
  interface removed.
- Catalog **Batch edit** applies category/colour, shipment task, pack, par
  level, lead time and no-expiry status to every item matching the current
  search/filter, including pages not shown, with undo.
- FEFO/FIFO quick log-out (set in **Settings → General → Quick logout
  order**), par levels and expiry warnings.
- Catalog items can be marked **No expiry**; their log-in form defaults to
  31 Dec 9999.
- Every popup dialog closes with **Esc** without saving or applying changes.
- Settings for theme, light/dark mode, font and font size. 10 themes are
  included: Glass (default), Cyberpunk, Genshin, ZZZ, Azure, Dusk, Sangria,
  Claude, Liquid and Pink. Themes saved by
  older versions (Teal, Aurora, Sunset, Lavender, Gold, Forest, Emerald,
  Crimson, Rose, Mint, Indigo, Nord, Slate) are mapped to a current theme automatically; Forest and
  Emerald now map to Liquid. Cyberpunk and Genshin are faithful
  ports of the Kanban reference artstyle: Rajdhani + Share Tech Mono with
  crimson/cyan HUD styling, and HYWenHei + Alegreya Sans with slate panels,
  cream selection rows and gold diamonds; both use their own typefaces.
  Genshin follows the game's pause menus: a hanging pennant sidebar, a dark
  title band, framed panels and pill buttons with icon medallions (light mode
  uses navy chrome). The starfield cycles through all seven elemental colours
  in shuffled order, changing at local midnight. **Blurred backdrop** adds
  soft light behind the panels. Low effects keeps only the static gradient.
  Claude pairs sans-serif controls with serif headings and item names.
  Optional personal Tiempos files in the `fonts` folder beside the EXE
  (`tiempos-headline.otf`, `tiempos-text.otf`, `tiempos-medium.otf`) override
  the bundled serif faces. For a personal portable copy, run
  `powershell -File .\release.ps1 -PersonalTiempos` with those files in
  `..\fonts`. This embeds them in the EXE under `target\personal\release`
  and installs it in the deployment folder. Standard downloads omit these
  fonts. The built-in updater verifies the download, transfers embedded
  fonts locally and checks them before replacing the EXE. Manual replacement
  with a standard download loses the embedded fonts. Keep personal builds private.
  The **stardew** theme includes original day and night pixel landscapes,
  wooden controls and the embedded Jersey 10 font ([license](fonts/Jersey10-OFL.txt)).
  ZZZ is a port of the Zenless UI component kit
  (ChrisChan13/zenless-ui): glossy black panels, hard black outlines, blue
  primary controls, checkerboard button fills, pill inputs, hazard striping,
  the 印品鸿蒙体 typeface and the ZZZ wordmark, based on
  [ChrisChan13/zenless-ui](https://github.com/ChrisChan13/zenless-ui) and its
  [component docs](https://chrischan13.github.io/zenless-ui/). Liquid follows
  Apple's [Human Interface Guidelines materials](https://developer.apple.com/design/human-interface-guidelines/materials):
  SF Pro, regular-variant blur and vibrancy, a single system-blue accent,
  specular glass rims and floating functional layers over a colourful content
  layer, with darker, thicker glass for sidebars and popovers. Cyberpunk,
  Genshin, ZZZ and Liquid open in dark mode by default when selected; the mode
  toggle still switches them to light.
- Display scale toggle (90 / 100 / 120 / 140%) that resizes and centres the
  window on the current monitor.
- Cross-machine edit lock: one editor at a time, everyone else is read-only.
  The lock heartbeat goes stale after 30 seconds of inactivity so another user
  can take over. A silent idle timer shows a "Still editing?" reminder after
  15 minutes without activity and releases editing 15 minutes later unless the
  user chooses Keep editing. Set both periods in Settings ▸ General ▸ Editing timeout.
- Dashboard charts: 6-month usage by item, a 1-month usage estimate per item
  (3/6/12-month average), expiry, top consumed, stock cover and stock level,
  with instant hover details and expandable detailed views.
- Dashboard fits one page: cards occupy a scrolling top pane (~55%) and the
  compact four-chart grid occupies the bottom (~45%). 1-month usage and Stock
  cover become two narrow, full-height columns; Expiry status and Stock level
  keep their original half-width, half-height positions stacked on the right.
  The chart row sits slightly lower with extra breathing room under the cards. 1-month usage and Stock cover place
  their search/filter/detail controls on the same row as the title, aligned to
  the chart's right edge. Low-stock cards are tinted red instead of carrying a
  separate Low stock label. Dashboard cards keep a small top gap so the hover
  lift never clips the first row.
- **Open all items** (Dashboard ⋯ menu) fills the window. Switch between
  Cards, Table, Trends and Bars without changing the dashboard layout. Search and filters stay
  pinned while the card grid or table scrolls with a visible themed scrollbar;
  a live count shows how many items match. Opening a reagent here and closing
  it returns to the same window, filters and scroll position.
- A **Charts** tab below **History** shows every chart at full-page size in a
  2×3 grid. Dashboard keeps 1-month usage, expiry, stock cover and stock level;
  6-month usage and top consumed live in Charts.
- Charts include 6-month usage, a 1-month usage estimate, expiry, top consumed,
  stock cover and stock level. The stock-level graph has a hover crosshair with
  the date, on-hand units and the last movement; all charts have expandable
  detailed views. Detailed views open in a wide, fixed-height window with the
  title, close button and controls pinned above a scrolling table. The
  1-month usage detailed view has its own item search, independent of the
  dashboard search. The Stock level detailed view is sized to its chart
  instead of filling the screen.
  **1-month usage**, **Top consumed** and **Stock cover** list only the rows
  that fit and show a `+N more…` label; Stock cover uses the same treatment.
  The **1-month usage** search box sits immediately left of its averaging
  period dropdown. **Stock level** integrates item search into its selector:
  click the selector to open a searchable item list. Stock cover and Stock
  level are sized to the same height as the 1-month usage panel.
- Custom borderless window chrome with minimize, maximize/restore and close
  buttons, plus edge/corner resizing. The title bar is a compact 42 px strip
  (no greeting or clock) with 30 px controls; every theme uses the same
  full-height 44 px window buttons flush to the top-right corner. History
  times, lock/backup times and count-sheet timestamps use a 12-hour clock with
  AM/PM.
- **Effects** in Settings → Appearance, stored per computer: **Low** turns off
  decorative overlays, backdrop blur, shadows and theme animation for slower
  computers; **Standard** shows the full theme and follows Windows' reduced
  motion setting; **Full** also runs theme animation when Windows asks for
  reduced motion. It replaces the separate Graphics and Motion override
  controls and keeps each computer's earlier choice.
- Cyberpunk/Genshin motion (HUD sweep/flicker, drifting Genshin glints). The
  Genshin background no longer follows the cursor, Genshin glints choose a new
  random position and path after every drift, and theme animation pauses while
  the window is unfocused.
- Genshin uses the `gi.zip` embedded cursor set and picks one of seven elemental
  colourways each day in light mode. All ordinary UI targets use a Genshin
  cursor, including text fields, clickable cards, chart hover areas and drag
  regions; only native window-resize edges keep resize cursors. Its action
  buttons stay off-white until hovered, then take the daily elemental colour;
  disabled controls are fully greyed. Primary buttons no longer carry a
  decorative diamond.
- Cyberpunk, Genshin and ZZZ show their wordmarks in the Settings theme grid.
- The Scan tab is sized to the current window. The catalog/history cards fill
  the remaining height, keep their page numbers pinned at the bottom, and fit
  their rows without inner scrolling; the Scan form compacts slightly on
  shorter screens.
- Native page scrollbars stay hidden on every tab. The Dashboard card pane has
  its own visible 9 px scrollbar; a large **Top** button sits at the bottom of
  that pane, just left of the scrollbar, and appears only when the cards are
  scrolled.
- Dashboard chart toggles and their saved per-chart flags were removed; all four
  dashboard charts and all six Charts-tab charts are always shown and kept up
  to date. Global data scope applies to Dashboard
  history, Scan history, usage and stock-level charts. Dashboard categories
  include all catalog items, even those with zero stock.
- Open or change the backup folder under **Automatic backups** in Settings.
- JSON backup and restore with native Windows file dialogs.
- XLSM/XLSX restoration with preview, merge/replace modes, validation and an
  automatic JSON backup before import. Ledger workbooks with placeholder
  catalog numbers (`-`, `N/A`) key items by name, so glove sizes and similar
  per-sheet items remain separate. Alinity IMS workbooks read the Master List
  catalog, item, pack, balance, expiry and par level, then take movements and
  balances from each reagent tab (catalog in B1, expiry/lot/item/log-in/log-out
  rows below) because the tab data is more current than the Master List.
- Live reload when `inventory.json` changes on disk (for example from another
  client on a shared folder).
- Automatic backups of saved changes on normal exit, newest 30 kept, in the
  configured backup folder.
- Delete-all action for clearing the data set, guarded by the edit lock and a
  typed `DELETE` confirmation. Restore asks for confirmation first.
- Interface scale and window sizing preserved from the original application.

## Where data lives

| Mode | Data folder | How to enable |
|---|---|---|
| Portable (default) | The folder containing `Inventory.exe` | Just run the exe |
| Shared folder | `dataDir` from `inventory.config.json` beside the exe | Create the config file (below) |
| Shared folder | The folder named by `INVENTORY_DATA_DIR` | Set the variable before launch (overrides the config file) |

To share one dataset between several PCs, install `Inventory.exe` locally on
each PC and put this `inventory.config.json` beside it:

```json
{ "dataDir": "\\\\server\\share\\Inventory\\data" }
```

Each PC then updates its own exe from GitHub, while all of them use the same
`inventory.json`, lock file and `AutoBackups` folder. In shared-folder mode the
folder is created if needed and must be writable. The app fails loudly instead
of starting a diverging local copy when the share is unreachable or read-only.
The folder must allow create, rename and delete. Keep client clocks
synchronised, because the edit lock heartbeat is timestamp-based.

## Building from source

Prerequisites:

- Rust stable 1.88 or newer (`rustup`).
- Visual Studio Build Tools with the Desktop development with C++ workload,
  including the Windows SDK.

```bat
powershell -NoProfile -File .\release.ps1
```

The release executable is `target\release\Inventory.exe`. The UI, icons,
fonts and cursors are embedded, so that single file is the whole app. Its
version comes from `Cargo.toml`. To publish it, see
[Publishing a new version](#publishing-a-new-version).

Development builds (`cargo run`) can check for updates but never install one.

## Project layout

| Path | Purpose |
|---|---|
| `src/main.rs` | Native window, WebView2 host, custom protocol, API dispatch |
| `src/app_name.rs` | Windows filename validation, executable rename and rollback |
| `src/exe_icon.rs` | Windows icon resources, staged file replacement and rollback |
| `src/state.rs` | Data cache, atomic saves, edit lock, auto-backups, file watcher, update orchestration |
| `src/update.rs` | GitHub Releases update channel: version check, verified download, self-replace |
| `src/xlsm.rs` | XLSM/XLSX parser (calamine); dates emitted as `YYYY-MM-DD` |
| `ui/index.html` | The whole user interface plus the `window.desk` bridge (embedded in the exe) |
| `build.rs` | Embeds the icon, version and build date into the executable |
| `AI-HANDOFF.md` | Durable context for a new AI developer |

Inventory data (`inventory.json`, `AutoBackups\`), workbooks (`*.xlsm`) and
built executables are git-ignored and never committed. The parser tests build
their own synthetic workbook.

## Notes

- Backups, restore and XLSM import use native dialogs owned by the main window.
- The app writes the JSON file atomically, so a crash or network interruption
  cannot leave a half-written `inventory.json`.
- A restore validates the file as inventory JSON before replacing the current
  data. The reader rejects files with a UTF-8 BOM.
- Inventory never writes to the WebView2 profile folder for data; deleting
  `%LOCALAPPDATA%\Inventory\WebView2` only clears the browser cache and is safe.
