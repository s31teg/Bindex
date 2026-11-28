# Bindex design system

Version 1.0 · identity "Dot Matrix" · for builders drawing screens and engineers implementing them in Tailwind v4.

Files in this folder:

| File | What it is |
|---|---|
| `tokens.json` | The single source of truth: colours per theme, every checked contrast pair, fonts, type roles, space, radius, border, sizes, focus, motion, breakpoints. If this manual and `tokens.json` disagree, `tokens.json` wins. |
| `design-spec.md` | This manual. Rules, layout, icons, copy, and a copy-paste recipe for every component. |
| `boards/foundations.html` | Board: colour tokens with allowed uses (both themes), type roles, space, radius, border, icons, stock-state glyph. |
| `boards/components.html` | Board, 1440 × 3522: every recipe below in its states, built from the exact snippets in this file. Four bands: phone components (light), a States strip (disabled, focus-visible, error, long progress, cell states), a desktop screen at 1440 (sidebar, top bar, table, detail panel at natural height), and the dark-theme panel (scanner, sheet, rows, chips, stepper, buttons, field, map, tab bar, printer strips, action bar, toasts, capture bar). It is taller than the original 1700 px because every state is drawn at true size so the 44 / 52 / 80 px measurements can be checked on it. |
| `icons/` | The 36 Lucide icons Bindex uses, with the Bindex stroke treatment. ISC licence in `icons/LICENSE-lucide.txt`. |
| `boards/brand.html`, `boards/labels.html` | Boards for the brand marks and the printed labels. |

The boards (`boards/components.html` in particular) show the recipes as they were before amendments 27, 29 and 30: the compartment-map key there still has an "Occupied" entry and the cells show the in-stock glyph, and there are no size chips and no pictures of parts. Where a board and the amendments differ, the amendments win.

How to use the snippets: paste them inside a container that already sets `font-family:'Archivo',system-ui,sans-serif` and loads the two fonts:

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Martian+Mono:wdth,wght@75..112.5,400..800&display=swap">
```

Every snippet uses only inline `style=""` with literal light-theme values, real `<button>`, `<a href>`, `<input>` + `<label>`, and inline SVG. Each recipe also has a dark-theme snippet. Ids in the snippets (`qty-42`, `f-name`, `scan-title` ...) are examples: generate ids per instance, because one screen holds several steppers, fields and sheets and an id must be unique in the page (the boards number every id). Snippets that show a photo use `<img src="/media/items/42.jpg">`; the boards draw a flat vector stand-in in the same frame because boards cannot hold raster images.

---

## 1. Rules

Follow these literally. Each has a one-line reason.

### Do

| Do | Why |
|---|---|
| Use Index Blue (`accent`) only for (a) the thing found or selected: the part module, the selected compartment, the selected-row marker, the current stock-check step; (b) the single primary action on a screen; (c) focus rings and links. The one exception is the mark and the lockup: their blue module is the brand, the single sanctioned non-functional use of Index Blue, on every header and in the sidebar. | Blue means "here it is" or "do this". Anything else dilutes it; the logo is the brand and is never read as a state. |
| Keep exactly one primary button per screen. Everything else is secondary, ghost or danger. | One-handed use: the thumb should never have to choose between two blue buttons. |
| Show stock state with the stock-state glyph (the mark: solid module = in stock, outlined = low, empty bin = out), always next to the quantity, plus a chip for low ("LOW · MIN 10") and out ("OUT"). This holds in every list, the desktop table (the Quantity cell, 7.27) and the scan sheet. | Status never relies on hue; shape + number + word all agree. A 4 px glyph difference alone is not enough. |
| Write specs with a true multiplication sign and no spaces: `M3×5×4`, `6×3 mm`, `M2×3.5×4`. Set them in Martian Mono at width 75 with tabular figures (`spec` or `code` role). Any value set in Martian Mono follows the same rule (`35×15 mm` in a printer strip); only a running Archivo sentence may space the sign ("a 35 × 15 mm label"). | Width 75 is 0.6 em per character, so `M2×3.5×4` is 67 px at 14 px and fits a 375 px phone row; a mono value is a token, not a sentence. |
| Use Martian Mono width 87.5 only for quantities (`qtySm`, `qty`, `qtyXL`). | Large numbers need the wider, sturdier digits; spec lines need the narrow ones. |
| Make every interactive target at least 44 × 44 px; tappable list rows at least 72 px on phone (inventory rows are fixed at 80); the action bar, stepper and sheet primaries 52 px; compartment cells at least 44 × 44 px. | Garage use: gloves, one hand, a phone held at arm's length. |
| Label every compartment map with column letters (A, B, C …) on top and row numbers (1, 2, 3 …) on the left. | People find a cell by its coordinates, the same way they read a chessboard. |
| Give each location one canonical code and use it everywhere: box + compartment, and a merged compartment's code is its full range. The heat-set insert is `Box 01 / B2` on the map, in rows, chips, the scan sheet, the desktop table and MCP answers ("Box 01 / B2"); a merged compartment, such as the empty one at the bottom right of Box 01, is `Box 01 / E3-F4`. Never shorten a range to its first cell. The printed part label carries no location. | The spoken answer must match what is on screen; a range and its first cell are two different answers, and a label that states a place goes stale when the part moves. |
| Draw every stock state on the map: empty (no part), occupied, low, out (empty-bin glyph + "0", never blank) and the selected variants (selected, selected + low, selected + out). | The map is where people look for the part; "out" and "nothing here" are different facts. |
| Keep map cells at least 44 × 44 px. When `columns × 46 + 26` is wider than the content (8 or more columns on a phone), scroll the map sideways inside its frame with sticky row numbers, and open it with the found cell scrolled into view. | Shrinking 10 columns into 358 px gives 31 px cells, too small for a gloved thumb. |
| Draw compartment walls in `wall` (2 px gaps on a wall-coloured grid). | `line` is about 1.7:1 and disappears in a bright garage; `wall` is 14.8:1 (light) and 4.85:1 (dark) at worst. |
| Use flat surfaces: white label cards with a 1 px `wall` border, radius 2 / 4 / 10 only. Separate layers with a border and the scrim. | The UI is the screen-side twin of a thermal label: black, white, one blue, no depth. |
| Use body 16 px for inputs on phone. | iOS zooms the page when an input's text is smaller than 16 px. |
| Ship the global CSS in section 2 (`color-scheme`, `::placeholder`). | Inline styles cannot reach `::placeholder` or native control chrome; without it dark placeholders fall back to #757575 (3.85:1), dark select lists stay light and disabled controls are dimmed to 70 %. |
| Use an ink (`inverse`) fill only to mean "selected / current" (active tab, active sidebar item, selected segment, torch on), plus ink bars and the toast. Nothing else is ink-filled: chips are neutral (`surface2`, so PRINTED and COUNTED carry a check icon) and drawer code tiles are 1 px wall-outlined. The emphasised Scan tab is an outlined block, not a filled one. | Filled = selected. A filled chip or tile on every row would read as a selection, and two filled blocks in one tab bar would show two current tabs. |
| Mark a selected or current list row with the `accentQuiet` tint and an 8 px accent square inside the left padding, plus `aria-current="true"` (phone inventory row, drawer row) or `aria-selected="true"` (table row). | The tint alone is 1.21:1 against `surface`; the marker is 5.40:1 (light) / 3.96:1 (dark) on the tint. |
| Set `opacity:1` on every disabled select, input and button, and draw the disabled look yourself (`surface2` fill, `muted` text). | Chrome dims a disabled select and input to 70 %, which takes `muted` on `surface2` from 5.34:1 to under 4.5:1. |
| Draw the compartment-map focus ring as `outline:3px solid` focus colour, `outline-offset:2px`, with a halo `box-shadow:0 0 0 7px` in `focusHalo` and `position:relative;z-index:1`. | A ring drawn on the 2 px wall disappears on a selected cell; offset and raised, it lands on the neighbouring cells. The halo keeps it visible there: the ring is 1:1 against a selected neighbour, 1.05:1 over the dark wall and 2.32:1 over an amber cell (dark), and 6.54:1 / 5.73:1 against the halo. |
| Draw checkboxes as the custom 20 px box (`appearance:none`, 1 px `wall` border, ink fill and an `onInverse` tick when checked) inside a label at least 44 px tall. | Native checkbox borders take browser colours and can fall under 3:1. |
| Put every phone screen's single primary in the action bar (7.31) or the sheet, and set `flex:none` on fixed-height controls inside flex columns. | The thumb finds the primary in the same place on every screen, and flex-shrink never squeezes a 52 px control. |
| Use the light-theme snippets as written, and the dark snippet in each recipe for dark mode. Camera views (scanner, add-part photo) are always dark and use `scannerFrame` #7480FF for the target frame. | Literal values are unambiguous; a camera view needs a dark frame, and `accentOnInverse` is #2F3CFF in dark (2.9:1 on black). |
| Use Lucide icons from `icons/` at 24 px (20 px in dense desktop rows, 16 px inside messages), 2 px stroke, square caps, miter joins. | Square ends echo the square module; one treatment everywhere keeps the set coherent. |
| Write in sentence case, tersely, with numbers and units: "Found it. Box 01 / B2. 132 left." | People read this mid-task with a part in the other hand. |

### Don't

| Don't | Why |
|---|---|
| Don't use blue for decoration, section headers, icons, filter selections, tabs or illustrations. The mark and lockup are the only exception. | See the blue rule; the segmented control, tabs and nav use ink (`inverse`) for selection instead. |
| Don't put `warnFill` (amber) on text or a glyph, ever. Use it only as a fill behind `onWarnFill` ink. | `#F2B200` on white is 1.88:1. |
| Don't use `okGlyph` (green) for text. It is the in-stock module and the printer-ready square only. | Light `#15904A` is 4.10:1 on white and 3.17:1 on surface2: fine for a glyph, not for text. |
| Don't use `line` for anything a person must see to operate: control borders, map walls, focus. | It is a decorative hairline (1.66:1 on white). |
| Don't use light-theme `accent` on an inverse ink bar or toast; use `accentOnInverse`. | `#2F3CFF` on `#0E0F12` is 2.93:1. |
| Don't use the three-square stock meter from the direction board. | Replaced by the stock-state glyph. |
| Don't redraw, round, outline, rotate or recolour the mark beyond its three published colourways. | The mark geometry is frozen. |
| Don't add drop shadows, gradients, glass or blur, cards with a coloured left border, emoji, or exclamation marks. | They fight the label aesthetic and the calm, factual voice. |
| Don't draw a fake phone status bar or keyboard in mock-ups. | They date the mock-up and hide real safe-area behaviour. |
| Don't set any text below 12 px. | Minimum legible size at arm's length. |
| Don't put spaces around × in specs or in any Martian Mono value (`35×15 mm`), or use the letter x. | `M3×5×4` is one token; the letter x reads as a variable. Only Archivo sentences may space it. |
| Don't nest a link inside a row link. The whole inventory row is the link; chips inside it are static. | Invalid HTML and two overlapping targets. |
| Don't give an inactive tab, nav item, chip, drawer code tile or any other label an ink fill. | Ink fill is the selection signal (segmented control, sidebar, active tab); bars and toasts are the only other ink surfaces. |
| Don't print a location bar, a location or a quantity on a part label unless the part is kept in a bag (quantity only). | The label identifies the part; where it lives and how many are left change, the printed label does not (7.19). |
| Don't repeat an id in a page. Generate ids per instance. | Duplicate ids break `label for`, `aria-labelledby` and `aria-describedby`. |
| Don't leave a compartment blank when its part is at 0. | Blank means "no part assigned". |
| Don't use spacing values outside the space scale in a snippet (no 6, 10 or 14 px gaps). The only off-scale values are the two 1 px border compensations: 11 px padding in an error field (2 px border) and 11 px top padding in a list row that carries a hairline. | The 4 / 8 rhythm is the printer-dot rhythm; off-scale gaps make rows ragged. |
| Don't show a hairline-only boundary for an input, toggle or checkbox. | Controls need 3:1 against their surroundings: use `wall` or `muted`. |

---

## 2. Colour

All values live in `tokens.json` → `color.light` / `color.dark`. Token names say what the colour may be used for. Ratios below are the lowest checked pair for the token's allowed use, recomputed with the WCAG formula (`tools/contrast.py`); every pair is listed in `tokens.json` → `usage` (93 pairs, all passing: text ≥ 4.5:1, glyph ≥ 3:1).

| Token | Light | Dark | Allowed | Lowest ratio L / D | Use |
|---|---|---|---|---|---|
| `bg` | `#EDEDED` | `#0E0F12` | surface | — | Page background |
| `surface` | `#FFFFFF` | `#17181C` | surface | — | Cards, rows, fields, sheets |
| `surface2` | `#E2E2E2` | `#22242A` | surface | — | Chips, table head, disabled |
| `line` | `#C8C9CC` | `#3A3D45` | decor | — | Hairlines between rows only |
| `wall` | `#0E0F12` | `#8C9099` | glyph | 14.79 / 4.85 | Map walls, control borders |
| `ink` | `#0E0F12` | `#F1F1EE` | text | 14.79 / 11.73 | Primary text and icons |
| `muted` | `#575A60` | `#A3A6AD` | text | 5.34 / 5.44 | Secondary text, spec lines |
| `accent` | `#2F3CFF` | `#7480FF` | text | 5.05 / 4.63 | Selected, primary, links, logo |
| `onAccent` | `#FFFFFF` | `#0E0F12` | text | 6.54 / 5.73 | Text on accent |
| `accentQuiet` | `#E6E8FF` | `#262B5C` | surface | — | Selected row, with 8 px marker |
| `okGlyph` | `#15904A` | `#3DBE6E` | glyph | 3.17 / 5.55 | In-stock module, never text |
| `warnFill` | `#F2B200` | `#FFD23F` | fill only | — | LOW fills; never text or glyph |
| `onWarnFill` | `#0E0F12` | `#0E0F12` | text | 10.17 / 13.27 | Text on warnFill |
| `dangerFill` | `#9A1019` | `#F0443A` | fill only | — | OUT chip, danger button |
| `onDangerFill` | `#FFFFFF` | `#0E0F12` | text | 8.53 / 5.10 | Text on dangerFill |
| `dangerText` | `#9A1019` | `#FF5A4F` | text | 6.58 / 5.04 | Errors, OUT empty-bin glyph |
| `focus` | `#2F3CFF` | `#7480FF` | glyph | 5.59 / 5.30 | 2 px focus ring, offset 2 |
| `inverse` | `#0E0F12` | `#F1F1EE` | surface | — | Ink bars, toast, selected tab/nav |
| `onInverse` | `#FFFFFF` | `#0E0F12` | text | 19.17 / 16.94 | Text on inverse |
| `accentOnInverse` | `#7480FF` | `#2F3CFF` | text | 5.73 / 5.78 | Link or action on inverse |
| `mutedOnInverse` | `#A3A6AD` | `#575A60` | text | 7.86 / 6.11 | Secondary text on inverse |
| `scrim` | `rgba(14,15,18,0.48)` | `rgba(0,0,0,0.64)` | overlay | — | Behind sheets; camera buttons |
| `onScrim` | `#F1F1EE` | `#F1F1EE` | text, glyph | 5.91 / 5.91 on the dark camera scrim | The light cross, icon or text on a dark scrim in both themes: the remove-photo badge, the camera overlays (amendment 21) |
| `scannerFrame` | `#7480FF` | `#7480FF` | glyph | 5.73 / 5.73 | Scanner frame, both themes |
| `focusHalo` | `#FFFFFF` | `#0E0F12` | surface | — | Halo behind map focus ring |

**Adjustments to the direction board's palette (and why):**

- `dark.dangerText` is `#FF5A4F` instead of `#F0443A`. `#F0443A` measured 4.13:1 on dark `surface2` and fails text. It keeps its character (same hue, slightly lighter) and passes at 5.04:1 or better. `#F0443A` stays as `dark.dangerFill` behind ink text (5.10:1).
- `warn` became `warnFill` (fill-only) with `onWarnFill` for anything on it. Light `#F2B200` is 1.88:1 on white.
- `ok` became `okGlyph` (glyph-only). Status words stay in ink.
- New tokens: `wall` (map walls and control/card borders), `accentQuiet` (selected-row background, always with the 8 px accent square marker; text on it is `ink` 15.84:1 / 11.73:1), `inverse` / `onInverse` / `mutedOnInverse` / `accentOnInverse` (ink bars, toast, active nav, selected segment), `dangerText`, `focus`, `scrim`, `onScrim`.
- In dark, `accent` on `accentQuiet` is 3.96:1: on a selected row accent is the square marker only, never text. Dark `dangerText` on `accentQuiet` is 4.31:1: in a selected row it may be the OUT empty-bin glyph, never text.
- New token `scannerFrame` (#7480FF in both themes) for the scanner target frame: 6.27:1 on a black camera frame, 5.73:1 on dark `bg`. Overlay buttons and hint text on the camera use the dark `scrim` with `onScrim` (#F1F1EE in both themes): 5.91:1 even over a white video frame.

**Global CSS (required, outside the snippets).** Inline `style=""` cannot set pseudo-elements or the page colour scheme, so every app page ships this once:

```css
:root { color-scheme: light dark; }                /* the app follows prefers-color-scheme; no toggle */
::placeholder { color: var(--muted); opacity: 1; }  /* light #575A60: 6.92:1 on surface; dark #A3A6AD: 7.28:1 */
:disabled::placeholder { color: var(--muted); }     /* 5.34:1 / 6.36:1 on surface2 */
:disabled { opacity: 1; }                          /* Chrome dims disabled selects and inputs to 70 %: below 4.5:1 */
```

`color-scheme` makes native controls (select list, date pickers, scrollbars, autofill) follow the theme. The dark snippets also carry `color-scheme:dark` on each input, select and checkbox so a pasted snippet works on its own. The placeholder pairs are listed in `tokens.json` → `usage`.

**Map edges.** Light fills next to the walls are too close in luminance in at least one theme: dark `wall` on `accent` is 1.05:1, on `warnFill` 2.22:1; light `wall` on `accent` is 2.93:1. So a selected cell always carries a 2 px `onAccent` inset border and a low cell a 2 px `onWarnFill` inset border (5.99:1 against the dark wall). These pairs are in `usage` as decorative (wall beside the fill) and glyph (the on-colour border).

**Surface stack.** Page `bg` → `surface` cards, rows and fields → `surface2` for chips, table headers, disabled fills and the photo well. `inverse` is the only dark surface in light mode. No shadows: a 1 px `wall` border separates layers; sheets and dialogs sit on `scrim`.

---

## 3. Type

Archivo (variable, wdth 62–125, wght 100–900) for UI and headings; Martian Mono (variable, wdth 75–112.5, wght 100–800) for specs, codes and quantities, always with `font-variant-numeric:tabular-nums`. Set widths with `font-stretch` (for example `font-stretch:75%`). Minimum size 12 px.

| Role | Family | Size / line | Weight | Width | Tracking | Case | Use |
|---|---|---|---|---|---|---|---|
| `display` | Archivo | 40/44 | 800 | 87.5 | -0.01 em | sentence | Desktop only: stock-check summary and empty-state hero. Never on phone; the scan result title is h2 |
| `h1` | Archivo | 28/32 | 800 | 87.5 | -0.005 em | sentence | Top-level screen title (Inventory, Places, Check), desktop page title |
| `h2` | Archivo | 22/28 | 700 | 100 | 0 em | sentence | Item name on detail, scan result "Found it", sheet and dialog titles |
| `h3` | Archivo | 18/24 | 600 | 100 | 0 em | sentence | Card and section titles, empty-state title |
| `body` | Archivo | 16/24 | 400 | 100 | 0 em | sentence | Running text, inputs (16 px stops iOS zoom), nav items |
| `bodyStrong` | Archivo | 16/22 | 600 | 100 | 0 em | sentence | Row names, list primary line, active nav item |
| `small` | Archivo | 14/20 | 400 | 100 | 0 em | sentence | Secondary lines, breadcrumbs, help text in dense areas |
| `smallStrong` | Archivo | 14/20 | 600 | 100 | 0 em | sentence | Field labels, key names in key-value lists |
| `caption` | Archivo | 12/16 | 500 | 100 | 0.005 em | sentence | Captions, timestamps, field help, legend text |
| `captionCondensed` | Archivo | 12/16 | 500 | 75 | 0.005 em | sentence | The words in a compartment map cell: the item's name (amendment 27) |
| `capsLabel` | Archivo | 12/16 | 700 | 75 | 0.06 em | upper | Section headers, table headers, card eyebrows |
| `capsTitle` | Archivo | 16/20 | 800 | 75 | 0.04 em | upper | Inverse ink bars, drawer and box codes (D2, BOX 01) |
| `spec` | Martian Mono | 14/20 | 400 | 75 | 0 em | as typed | Spec lines: M3×5×4, 6×3 mm, 608-2RS |
| `code` | Martian Mono | 12/16 | 500 | 75 | 0 em | as typed | Product codes, location codes, axis headers, IP:port |
| `qtySm` | Martian Mono | 16/20 | 700 | 87.5 | 0 em | as typed | Quantities in desktop tables and chips of counts |
| `qty` | Martian Mono | 24/28 | 700 | 87.5 | -0.01 em | as typed | Quantity in list rows and the stepper |
| `qtyXL` | Martian Mono | 48/52 | 700 | 87.5 | -0.02 em | as typed | Quantity hero on item detail and scan result |
| `button` | Archivo | 16/20 | 600 | 100 | 0 em | sentence | Button labels, segmented control labels |
| `tab` | Archivo | 12/16 | 600 | 87.5 | 0.01 em | sentence | Bottom tab bar labels |
| `chip` | Martian Mono | 12/16 | 700 | 75 | 0.02 em | upper | Status chips: LOW · MIN 10, OUT, COUNTED |

Copy-paste CSS for each role (append a colour):

```text
display      font-size:40px;line-height:44px;font-weight:800;font-stretch:87.5%;letter-spacing:-0.01em;
h1           font-size:28px;line-height:32px;font-weight:800;font-stretch:87.5%;letter-spacing:-0.005em;
h2           font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;
h3           font-size:18px;line-height:24px;font-weight:600;font-stretch:100%;letter-spacing:0em;
body         font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;
bodyStrong   font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;
small        font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;
smallStrong  font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;
caption      font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;
captionCondensed font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0.005em;
capsLabel    font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;
capsTitle    font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;
spec         font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;
code         font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;
qtySm        font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;
qty          font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;
qtyXL        font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;
button       font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;
tab          font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;
chip         font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;
```

Rules:

- Names, headings and sentences: Archivo. Long part names never go mono, or rows wrap.
- One spec line per row in `spec` (Martian Mono 75). Codes, IP addresses, product codes, location codes and axis headers in `code`; the multiplication sign has no spaces in any of them.
- Quantities in `qty` (rows, stepper), `qtySm` (desktop tables, map cells, movements), `qtyXL` (detail and scan result). Never colour a quantity.
- `display` is desktop-only (stock-check summary, empty-state hero). The scan result title "Found it" is `h2`, like every sheet title.
- `capsLabel` (Archivo 75, 12 px, 700, caps) for section and table headers; `capsTitle` for inverse bars and drawer codes. Do not set running text in caps.
- Inputs: 16 px always (`body`, or Martian Mono 75 at 16 px for spec and code fields).

---

## 4. Space, radius, border, focus, motion

- **Space:** 0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80 px. The 4 / 8 rhythm maps to printer dots drawn at 2 px per dot. Phone gutters 16; card padding 16; gaps inside rows 12 (thumb, text, quantity), 8 inside groups (glyph and quantity, spec and chip, buttons); between sections 16–24.
- **Radius:** `sm` 2 (chips, toggle knob, grabber), `md` 4 (buttons, fields, segmented, map frame, strips, toast, photo frame), `lg` 10 (label cards, lists, sheet top corners, dialogs, label preview). Nothing else; no pills, no circles.
- **Border:** 1 px `line` = hairline between rows only. 1 px `wall` = cards, lists, fields, secondary buttons, segmented, stepper, strips. 2 px `wall` = compartment walls. 2 px `dangerText` = field in error. No shadows, no gradients.
- **Focus:** `outline:2px solid #2F3CFF;outline-offset:2px` (dark: `#7480FF`) on `:focus-visible` only. Fields and the search wrapper use `:focus-within` on the frame. Never remove an outline without this replacement. The boards show the focus state as a static outline.
- **Motion:** 120 ms (press, toggle), 200 ms (toast, content swap), 280 ms (sheet, panel slide); easing `cubic-bezier(0.2,0,0,1)`, exits `cubic-bezier(0.4,0,1,1)`. With `prefers-reduced-motion: reduce`, durations go to 0 and only opacity changes remain.
- **Pressed:** primary goes to ink fill; secondary, ghost, rows and cells go to `surface2`. No scale or ripple effects.

---

## 5. Layout

### Phone (primary)

- Design frame **390 × 844**. Side padding **16 px** (content width 358). Test every screen at 375 px too.
- **Safe areas:** the header starts below `env(safe-area-inset-top)`; the tab bar and the action bar add `env(safe-area-inset-bottom)` to their bottom padding. Never place targets in the inset.
- **Header** 56 px (phone header recipe).
- **Tab bar** 64 px + bottom inset (recipe 7.2), fixed to the bottom, on the four top-level destinations, the More screen and item detail. The active tab's icon sits in an ink block; Scan is an outlined block. Hidden in full-screen flows: add part, scanner, stock-check session, printer setup wizard.
- **Action bar** (recipe 7.31): fixed to the bottom, 77 px + inset. In flows it replaces the tab bar and adds `env(safe-area-inset-bottom)`; on item detail it sits directly above the tab bar with no inset. 52 px buttons, primary last with `flex:1`.
- **Toast** 8 px above the tab bar or action bar, 16 px side margins.
- **Bottom sheet** attaches to the bottom edge above the scrim; the tab bar is covered.
- **Lists** are label cards (1 px wall, radius 10) with hairlines between rows: inventory rows 80 px, drawer rows 72 px, movement rows 48 px. Scroll content gets bottom padding equal to the fixed bars plus 16 px.
- **Compartment maps** fill the content width; cell width = max(44, available ÷ columns). Wider boxes scroll sideways inside the map frame (recipe 7.17).
- **Camera views** (scanner, add-part photo) are full screen and always dark (recipe 7.32); controls sit inside `env(safe-area-inset-top)` / `-bottom`.

### Desktop

- Design at **1440** wide. Left **sidebar 240 px** (lockup, then Inventory, Places, Stock check, Labels, Reorder, Settings; printer chip is in the top bar, not here).
- **Top bar 64 px**: search (max 480) left; printer status chip and the Add item button right (primary on the Inventory list only).
- Content padding 24 px (32 px at ≥ 1440). Tables use 56 px rows and a 40 px header.
- **Detail panel 400 px** docked on the right at ≥ 1440; between 1024 and 1439 it overlays from the right on the scrim. Docked, the panel scrolls inside itself and never makes the page taller (7.28).
- Settings pages: one column, max 720 px, label cards stacked with 24 px gaps.

### Breakpoints

| Name | Min width | Layout |
|---|---|---|
| phone | 0 | Tab bar, single column, 16 px gutters, sheets for detail actions |
| tablet | 768 | Tab bar, 24 px gutters; list + detail split from 900 px |
| desktop | 1024 | 240 px sidebar + 64 px top bar; detail panel overlays |
| wide | 1440 | Detail panel docked at 400 px |

---

## 6. Icons

Lucide (ISC licence), copied into `icons/` with the Bindex treatment: 24 px box, `stroke-width="2"`, `stroke-linecap="square"`, `stroke-linejoin="miter"`, `stroke="currentColor"`. Decided by rendering both treatments side by side: square caps make chevrons, plus, x and the ellipsis read as cut from the same square module as the mark; round caps looked friendlier but off-brand next to it. Lucide's own `rx` corners on rectangles are kept (do not edit the paths). Inline icons get `aria-hidden="true"`; icon-only buttons carry `aria-label`.

| Icon | File | Used for |
|---|---|---|
| package | `icons/package.svg` | Inventory tab, part |
| layout-grid | `icons/layout-grid.svg` | Places tab; a cabinet, a box and a compartment |
| scan-line | `icons/scan-line.svg` | Scan tab |
| clipboard-check | `icons/clipboard-check.svg` | Check tab |
| ellipsis | `icons/ellipsis.svg` | More, overflow |
| settings | `icons/settings.svg` | Settings |
| tag | `icons/tag.svg` | Labels |
| shopping-cart | `icons/shopping-cart.svg` | Reorder |
| sliders-horizontal | `icons/sliders-horizontal.svg` | Filters |
| search | `icons/search.svg` | Search |
| x | `icons/x.svg` | Close, clear |
| plus | `icons/plus.svg` | Add, stepper + |
| minus | `icons/minus.svg` | Stepper − |
| printer | `icons/printer.svg` | Print, printer |
| camera | `icons/camera.svg` | Photo capture |
| image | `icons/image.svg` | Choose photo |
| copy | `icons/copy.svg` | Copy snippet |
| pencil | `icons/pencil.svg` | Edit |
| chevron-left | `icons/chevron-left.svg` | Back |
| chevron-right | `icons/chevron-right.svg` | Row disclosure |
| chevron-down | `icons/chevron-down.svg` | Select |
| external-link | `icons/external-link.svg` | Store page |
| refresh-cw | `icons/refresh-cw.svg` | Connection test |
| trash-2 | `icons/trash-2.svg` | Delete |
| history | `icons/history.svg` | Movements |
| check | `icons/check.svg` | Done, counted |
| map-pin | `icons/map-pin.svg` | Location; a room, a shelf and any other place |
| triangle-alert | `icons/triangle-alert.svg` | Error, out of labels |
| wifi-off | `icons/wifi-off.svg` | Printer offline |
| info | `icons/info.svg` | Info |
| flashlight | `icons/flashlight.svg` | Torch |
| wrench | `icons/wrench.svg` | Tool |
| archive | `icons/archive.svg` | A drawer |
| key-round | `icons/key-round.svg` | API tokens |
| cable | `icons/cable.svg` | MCP |
| qr-code | `icons/qr-code.svg` | Label QR |

---

## 7. Component recipes

Each recipe: what it is, its states, rules, the light snippet(s) exactly as drawn on `components.png`, then the dark snippet(s).

### 7.1 Phone header

Top of every phone screen, 56 px tall, sits directly under the safe-area inset. Top-level screens show the mark and an h1 title; pushed screens show Back, an h3 title that truncates, and up to two 44 px icon actions.

**States**

- top level: mark 24 + h1 + up to 2 icon actions
- pushed: Back + h3 (ellipsis) + up to 2 icon actions
- icon action pressed: background surface2
- focus-visible: 2 px focus ring, offset 2

**Rules**

- Every icon-only button has aria-label.
- Never more than two actions; overflow goes into ellipsis "More actions".

**Snippet (light)**

```html
<header style="display:flex;align-items:center;gap:8px;width:100%;height:56px;padding:0 4px 0 16px;box-sizing:border-box;background:#EDEDED;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Bindex" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#2F3CFF" x="90" y="90" width="60" height="60"/></svg>
<h1 style="flex:1;min-width:0;margin:0;font-size:28px;line-height:32px;font-weight:800;font-stretch:87.5%;letter-spacing:-0.005em;">Inventory</h1>
<button type="button" aria-label="Printer: ready" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg></button>
<button type="button" aria-label="Add item" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></header>
```

```html
<header style="display:flex;align-items:center;gap:4px;width:100%;height:56px;padding:0 4px;box-sizing:border-box;background:#EDEDED;color:#0E0F12">
<button type="button" aria-label="Back" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m15 18-6-6 6-6" /></svg></button>
<h1 style="flex:1;min-width:0;margin:0;font-size:18px;line-height:24px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Heat-set insert</h1>
<button type="button" aria-label="Edit" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /> <path d="m15 5 4 4" /></svg></button>
<button type="button" aria-label="More actions" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><circle cx="12" cy="12" r="1" /> <circle cx="19" cy="12" r="1" /> <circle cx="5" cy="12" r="1" /></svg></button></header>
```

<details><summary>Snippet (dark)</summary>

```html
<header style="display:flex;align-items:center;gap:8px;width:100%;height:56px;padding:0 4px 0 16px;box-sizing:border-box;background:#0E0F12;color:#F1F1EE">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Bindex" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#7480FF" x="90" y="90" width="60" height="60"/></svg>
<h1 style="flex:1;min-width:0;margin:0;font-size:28px;line-height:32px;font-weight:800;font-stretch:87.5%;letter-spacing:-0.005em;">Inventory</h1>
<button type="button" aria-label="Printer: ready" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg></button>
<button type="button" aria-label="Add item" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></header>
```

```html
<header style="display:flex;align-items:center;gap:4px;width:100%;height:56px;padding:0 4px;box-sizing:border-box;background:#0E0F12;color:#F1F1EE">
<button type="button" aria-label="Back" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m15 18-6-6 6-6" /></svg></button>
<h1 style="flex:1;min-width:0;margin:0;font-size:18px;line-height:24px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Heat-set insert</h1>
<button type="button" aria-label="Edit" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /> <path d="m15 5 4 4" /></svg></button>
<button type="button" aria-label="More actions" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><circle cx="12" cy="12" r="1" /> <circle cx="19" cy="12" r="1" /> <circle cx="5" cy="12" r="1" /></svg></button></header>
```

</details>

### 7.2 Bottom tab bar

Five destinations: Inventory, Places, Scan (centre, emphasised), Check, More. 64 px plus env(safe-area-inset-bottom). Shown on top-level screens and item detail; hidden in full-screen flows (add part, scanner, stock-check session).

**States**

- active: the icon sits in a 56×32 inverse block (ink fill, onInverse icon), label ink 700, aria-current="page". Inverse fill means "selected" everywhere in Bindex (segmented control, sidebar, active tab)
- inactive: muted icon and label, no block
- Scan (centre): a 56×32 block with a 1 px wall outline and an ink icon, label ink 600. Outlined = emphasised, filled = selected; Scan is only filled when it is the active tab
- focus-visible: 2 px focus ring inset on the tab (outline-offset:-2px), because the bar clips at the screen edge
- pressed: block background surface2 (inactive tabs)

**Rules**

- Labels always visible. Do not badge with numbers.
- Never give an inactive tab a filled block; never colour a tab blue (blue belongs to the screen's own primary).

**Snippet (light)**

```html
<nav aria-label="Main" style="display:flex;width:100%;box-sizing:border-box;background:#FFFFFF;border-top:1px solid #0E0F12;padding:0 4px env(safe-area-inset-bottom)">
<a href="/inventory" aria-current="page" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#0E0F12;font-size:12px;line-height:16px;font-weight:700;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;background:#0E0F12;color:#FFFFFF;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /> <path d="M12 22V12" /> <polyline points="3.29 7 12 12 20.71 7" /> <path d="m7.5 4.27 9 5.15" /></svg></span>Inventory</a>
<a href="/places" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#575A60;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;color:#575A60;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="7" height="7" x="3" y="3" rx="1" /> <rect width="7" height="7" x="14" y="3" rx="1" /> <rect width="7" height="7" x="14" y="14" rx="1" /> <rect width="7" height="7" x="3" y="14" rx="1" /></svg></span>Places</a>
<a href="/scan" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#0E0F12;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;border:1px solid #0E0F12;color:#0E0F12;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M3 7V5a2 2 0 0 1 2-2h2" /> <path d="M17 3h2a2 2 0 0 1 2 2v2" /> <path d="M21 17v2a2 2 0 0 1-2 2h-2" /> <path d="M7 21H5a2 2 0 0 1-2-2v-2" /> <path d="M7 12h10" /></svg></span>Scan</a>
<a href="/check" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#575A60;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;color:#575A60;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /> <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /> <path d="m9 14 2 2 4-4" /></svg></span>Check</a>
<a href="/more" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#575A60;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;color:#575A60;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><circle cx="12" cy="12" r="1" /> <circle cx="19" cy="12" r="1" /> <circle cx="5" cy="12" r="1" /></svg></span>More</a></nav>
```

<details><summary>Snippet (dark)</summary>

```html
<nav aria-label="Main" style="display:flex;width:100%;box-sizing:border-box;background:#17181C;border-top:1px solid #8C9099;padding:0 4px env(safe-area-inset-bottom)">
<a href="/inventory" aria-current="page" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:700;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;background:#F1F1EE;color:#0E0F12;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /> <path d="M12 22V12" /> <polyline points="3.29 7 12 12 20.71 7" /> <path d="m7.5 4.27 9 5.15" /></svg></span>Inventory</a>
<a href="/places" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;color:#A3A6AD;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="7" height="7" x="3" y="3" rx="1" /> <rect width="7" height="7" x="14" y="3" rx="1" /> <rect width="7" height="7" x="14" y="14" rx="1" /> <rect width="7" height="7" x="3" y="14" rx="1" /></svg></span>Places</a>
<a href="/scan" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;border:1px solid #8C9099;color:#F1F1EE;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M3 7V5a2 2 0 0 1 2-2h2" /> <path d="M17 3h2a2 2 0 0 1 2 2v2" /> <path d="M21 17v2a2 2 0 0 1-2 2h-2" /> <path d="M7 21H5a2 2 0 0 1-2-2v-2" /> <path d="M7 12h10" /></svg></span>Scan</a>
<a href="/check" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;color:#A3A6AD;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /> <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /> <path d="m9 14 2 2 4-4" /></svg></span>Check</a>
<a href="/more" style="flex:1;min-width:44px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:4px;text-decoration:none;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:600;font-stretch:87.5%;letter-spacing:0.01em;"><span style="display:flex;align-items:center;justify-content:center;width:56px;height:32px;box-sizing:border-box;border-radius:4px;color:#A3A6AD;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><circle cx="12" cy="12" r="1" /> <circle cx="19" cy="12" r="1" /> <circle cx="5" cy="12" r="1" /></svg></span>More</a></nav>
```

</details>

### 7.3 Search field

48 px field with a leading search icon, a live result count and a 44 px clear button. Input text is 16 px so iOS does not zoom.

**States**

- empty: placeholder "Name, spec or code", no count, no clear button
- typing: count in code role, clear visible
- focus: implement as :focus-within on the wrapper (2 px focus ring, offset 2)

**Rules**

- The visually hidden label stays in the markup.

**Snippet (light)**

```html
<div style="display:flex;align-items:center;gap:8px;width:100%;height:48px;padding-left:12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#575A60" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21 21-4.34-4.34" /> <circle cx="11" cy="11" r="8" /></svg>
<label for="inv-search" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Search inventory</label>
<input id="inv-search" type="search" value="m3" placeholder="Name, spec or code" autocomplete="off" style="flex:1;min-width:0;height:44px;padding:0;border:0;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">4 results</span>
<button type="button" aria-label="Clear search" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;align-items:center;gap:8px;width:100%;height:48px;padding-left:12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#A3A6AD" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21 21-4.34-4.34" /> <circle cx="11" cy="11" r="8" /></svg>
<label for="inv-search" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Search inventory</label>
<input id="inv-search" type="search" value="m3" placeholder="Name, spec or code" autocomplete="off" style="flex:1;min-width:0;height:44px;padding:0;border:0;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;color-scheme:dark;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">4 results</span>
<button type="button" aria-label="Clear search" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
```

</details>

### 7.4 Filter chips / segmented control

One row of equal-width toggle buttons inside a 1 px wall frame. Inventory filters: All / Parts / Tools / Low n / Out n (five segments, see amendment 18).

**States**

- selected: inverse fill (ink) with onInverse text, aria-pressed="true"
- unselected: surface with ink text
- focus-visible: focus ring on the button

**Rules**

- Selection here is ink, not blue: blue is reserved for the found item and the one primary.
- Max 4 segments on a phone, with one exception: the inventory filter has five (amendment 18).

**Snippet (light)**

```html
<div role="group" aria-label="Filter inventory" style="display:flex;width:100%;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;overflow:hidden;background:#FFFFFF">
<button type="button" aria-pressed="true" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;background:#0E0F12;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">All</button>
<button type="button" aria-pressed="false" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;border-left:1px solid #0E0F12;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Parts</button>
<button type="button" aria-pressed="false" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;border-left:1px solid #0E0F12;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Tools</button>
<button type="button" aria-pressed="false" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;border-left:1px solid #0E0F12;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Low 2</button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div role="group" aria-label="Filter inventory" style="display:flex;width:100%;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;overflow:hidden;background:#17181C">
<button type="button" aria-pressed="true" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;background:#F1F1EE;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">All</button>
<button type="button" aria-pressed="false" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;border-left:1px solid #8C9099;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Parts</button>
<button type="button" aria-pressed="false" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;border-left:1px solid #8C9099;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Tools</button>
<button type="button" aria-pressed="false" style="flex:1;min-width:44px;height:44px;padding:0 8px;border:0;border-left:1px solid #8C9099;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Low 2</button></div>
```

</details>

### 7.5 Inventory row (part and tool; in stock, low, out)

A whole-row link, 80 px tall (min-height 80, padding 12 / 16, gap 12), inside a label-card list. Left: 48 px photo frame. Middle: name (bodyStrong, one line, ellipsis) and a second line that wraps: spec (spec role, muted) plus location chip for parts, or the location path (small, muted, ellipsis) for tools. Right column, top-aligned with the name: stock-state glyph 20 + quantity in the qty role in a fixed 3ch right-aligned box (so glyphs form one column down the list), and the chip slot under it.

**States**

- in stock: glyph solid module, chip slot empty
- low: glyph outlined module + warn chip "LOW · MIN n" (parts only)
- out: empty-bin glyph in dangerText + danger chip "OUT"
- selected (multi-select or current on tablet): background accentQuiet plus an 8 px accent square marker centred in the 16 px left padding (position:absolute;left:4px), aria-current="true" on the link. The tint alone is about 1.2:1 against surface, so the marker carries the state (accent on accentQuiet 5.40:1 light, 3.96:1 dark)
- pressed: background surface2
- focus-visible: 2 px focus ring inset (outline-offset:-2px), because the list clips its corners

**Rules**

- A row is at least 80 px whether or not it has a chip (min-height): 12 + 56 (glyph/qty 28 + 4 + chip 24) + 12, and taller when its second line wraps. Rows after the first carry the 1 px hairline inside those 80 px (padding-top 11). Rows stay on the 8 px rhythm.
- Line 2 wraps (flex-wrap, gap 8 across and 4 down): spec, then the location chip. The spec is never cut: it wraps inside its line when it has nothing to break at. The chip may be as wide as the line and then cuts its own text with an ellipsis, but its "+n" (the item is in more places) is a separate part that is never cut. The right column (glyph, quantity, state chip) never shrinks, so the LOW chip never sits over the place chip, down to a 320 px phone.
- The state in a row is the item's: its total in every place against its minimum, as Inventory judges it. A row on a place page shows the quantity in that place with the item's state, so a place that holds 0 of an item that is in stock elsewhere shows 0 and no OUT chip (amendment 21).
- Rows are separated by 1 px line hairlines; the list has a 1 px wall border and radius 10.
- Quantities up to 999 fit the 3ch box. If any quantity in the list reaches 1000, set min-width:4ch on every row of that list so the glyphs stay in one column.
- Never colour the quantity; the glyph and chip carry the state.
- Tools have no minimum: a tool row shows the in-place glyph and its quantity, never a LOW chip.
- The marker is the same 8 px accent square the desktop table uses (7.27); the first row of the snippet is drawn selected.

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;width:100%;box-sizing:border-box;border:1px solid #0E0F12;border-radius:10px;overflow:hidden;background:#FFFFFF">
<a href="/items/42" aria-current="true" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:12px 16px;background:#E6E8FF;color:#0E0F12;text-decoration:none;"><span aria-hidden="true" style="position:absolute;left:4px;top:50%;margin-top:-4px;display:block;width:8px;height:8px;background:#2F3CFF"></span><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Heat-set insert</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">M3×5×4</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">132</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #C8C9CC;background:#FFFFFF;color:#0E0F12;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Socket cap screw</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">M3×23</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / A1</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">6</span></span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F2B200;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #C8C9CC;background:#FFFFFF;color:#0E0F12;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Button head screw</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">M3×12</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / C2</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">0</span></span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#9A1019;color:#FFFFFF;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #C8C9CC;background:#FFFFFF;color:#0E0F12;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Hex nut</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">M3</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / D1</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">210</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #C8C9CC;background:#FFFFFF;color:#0E0F12;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">2.5 mm hex driver</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Tool cabinet / Drawer 2</span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">1</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #C8C9CC;background:#FFFFFF;color:#0E0F12;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Flush cutters</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Tool cabinet / Drawer 3</span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">1</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #C8C9CC;background:#FFFFFF;color:#0E0F12;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Digital calipers 150 mm</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Tool cabinet / Drawer 4</span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">1</span></span></span></a></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;width:100%;box-sizing:border-box;border:1px solid #8C9099;border-radius:10px;overflow:hidden;background:#17181C">
<a href="/items/42" aria-current="true" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:12px 16px;background:#262B5C;color:#F1F1EE;text-decoration:none;"><span aria-hidden="true" style="position:absolute;left:4px;top:50%;margin-top:-4px;display:block;width:8px;height:8px;background:#7480FF"></span><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Heat-set insert</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">M3×5×4</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">132</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #3A3D45;background:#17181C;color:#F1F1EE;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Socket cap screw</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">M3×23</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / A1</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#F1F1EE" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">6</span></span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#FFD23F;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #3A3D45;background:#17181C;color:#F1F1EE;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Button head screw</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">M3×12</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / C2</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">0</span></span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F0443A;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #3A3D45;background:#17181C;color:#F1F1EE;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Hex nut</span><span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">M3</span><span style="display:flex;flex:none"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / D1</span></span></span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">210</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #3A3D45;background:#17181C;color:#F1F1EE;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">2.5 mm hex driver</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Tool cabinet / Drawer 2</span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">1</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #3A3D45;background:#17181C;color:#F1F1EE;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Flush cutters</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Tool cabinet / Drawer 3</span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">1</span></span></span></a>
<a href="/items/42" style="position:relative;display:flex;align-items:center;gap:12px;min-height:80px;box-sizing:border-box;padding:11px 16px 12px;border-top:1px solid #3A3D45;background:#17181C;color:#F1F1EE;text-decoration:none;"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span><span style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Digital calipers 150 mm</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Tool cabinet / Drawer 4</span></span><span style="display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:4px;flex:none;align-self:stretch"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;min-width:3ch;text-align:right">1</span></span></span></a></div>
```

</details>

### 7.6 Stock-state glyph (20 and 24 px)

The Bindex mark at small size. 20 px = the mark drawn at 16 px (2 px units) centred in a 20 px box; 24 px = the mark at 3 px units. Always next to the quantity.

**States**

- in stock: ink bin + solid okGlyph module
- low: ink bin + outlined ink module (1 px at 1×)
- out: empty bin in dangerText

**Rules**

- Use only these SVGs; never redraw or round them.
- role="img" with aria-label carries the state for screen readers.
- Do not use the three-square meter from the direction board.

**Snippet (light)**

```html
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M100 100V140H140V100Z"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg>
```

<details><summary>Snippet (dark)</summary>

```html
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#F1F1EE" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#F1F1EE" fill-rule="evenodd" d="M90 90H150V150H90Z M100 100V140H140V100Z"/></svg>
```

```html
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg>
```

</details>

### 7.7 Status chips

24 px tall, radius 2, chip role (Martian Mono 75, 12 px, 700, caps).

**States**

- warn: warnFill + onWarnFill, "LOW · MIN 10"
- danger: dangerFill + onDangerFill, "OUT"
- neutral: surface2 + ink, optional 14 px icon, "COUNTED" and "PRINTED" (both with the check icon)

**Rules**

- Chips are not buttons. If it is tappable it is a button with a 44 px target.
- No chip ever has an ink fill: ink fill means selected or current (and ink bars and toasts). A completed state such as PRINTED is neutral with a check icon.

**Snippet (light)**

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F2B200;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span>
```

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#9A1019;color:#FFFFFF;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span>
```

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">
<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0E0F12" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg>COUNTED</span>
```

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">
<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0E0F12" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg>PRINTED</span>
```

<details><summary>Snippet (dark)</summary>

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#FFD23F;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span>
```

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F0443A;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span>
```

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">
<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#F1F1EE" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg>COUNTED</span>
```

```html
<span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">
<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#F1F1EE" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg>PRINTED</span>
```

</details>

### 7.8 Location chip and location breadcrumb

Location chip: code role on surface2, radius 2, 24 px. A location code is box + compartment, and a merged compartment's identity is its full range: the heat-set insert lives in "Box 01 / B2"; the merged compartment at the bottom right of Box 01 is "Box 01 / E3-F4", never "Box 01 / E3". The same string appears on the map, in every list, in sheets, in the detail panel, in sentences and in MCP answers. The printed part label does not carry a location at all (7.19). Breadcrumb: the place path as links (accent, underlined) with the current place in ink. Each link is exactly as wide as its text, so the first link starts flush with the text of the card around it. Its 44 × 44 px target is a pseudo-element centred on the text (at least 44 px wide, the 44 px height of the row) that does not widen the layout. The space either side of every "/" is the same, 16 px, which is what lets two one-letter links keep separate 44 px targets (amendment 22).

**States**

- chip: static
- breadcrumb link: accent + underline; current: ink 600, aria-current="location"
- focus-visible on links: focus ring

**Rules**

- Never shorten a range to its first cell. A single compartment is one cell code (B2); a merged one is first cell, hyphen, last cell, top-left to bottom-right (E3-F4).
- Separators are "/" in muted, aria-hidden.
- Each crumb link is exactly as wide as its text and never shrinks below it. Its 44 × 44 px target is a pseudo-element centred on the text (w-full, at least 44 px wide, inset top and bottom), so a short crumb such as "B2" is inside its target without the target widening the row. The gap either side of every "/" is one constant, 16 px, in the list and in each unit; with 16 px two one-letter links each keep a 44 px target without lying over each other (amendment 22). The HTML snippets below show the 44 px height only.
- The breadcrumb is as wide as its content, at most the width of its container. Beside a button (the item page's Location card, with Move) it sits in a wrapping row: when the whole path fits on one line beside the button they share the line; when it does not, the path takes a line of its own at the card's full width and the button goes below it, left-aligned with the path. No width breakpoint decides this. Only a path longer than the card wraps inside itself. A part kept in several places has one such row for every place, the path beside that place's quantity, laid out by the same rule: the path and the quantity share the line when the whole path fits beside the quantity, and when it does not the path takes the line and the quantity drops below it, at the right end of the card (the quantity keeps one edge at every width; a button such as Move goes to the left). The quantity never lies over the path.

**Snippet (light)**

```html
<span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span>
```

```html
<span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 03 / A1</span>
```

```html
<span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / E3-F4</span>
```

```html
<nav aria-label="Location">
<ol style="display:flex;flex-wrap:wrap;align-items:center;margin:0;padding:0;list-style:none">
<li style="display:flex;align-items:center">
<a href="/places/1" style="display:inline-flex;align-items:center;min-height:44px;padding:0 2px;color:#2F3CFF;text-decoration:underline;text-underline-offset:3px;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Garage</a><span aria-hidden="true" style="padding:0 4px;color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">/</span></li>
<li style="display:flex;align-items:center">
<a href="/places/2" style="display:inline-flex;align-items:center;min-height:44px;padding:0 2px;color:#2F3CFF;text-decoration:underline;text-underline-offset:3px;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Tool cabinet</a><span aria-hidden="true" style="padding:0 4px;color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">/</span></li>
<li style="display:flex;align-items:center">
<a href="/places/12" aria-current="location" style="display:inline-flex;align-items:center;min-height:44px;padding:0 2px;color:#0E0F12;text-decoration:none;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Drawer 2</a></li></ol></nav>
```

<details><summary>Snippet (dark)</summary>

```html
<span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span>
```

```html
<span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 03 / A1</span>
```

```html
<span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / E3-F4</span>
```

```html
<nav aria-label="Location">
<ol style="display:flex;flex-wrap:wrap;align-items:center;margin:0;padding:0;list-style:none">
<li style="display:flex;align-items:center">
<a href="/places/1" style="display:inline-flex;align-items:center;min-height:44px;padding:0 2px;color:#7480FF;text-decoration:underline;text-underline-offset:3px;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Garage</a><span aria-hidden="true" style="padding:0 4px;color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">/</span></li>
<li style="display:flex;align-items:center">
<a href="/places/2" style="display:inline-flex;align-items:center;min-height:44px;padding:0 2px;color:#7480FF;text-decoration:underline;text-underline-offset:3px;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Tool cabinet</a><span aria-hidden="true" style="padding:0 4px;color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">/</span></li>
<li style="display:flex;align-items:center">
<a href="/places/12" aria-current="location" style="display:inline-flex;align-items:center;min-height:44px;padding:0 2px;color:#F1F1EE;text-decoration:none;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Drawer 2</a></li></ol></nav>
```

</details>

### 7.9 Quantity stepper and quick amounts

Stepper: 52 px, minus and plus buttons 52×50 with a numeric input in the qty role between them. Quick amounts: 44 px grid of signed amounts in Martian Mono (true minus sign).

**States**

- default
- at 0: minus button disabled (disabled attribute, surface2 fill, muted icon); plus stays live
- input focus: focus ring on the stepper frame (:focus-within)
- quick amount pressed: surface2
- quick amount that would go below 0: disabled like the minus button

**Rules**

- Every change shows a toast with Undo.
- Quick amounts are per item type: parts −5 −1 +1 +10 +50; tools −1 +1.
- The frame is flex:none so it never shrinks below 52 px inside a column.

**Snippet (light)**

```html
<div style="display:flex;align-items:stretch;width:100%;height:52px;flex:none;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;overflow:hidden;background:#FFFFFF">
<button type="button" aria-label="Remove 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#FFFFFF;color:#0E0F12;cursor:pointer;border-right:1px solid #0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /></svg></button>
<label for="qty-42" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Quantity</label>
<input id="qty-42" type="text" inputmode="numeric" value="132" style="flex:1;min-width:0;height:50px;padding:0;border:0;text-align:center;background:transparent;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;">
<button type="button" aria-label="Add 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#FFFFFF;color:#0E0F12;cursor:pointer;border-left:1px solid #0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></div>
```

```html
<div style="display:flex;align-items:stretch;width:100%;height:52px;flex:none;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;overflow:hidden;background:#FFFFFF">
<button type="button" disabled aria-label="Remove 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#FFFFFF;color:#0E0F12;cursor:pointer;background:#E2E2E2;color:#575A60;cursor:not-allowed;opacity:1;border-right:1px solid #0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /></svg></button>
<label for="qty-42" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Quantity</label>
<input id="qty-42" type="text" inputmode="numeric" value="0" style="flex:1;min-width:0;height:50px;padding:0;border:0;text-align:center;background:transparent;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;">
<button type="button" aria-label="Add 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#FFFFFF;color:#0E0F12;cursor:pointer;border-left:1px solid #0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></div>
```

```html
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(5,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+10</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;align-items:stretch;width:100%;height:52px;flex:none;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;overflow:hidden;background:#17181C">
<button type="button" aria-label="Remove 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#17181C;color:#F1F1EE;cursor:pointer;border-right:1px solid #8C9099">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /></svg></button>
<label for="qty-42" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Quantity</label>
<input id="qty-42" type="text" inputmode="numeric" value="132" style="flex:1;min-width:0;height:50px;padding:0;border:0;text-align:center;background:transparent;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;color-scheme:dark;">
<button type="button" aria-label="Add 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#17181C;color:#F1F1EE;cursor:pointer;border-left:1px solid #8C9099">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></div>
```

```html
<div style="display:flex;align-items:stretch;width:100%;height:52px;flex:none;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;overflow:hidden;background:#17181C">
<button type="button" disabled aria-label="Remove 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#17181C;color:#F1F1EE;cursor:pointer;background:#22242A;color:#A3A6AD;cursor:not-allowed;opacity:1;border-right:1px solid #8C9099">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /></svg></button>
<label for="qty-42" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Quantity</label>
<input id="qty-42" type="text" inputmode="numeric" value="0" style="flex:1;min-width:0;height:50px;padding:0;border:0;text-align:center;background:transparent;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;color-scheme:dark;">
<button type="button" aria-label="Add 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#17181C;color:#F1F1EE;cursor:pointer;border-left:1px solid #8C9099">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></div>
```

```html
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(5,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+10</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
```

</details>

### 7.10 Buttons

Five variants in two heights. 52 px for the action bar and sheets, 44 px elsewhere. Label in the button role; optional 20 px leading icon.

**States**

- primary: accent fill, onAccent text (one per screen)
- secondary: surface, 1 px wall border, ink text
- ghost: transparent, ink text
- danger: dangerFill, onDangerFill text (the confirming button in a destructive dialog)
- danger ghost: transparent, dangerText label and icon, no border; for a destructive action repeated in a list (Revoke per token row, Remove from box). It opens a confirm dialog, never acts directly
- disabled: surface2 fill, muted text, disabled attribute, opacity:1 (browsers dim disabled controls; the dimming would drop muted on surface2 from 5.34:1 below 4.5:1)
- focus-visible: outline 2 px focus, offset 2
- pressed: primary darkens to ink fill; secondary/ghost get surface2

**Rules**

- Exactly one primary per screen. Everything else is secondary or ghost.
- Danger is only for destructive confirmation, never the default action. Danger ghost is the in-list trigger that leads to that confirmation.
- The actions of a place are one block of secondary buttons with an icon each, in a fixed order, a two-column grid of equal-width buttons on a phone (amendment 20).
- A link-style action that sits in a form, such as "Use the whole box" or "Add link", is accent text with an underline and a 44 px minimum height, not a ghost button (amendment 20).
- dangerText on surface is 8.53:1 (light) / 5.77:1 (dark); pressed danger ghost gets surface2 (6.58:1 / 5.04:1).

**Snippet (light)**

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Print label</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Reorder</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Skip</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #9A1019;border-radius:4px;background:#9A1019;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>Delete</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#9A1019;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>Revoke</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Cancel</button>
```

```html
<button type="button" disabled style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #E2E2E2;border-radius:4px;background:#E2E2E2;color:#575A60;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;cursor:not-allowed;opacity:1;">Save</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;outline:2px solid #2F3CFF;outline-offset:2px;">Save</button>
```

<details><summary>Snippet (dark)</summary>

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Print label</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Reorder</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Skip</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #F0443A;border-radius:4px;background:#F0443A;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>Delete</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#FF5A4F;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>Revoke</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Cancel</button>
```

```html
<button type="button" disabled style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #22242A;border-radius:4px;background:#22242A;color:#A3A6AD;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;cursor:not-allowed;opacity:1;">Save</button>
```

```html
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;outline:2px solid #7480FF;outline-offset:2px;">Save</button>
```

</details>

### 7.11 Text field with label, help and error

Label above (smallStrong), 48 px input, help or error below (caption). Specs and codes use a Martian Mono 75 input at 16 px.

**States**

- default: 1 px wall border
- focus: 2 px focus ring, offset 2
- error: 2 px dangerText border, aria-invalid="true", message in dangerText with triangle-alert 16
- disabled: disabled attribute, surface2 background, muted label and value, wall border kept, opacity:1 (Chrome would otherwise draw it at 70 %)

**Rules**

- Help and error text are linked with aria-describedby.
- Never use placeholder text as the label. Placeholder colour comes from the global rule ::placeholder{color:<muted>;opacity:1} (section 2); inline styles cannot set it.
- Dark snippets set color-scheme:dark on the input so the caret, autofill and native pickers follow the theme.
- Ids in the snippets (f-name, f-pack ...) are examples: generate them per instance (React useId), because one screen holds several fields.

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-name" style="color:#0E0F12;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Name</label>
<input id="f-name" type="text" value="Heat-set insert" aria-describedby="f-name-msg" style="width:100%;height:48px;padding:0 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">
<p id="f-name-msg" style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Printed on the label. Up to 24 characters.</p></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-pack" style="color:#0E0F12;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Pack size</label>
<input id="f-pack" type="text" value="20 pcs" aria-describedby="f-pack-msg" aria-invalid="true" style="width:100%;height:48px;padding:0 11px;box-sizing:border-box;border:2px solid #9A1019;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:24px;font-weight:400;font-stretch:75%;">
<p id="f-pack-msg" style="display:flex;align-items:center;gap:4px;margin:0;color:#9A1019;font-size:12px;line-height:16px;font-weight:600;font-stretch:100%;letter-spacing:0.005em;">
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" /></svg>Enter a whole number, like 20.</p></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-name2" style="color:#0E0F12;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Name</label>
<input id="f-name2" type="text" value="Heat-set insert" aria-describedby="f-name2-msg" style="width:100%;height:48px;padding:0 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;outline:2px solid #2F3CFF;outline-offset:2px;">
<p id="f-name2-msg" style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Printed on the label. Up to 24 characters.</p></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-code" style="color:#575A60;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Product code</label>
<input id="f-code" type="text" value="AB012" aria-describedby="f-code-msg" disabled style="width:100%;height:48px;padding:0 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#E2E2E2;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:24px;font-weight:400;font-stretch:75%;cursor:not-allowed;opacity:1;">
<p id="f-code-msg" style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Locked while the store link is set.</p></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-name" style="color:#F1F1EE;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Name</label>
<input id="f-name" type="text" value="Heat-set insert" aria-describedby="f-name-msg" style="width:100%;height:48px;padding:0 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;color-scheme:dark;">
<p id="f-name-msg" style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Printed on the label. Up to 24 characters.</p></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-pack" style="color:#F1F1EE;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Pack size</label>
<input id="f-pack" type="text" value="20 pcs" aria-describedby="f-pack-msg" aria-invalid="true" style="width:100%;height:48px;padding:0 11px;box-sizing:border-box;border:2px solid #FF5A4F;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:24px;font-weight:400;font-stretch:75%;color-scheme:dark;">
<p id="f-pack-msg" style="display:flex;align-items:center;gap:4px;margin:0;color:#FF5A4F;font-size:12px;line-height:16px;font-weight:600;font-stretch:100%;letter-spacing:0.005em;">
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" /></svg>Enter a whole number, like 20.</p></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-name2" style="color:#F1F1EE;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Name</label>
<input id="f-name2" type="text" value="Heat-set insert" aria-describedby="f-name2-msg" style="width:100%;height:48px;padding:0 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;color-scheme:dark;outline:2px solid #7480FF;outline-offset:2px;">
<p id="f-name2-msg" style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Printed on the label. Up to 24 characters.</p></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="f-code" style="color:#A3A6AD;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Product code</label>
<input id="f-code" type="text" value="AB012" aria-describedby="f-code-msg" disabled style="width:100%;height:48px;padding:0 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#22242A;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:24px;font-weight:400;font-stretch:75%;color-scheme:dark;cursor:not-allowed;opacity:1;">
<p id="f-code-msg" style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Locked while the store link is set.</p></div>
```

</details>

### 7.12 Select

Native select with appearance:none, 48 px, a 20 px chevron-down placed over the right edge.

**States**

- default
- focus: focus ring
- disabled: disabled attribute, surface2, muted label, value and chevron, opacity:1 (Chrome draws a disabled select at 70 % otherwise, which takes muted on surface2 below 4.5:1), plus a help line that says how to enable it

**Rules**

- Use native select on phone so iOS shows its picker.
- Dark snippets set color-scheme:dark so the open list is dark too.

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="loc-select" style="color:#0E0F12;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Location</label>
<div style="position:relative">
<select id="loc-select" style="-webkit-appearance:none;appearance:none;width:100%;height:48px;padding:0 44px 0 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">
<option>Box 01 / B2</option>
<option>Box 03 / A1</option>
<option>Tool cabinet / Drawer 2</option></select>
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0E0F12" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none;position:absolute;right:12px;top:14px;pointer-events:none"><path d="m6 9 6 6 6-6" /></svg></div></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="cmp-select" style="color:#575A60;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Compartment</label>
<div style="position:relative">
<select id="cmp-select" disabled aria-describedby="cmp-select-msg" style="-webkit-appearance:none;appearance:none;width:100%;height:48px;padding:0 44px 0 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#E2E2E2;color:#575A60;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;cursor:not-allowed;opacity:1;">
<option>Choose a box first</option></select>
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#575A60" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none;position:absolute;right:12px;top:14px;pointer-events:none"><path d="m6 9 6 6 6-6" /></svg></div>
<p id="cmp-select-msg" style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Pick a box above to list its compartments.</p></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="loc-select" style="color:#F1F1EE;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Location</label>
<div style="position:relative">
<select id="loc-select" style="-webkit-appearance:none;appearance:none;width:100%;height:48px;padding:0 44px 0 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;color-scheme:dark;">
<option>Box 01 / B2</option>
<option>Box 03 / A1</option>
<option>Tool cabinet / Drawer 2</option></select>
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F1F1EE" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none;position:absolute;right:12px;top:14px;pointer-events:none"><path d="m6 9 6 6 6-6" /></svg></div></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<label for="cmp-select" style="color:#A3A6AD;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Compartment</label>
<div style="position:relative">
<select id="cmp-select" disabled aria-describedby="cmp-select-msg" style="-webkit-appearance:none;appearance:none;width:100%;height:48px;padding:0 44px 0 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#22242A;color:#A3A6AD;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;cursor:not-allowed;opacity:1;color-scheme:dark;">
<option>Choose a box first</option></select>
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#A3A6AD" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none;position:absolute;right:12px;top:14px;pointer-events:none"><path d="m6 9 6 6 6-6" /></svg></div>
<p id="cmp-select-msg" style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Pick a box above to list its compartments.</p></div>
```

</details>

### 7.13 Toggle and checkbox

Toggle: role="switch" button 52×44 with a 44×24 track (radius 4) and an 18 px square knob (radius 2), the square module again. Checkbox: a custom 20 px box, because native checkbox borders take browser colours. The input is appearance:none, 20 × 20, 1 px wall border, radius 2, surface fill; checked it gets an ink fill and an onInverse tick (a 20 px inline SVG laid over it with pointer-events:none). It sits inside a label at least 44 px tall. In dark, unchecked is a dark box with a light wall border and checked is a light (ink) box with a dark tick, so the two states differ and nothing glares.

**States**

- toggle on: inverse track, onInverse knob on the right
- toggle off: surface track, 1 px muted border, muted knob on the left
- checkbox checked: ink fill + onInverse tick; unchecked: surface + 1 px wall border
- focus-visible: focus ring (on the toggle button, and on the checkbox box)

**Rules**

- Toggles apply immediately; checkboxes are for forms that have a Save.
- In the app draw the tick from state (a peer class or :checked sibling); the snippet shows each state statically.

**Snippet (light)**

```html
<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:52px"><span id="tg1" style="color:#0E0F12;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Auto-print</span>
<button type="button" role="switch" aria-checked="true" aria-labelledby="tg1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:44px;padding:0;border:0;background:transparent;cursor:pointer"><span style="display:flex;width:44px;height:24px;padding:2px;box-sizing:border-box;border-radius:4px;background:#0E0F12;border:1px solid #0E0F12;justify-content:flex-end"><span style="display:block;width:18px;height:18px;border-radius:2px;background:#FFFFFF"></span></span></button></div>
```

```html
<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:52px"><span id="tg2" style="color:#0E0F12;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Ask first</span>
<button type="button" role="switch" aria-checked="false" aria-labelledby="tg2" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:44px;padding:0;border:0;background:transparent;cursor:pointer"><span style="display:flex;width:44px;height:24px;padding:2px;box-sizing:border-box;border-radius:4px;background:#FFFFFF;border:1px solid #575A60;justify-content:flex-start"><span style="display:block;width:18px;height:18px;border-radius:2px;background:#575A60"></span></span></button></div>
```

```html
<label style="display:flex;align-items:center;gap:12px;min-height:44px;color:#0E0F12;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;cursor:pointer"><span style="position:relative;display:block;flex:none;width:20px;height:20px">
<input type="checkbox" checked style="-webkit-appearance:none;appearance:none;display:block;margin:0;width:20px;height:20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:2px;background:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" style="position:absolute;left:0;top:0;pointer-events:none"><path d="M5 10.5L8.5 14L15 6.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg></span>Include tools</label>
```

```html
<label style="display:flex;align-items:center;gap:12px;min-height:44px;color:#0E0F12;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;cursor:pointer"><span style="position:relative;display:block;flex:none;width:20px;height:20px">
<input type="checkbox" style="-webkit-appearance:none;appearance:none;display:block;margin:0;width:20px;height:20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:2px;background:#FFFFFF;cursor:pointer;"></span>Has link</label>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:52px"><span id="tg1" style="color:#F1F1EE;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Auto-print</span>
<button type="button" role="switch" aria-checked="true" aria-labelledby="tg1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:44px;padding:0;border:0;background:transparent;cursor:pointer"><span style="display:flex;width:44px;height:24px;padding:2px;box-sizing:border-box;border-radius:4px;background:#F1F1EE;border:1px solid #F1F1EE;justify-content:flex-end"><span style="display:block;width:18px;height:18px;border-radius:2px;background:#0E0F12"></span></span></button></div>
```

```html
<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:52px"><span id="tg2" style="color:#F1F1EE;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Ask first</span>
<button type="button" role="switch" aria-checked="false" aria-labelledby="tg2" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:44px;padding:0;border:0;background:transparent;cursor:pointer"><span style="display:flex;width:44px;height:24px;padding:2px;box-sizing:border-box;border-radius:4px;background:#17181C;border:1px solid #A3A6AD;justify-content:flex-start"><span style="display:block;width:18px;height:18px;border-radius:2px;background:#A3A6AD"></span></span></button></div>
```

```html
<label style="display:flex;align-items:center;gap:12px;min-height:44px;color:#F1F1EE;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;cursor:pointer"><span style="position:relative;display:block;flex:none;width:20px;height:20px">
<input type="checkbox" checked style="-webkit-appearance:none;appearance:none;display:block;margin:0;width:20px;height:20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:2px;background:#F1F1EE;cursor:pointer;color-scheme:dark;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" style="position:absolute;left:0;top:0;pointer-events:none"><path d="M5 10.5L8.5 14L15 6.5" stroke="#0E0F12" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/></svg></span>Include tools</label>
```

```html
<label style="display:flex;align-items:center;gap:12px;min-height:44px;color:#F1F1EE;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;cursor:pointer"><span style="position:relative;display:block;flex:none;width:20px;height:20px">
<input type="checkbox" style="-webkit-appearance:none;appearance:none;display:block;margin:0;width:20px;height:20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:2px;background:#17181C;cursor:pointer;color-scheme:dark;"></span>Has link</label>
```

</details>

### 7.14 Label card panel, key-value spec list, reorder block

The label card is the standard panel: surface, 1 px wall border, radius 10, padding 16, capsLabel eyebrow. The key-value list is a two-column grid with hairlines. The reorder block is a label card holding supplier, product code and pack size plus a 44 px secondary "Open store page".

**States**

- reorder default: secondary button
- item low and no other primary on screen: the store button may become the primary
- no store link: replace the button with ghost "Add store link"

**Rules**

- Values that are specs, codes or counts use the spec role; words use body.
- **Finding the store product.** Two places let the owner find the product by typing, and both use the same field and the same words (amendment 21): the Supplier card of the add-from-photo draft and the store-link form of the item page ("Add store link" or "Edit store link", a bottom sheet). The field is one text field, labelled "Product link, code or name", with the help text "Type the code printed on the bag (for example AB012), or paste the product page." and a secondary "Find" button (busy: "Finding…", disabled while it runs and while the field is empty). Enter in the field presses Find and does not save the form; a pasted address is looked up at once. The field keeps what was typed. The answer is one sentence in a status region that is always on the page, with an info icon (a problem has the warning icon and danger text): never colour alone.
- On the Supplier card the field sits behind the link-style action "Add link" (or "Change link" when a product is linked); a product that was found shows as the card's eyebrow "Matched on <supplier>", the variant's full printed name ("M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012", not a shortened one), "AB012 · Pack of 20" in the code role, a text link "Open store page" and "Change link". "Open store page" is shown for any stored http(s) address, the store's or another shop's: an ExternalLink icon, Index Blue text, underlined, at least 44 px tall, opening in a new tab (`rel="noopener noreferrer"`); "Change link" stays below it. On the item page's form the Find field is first, above "Store address", "Product name", "Product code", "Pack size" and "Supplier"; a found product fills those fields and says "Found it. Check the details, then Save." Nothing is saved until Save, which is the form's one primary button. The by-hand form (/inventory/new) and the edit form (/i/<code>/edit) have the same Find field at the top of their "Store link (optional)" card, with the same help text, sentences and variant list. It reads what is typed against the form's current, unsaved Name and Spec, fills Store address, Product name, Product code, Pack size and Supplier, and saves nothing; Enter in it presses Find, not Save. The field appears only when the page is running its script; without JavaScript the card is just the five fields.
- The outcomes: one product fills in (the card applies it, the form fills its fields); several variants list as one button each (name, then "AB012 · Pack of 20") under "These store products fit. Choose yours." when the choices come from more than one store page and "The page lists several variants. Choose yours." for one page, in the service's order (pages and variants that name the part's size first; the screen does no sorting); an address on another site is kept as a plain link ("Not the Bambu store: the address is filled in as it is. Add the rest by hand, then Save." on the form, "Not the Bambu store: kept as a plain reorder link." on the card); a store page with no product data keeps its address ("No product details on that page. The address is filled in." and "No product details on that page. The link is kept as it is."); and nothing found says why, in these sentences: "Type the product's name as well, or fill in the Name above, so Bindex knows where to look." (a code and no name), "No store product looks like that. Try the name as printed on the bag, or paste the product link.", "The store's product list has not been loaded yet. Try again in a moment, or paste the product link." and "The store could not be reached. Check the connection and try again, or paste the product link."; a failed look-up ends "Check what you typed, or paste the product link, or leave the supplier empty."

**Snippet (light)**

```html
<section style="display:flex;flex-direction:column;gap:12px;width:100%;padding:16px;box-sizing:border-box;background:#FFFFFF;border:1px solid #0E0F12;border-radius:10px;color:#0E0F12">
<h2 style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Reorder</h2>
<dl style="display:grid;grid-template-columns:auto 1fr;margin:0">
<dt style="padding:8px 16px 8px 0;color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Supplier</dt>
<dd style="margin:0;padding:8px 0;text-align:right;color:#0E0F12;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;line-height:20px">Bambu Lab</dd>
<dt style="border-top:1px solid #C8C9CC;padding:8px 16px 8px 0;color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Product code</dt>
<dd style="border-top:1px solid #C8C9CC;margin:0;padding:8px 0;text-align:right;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;line-height:20px">AB012</dd>
<dt style="border-top:1px solid #C8C9CC;padding:8px 16px 8px 0;color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Pack</dt>
<dd style="border-top:1px solid #C8C9CC;margin:0;padding:8px 0;text-align:right;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;line-height:20px">Pack of 20</dd></dl>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M15 3h6v6" /> <path d="M10 14 21 3" /> <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg>Open store page</button></section>
```

<details><summary>Snippet (dark)</summary>

```html
<section style="display:flex;flex-direction:column;gap:12px;width:100%;padding:16px;box-sizing:border-box;background:#17181C;border:1px solid #8C9099;border-radius:10px;color:#F1F1EE">
<h2 style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Reorder</h2>
<dl style="display:grid;grid-template-columns:auto 1fr;margin:0">
<dt style="padding:8px 16px 8px 0;color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Supplier</dt>
<dd style="margin:0;padding:8px 0;text-align:right;color:#F1F1EE;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;line-height:20px">Bambu Lab</dd>
<dt style="border-top:1px solid #3A3D45;padding:8px 16px 8px 0;color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Product code</dt>
<dd style="border-top:1px solid #3A3D45;margin:0;padding:8px 0;text-align:right;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;line-height:20px">AB012</dd>
<dt style="border-top:1px solid #3A3D45;padding:8px 16px 8px 0;color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Pack</dt>
<dd style="border-top:1px solid #3A3D45;margin:0;padding:8px 0;text-align:right;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;line-height:20px">Pack of 20</dd></dl>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M15 3h6v6" /> <path d="M10 14 21 3" /> <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg>Open store page</button></section>
```

</details>

### 7.15 Inverse ink bar

A solid ink strip, radius 4, min 40 px, capsTitle text in onInverse with an optional code-role count in mutedOnInverse. Used for box headers and the active place, like a printed label header.

**States**

- static only

**Rules**

- Never put light-theme accent on it; use accentOnInverse for a link.

**Snippet (light)**

```html
<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:40px;padding:0 12px;box-sizing:border-box;border-radius:4px;background:#0E0F12;color:#FFFFFF"><span style="font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;">Box 01 · Office / Shelf A</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">6×4</span></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:40px;padding:0 12px;box-sizing:border-box;border-radius:4px;background:#F1F1EE;color:#0E0F12"><span style="font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;">Box 01 · Office / Shelf A</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">6×4</span></div>
```

</details>

### 7.16 Photo thumbnail frame and empty-photo placeholder

Frame: 48 px (rows) or 96 px (detail), 1 px line border, radius 4, surface2 behind the image, object-fit:cover. Placeholder: a 96 px button with a dashed muted border, camera icon and "Add photo".

**States**

- photo
- loading: surface2 only
- no photo: placeholder button (detail) or surface2 frame with package icon in muted (rows)
- photo in the add-from-photo draft strip: a remove control in the top-right corner, a 44 × 44 px target wholly inside the thumbnail (it never reaches the neighbouring tile) holding a 28 px round `scrim` badge, 4 px in from the corner, with a 16 px light cross, so it reads on a pale, a yellow or a dark photo. Its name is "Remove photo N". The cross is `onScrim` (#F1F1EE in both themes), so there is no dark-theme exception (amendment 21)

**Rules**

- The boards draw vector stand-ins where a real <img> goes.

**Snippet (light)**

```html
<span style="display:block;flex:none;width:96px;height:96px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="96" height="96" style="display:block;width:96px;height:96px;object-fit:cover"></span>
```

```html
<span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
```

```html
<button type="button" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;flex:none;width:96px;height:96px;box-sizing:border-box;padding:0;border:1px dashed #575A60;border-radius:4px;background:#E2E2E2;color:#575A60;font-family:inherit;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" /> <circle cx="12" cy="13" r="3" /></svg>Add photo</button>
```

<details><summary>Snippet (dark)</summary>

```html
<span style="display:block;flex:none;width:96px;height:96px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="96" height="96" style="display:block;width:96px;height:96px;object-fit:cover"></span>
```

```html
<span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
```

```html
<button type="button" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;flex:none;width:96px;height:96px;box-sizing:border-box;padding:0;border:1px dashed #A3A6AD;border-radius:4px;background:#22242A;color:#A3A6AD;font-family:inherit;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" /> <circle cx="12" cy="13" r="3" /></svg>Add photo</button>
```

</details>

### 7.17 Compartment map

An organiser box drawn as a grid of buttons on a wall-coloured background: 2 px gaps and 2 px padding make the walls. Column letters across the top and row numbers down the left (24 px column) are mandatory. Merged compartments span cells and are named as a range (E3-F4). In-cell markers are the stock-state glyph at 20 px, recoloured to the cell's on-colour.

**Amendment 27 changes what a used cell draws.** A used cell shows the words of what it holds (size, name, quantity) in place of the in-stock glyph; only low and out keep a glyph, before the number. Rows are 60 px (64 px from 1024 px), the key has no Occupied entry, and the states below keep their fill, border and spoken words. Where this section speaks of the in-stock glyph, of the range in an occupied cell, or of 44 and 56 px rows, amendment 27 wins.

**States**

- empty (no part assigned): surface, no content; aria-label "D1, empty"
- occupied, in stock: surface + quantity (code 700, ink); merged ranges also show the range in muted; occupied with no quantity on record: the cell code in muted, aria-label "A1, occupied"
- low: warnFill + 2 px onWarnFill inset border + low glyph (outlined module) + quantity, all onWarnFill; aria-label "C2, 6 left, low"
- out (part assigned, 0 left in total): surface + empty-bin glyph in dangerText + "0" (code 700, ink); aria-label "D2, out". Out is never drawn as blank: blank means no part. A cell's state is its item's (the total in every place against the minimum), so a cell that holds 0 of an item that is in stock elsewhere is drawn occupied, with "0", and is not out (amendment 21)
- selected / found, in stock: accent fill + 2 px onAccent inset border, range (code 700) + quantity (qtySm), onAccent; aria-pressed="true"
- selected + low: accent fill + onAccent border, range + low glyph + quantity in onAccent (no amber); aria-label keeps the word: "C2, Socket cap screw M3×23, 6 left, low, selected"
- selected + out: accent fill + onAccent border, range + empty-bin glyph + "0" in onAccent; aria-label "…, out, selected"
- focus-visible: a 3 px focus-colour outline with 2 px offset (outline:3px solid focus;outline-offset:2px) and a 2 px halo outside the ring and in the offset gap (box-shadow:0 0 0 7px focusHalo), raised above the walls with position:relative;z-index:1. The halo makes the ring two-tone: focus against focusHalo is 6.54:1 (light, white halo) and 5.73:1 (dark, #0E0F12 halo), so the ring stays visible where it crosses a neighbouring selected cell (focus on accent is 1:1), an amber cell (dark focus on warnFill 2.32:1) or the dark wall (1.05:1). The cell keeps its own fill and inset border; the ring is not drawn on the wall

**Rules**

- Cell width = max(44 px, available width ÷ columns). The map needs columns × 46 + 26 px (44 cell + 2 wall each, 24 header + 2 frame). On a 390 phone (358 content) 6 columns give 53 px cells and 7 give 45 px.
- When columns × 46 + 26 > the content width (8 or more columns on a phone), do not shrink cells: use fixed 44 px columns, wrap the map in a horizontal scroll container (overflow-x:auto) and make the row-number column position:sticky;left:0 with the page background. On open, scroll the found cell into view: el.scrollIntoView({inline:"center", block:"nearest"}). Under the map, a caption names the hidden columns ("swipe sideways for G–J").
- Desktop cells are 64 px tall (56 px before amendment 27); at 1440 a 12-column box fits without scrolling.
- Walls use wall, never line. The selected and low cells carry a 2 px inset border in their on-colour, because their fills sit within 3:1 of the walls in at least one theme (dark wall on accent 1.05:1, on warnFill 2.22:1; light wall on accent 2.93:1).
- Only one selected compartment at a time.
- The scroll container of a wide map leaves 6 px of room at the right and bottom (padding on the grid, plus the 2 px frame padding) so the 7 px focus ring and halo on the last column or row is not clipped.
- The key (legend) uses 24 px swatches with a 1 px wall border and the same 20 px glyphs as the cells; its numeral is 12 px code.

**Snippet (light)**

```html
<div role="group" aria-label="Box 01 compartments" style="width:100%">
<div style="display:grid;width:100%;grid-template-columns:24px 1fr;grid-template-rows:16px auto;row-gap:4px"><span style=""></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(6,minmax(44px,1fr));gap:2px;padding:0 2px"><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">F</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(4,44px);gap:2px;padding:2px 0;"><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">2</span><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">3</span><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">4</span></div>
<div style="display:grid;grid-template-columns:repeat(6,minmax(44px,1fr));grid-template-rows:repeat(4,44px);gap:2px;padding:2px;background:#0E0F12;border-radius:4px">
<button type="button" aria-label="A1, occupied" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">A1</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">20</span></button>
<button type="button" aria-label="C1, occupied" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">C1</span></button>
<button type="button" aria-label="D1, 210 left" aria-pressed="false" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">210</span></button>
<button type="button" aria-label="B2, Heat-set insert M3×5×4, 132 left, selected" aria-pressed="true" style="grid-column:2/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">B2</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#FFFFFF">132</span></button>
<button type="button" aria-label="C3, low" aria-pressed="false" style="grid-column:3/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#F2B200;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12"></span></span></button>
<button type="button" aria-label="E3-F4, empty" aria-pressed="false" style="grid-column:5/span 2;grid-row:3/span 2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">E3-F4</span></button>
<button type="button" aria-label="E1, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="F1, empty" aria-pressed="false" style="grid-column:6/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="A2, empty" aria-pressed="false" style="grid-column:1/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="C2, empty" aria-pressed="false" style="grid-column:3/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="D2, empty" aria-pressed="false" style="grid-column:4/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="E2, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="F2, empty" aria-pressed="false" style="grid-column:6/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="A3, empty" aria-pressed="false" style="grid-column:1/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="B3, empty" aria-pressed="false" style="grid-column:2/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="D3, empty" aria-pressed="false" style="grid-column:4/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="A4, empty" aria-pressed="false" style="grid-column:1/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="B4, empty" aria-pressed="false" style="grid-column:2/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="C4, empty" aria-pressed="false" style="grid-column:3/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="D4, empty" aria-pressed="false" style="grid-column:4/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button></div></div></div>
```

```html
<ul aria-label="Map key" style="display:flex;flex-wrap:wrap;gap:8px 16px;margin:0;padding:0;list-style:none">
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#FFFFFF"></span>Empty</li>
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#FFFFFF"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">9</span></span>Occupied</li>
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#F2B200">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg></span>Low</li>
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg></span>Out</li>
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#2F3CFF"></span>Selected</li>
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#2F3CFF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FFFFFF" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#FFFFFF" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg></span>Selected, low</li>
<li style="display:flex;align-items:center;gap:8px;color:#0E0F12;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #0E0F12;background:#2F3CFF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FFFFFF" d="M0 0H60V180H180V90H240V240H0Z"/></svg></span>Selected, out</li></ul>
```

```html
<div style="display:flex;flex-direction:column;gap:4px;width:max-content">
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(7,44px);column-gap:2px;padding:0 2px"><span style="grid-column:1/span 4;display:flex;flex-direction:column;gap:2px;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;text-align:center">Not selected<span style="display:block;height:1px;background:#575A60"></span></span><span style="grid-column:5/span 3;display:flex;flex-direction:column;gap:2px;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;text-align:center">Selected<span style="display:block;height:1px;background:#575A60"></span></span></div>
<div role="group" aria-label="Compartment cell states" style="display:grid;grid-template-columns:repeat(7,44px);grid-template-rows:44px;gap:2px;padding:2px;background:#0E0F12;border-radius:4px">
<button type="button" aria-label="A1, empty" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="B1, 210 left" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">210</span></button>
<button type="button" aria-label="C1, 6 left, low" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#F2B200;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></span></button>
<button type="button" aria-label="D1, out" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">0</span></span></button>
<button type="button" aria-label="E1, example part, 132 left, selected" aria-pressed="true" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">E1</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#FFFFFF">132</span></button>
<button type="button" aria-label="F1, example part, 6 left, low, selected" aria-pressed="true" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">F1</span><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FFFFFF" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#FFFFFF" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">6</span></span></button>
<button type="button" aria-label="G1, example part, out, selected" aria-pressed="true" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">G1</span><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FFFFFF" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">0</span></span></button></div>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(7,44px);column-gap:2px;padding:0 2px"><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Empty</span><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">In</span><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Low</span><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Out</span><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">In</span><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Low</span><span style="text-align:center;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Out</span></div></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<div role="group" aria-label="Wide box compartments, 10 columns, scrolls sideways" style="width:100%;overflow-x:auto;overscroll-behavior-x:contain">
<div style="display:grid;width:max-content;padding:0 6px 6px 0;grid-template-columns:24px max-content;grid-template-rows:16px auto;row-gap:4px"><span style="position:sticky;left:0;z-index:2;background:#EDEDED;"></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(10,44px);gap:2px;padding:0 2px"><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">F</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">G</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">H</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">I</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">J</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(3,44px);gap:2px;padding:2px 0;position:sticky;left:0;z-index:2;background:#EDEDED;"><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">2</span><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">3</span></div>
<div style="display:grid;grid-template-columns:repeat(10,44px);grid-template-rows:repeat(3,44px);gap:2px;padding:2px;background:#0E0F12;border-radius:4px">
<button type="button" aria-label="A1, 132 left" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">132</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">20</span></button>
<button type="button" aria-label="C1, 6 left" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></button>
<button type="button" aria-label="D1, 6 left, low" aria-pressed="false" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#F2B200;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></span></button>
<button type="button" aria-label="E1, 38 left" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">38</span></button>
<button type="button" aria-label="F1, empty" aria-pressed="false" style="grid-column:6/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="G1, 50 left" aria-pressed="false" style="grid-column:7/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">50</span></button>
<button type="button" aria-label="H1, 10 left" aria-pressed="false" style="grid-column:8/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">10</span></button>
<button type="button" aria-label="I1, out" aria-pressed="false" style="grid-column:9/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">0</span></span></button>
<button type="button" aria-label="J1, 4 left" aria-pressed="false" style="grid-column:10/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">4</span></button>
<button type="button" aria-label="A2, 132 left" aria-pressed="false" style="grid-column:1/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">132</span></button>
<button type="button" aria-label="B2, empty" aria-pressed="false" style="grid-column:2/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="C2, Socket cap screw M3×23, 6 left, low, selected" aria-pressed="true" style="grid-column:3/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">C2</span><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FFFFFF" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#FFFFFF" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">6</span></span></button>
<button type="button" aria-label="D2, 6 left" aria-pressed="false" style="grid-column:4/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></button>
<button type="button" aria-label="E2-F2, 210 left" aria-pressed="false" style="grid-column:5/span 2;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">E2-F2</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">210</span></button>
<button type="button" aria-label="G2, 38 left" aria-pressed="false" style="grid-column:7/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">38</span></button>
<button type="button" aria-label="H2, empty" aria-pressed="false" style="grid-column:8/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="I2, 50 left" aria-pressed="false" style="grid-column:9/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">50</span></button>
<button type="button" aria-label="J2, 10 left" aria-pressed="false" style="grid-column:10/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">10</span></button>
<button type="button" aria-label="A3-B3, 4 left" aria-pressed="false" style="grid-column:1/span 2;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">A3-B3</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">4</span></button>
<button type="button" aria-label="C3, 132 left" aria-pressed="false" style="grid-column:3/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">132</span></button>
<button type="button" aria-label="D3, out" aria-pressed="false" style="grid-column:4/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">0</span></span></button>
<button type="button" aria-label="E3, 20 left" aria-pressed="false" style="grid-column:5/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">20</span></button>
<button type="button" aria-label="F3, 6 left" aria-pressed="false" style="grid-column:6/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></button>
<button type="button" aria-label="G3, empty" aria-pressed="false" style="grid-column:7/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button>
<button type="button" aria-label="H3, 4 left, low" aria-pressed="false" style="grid-column:8/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#F2B200;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">4</span></span></button>
<button type="button" aria-label="I3, 38 left" aria-pressed="false" style="grid-column:9/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">38</span></button>
<button type="button" aria-label="J3, empty" aria-pressed="false" style="grid-column:10/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button></div></div></div>
<p style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">10 columns: swipe sideways for G–J. Row numbers stay put; the map opens with the found cell in view.</p></div>
```

```html
<div role="group" aria-label="Box 01 compartments" style="width:100%">
<div style="display:grid;width:100%;grid-template-columns:24px 1fr;grid-template-rows:16px auto;row-gap:4px"><span style=""></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));gap:2px;padding:0 2px"><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(1,44px);gap:2px;padding:2px 0;"><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span></div>
<div style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));grid-template-rows:repeat(1,44px);gap:2px;padding:2px;background:#0E0F12;border-radius:4px">
<button type="button" aria-label="A1, occupied" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">A1</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">20</span></button>
<button type="button" aria-label="C1, occupied" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;outline:3px solid #2F3CFF;outline-offset:2px;box-shadow:0 0 0 7px #FFFFFF;position:relative;z-index:1;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">C1</span></button>
<button type="button" aria-label="D1, Hex nut M3, 210 left, selected" aria-pressed="true" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">D1</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#FFFFFF">210</span></button>
<button type="button" aria-label="E1, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button></div></div></div>
```

```html
<div role="group" aria-label="Box 01 compartments" style="width:100%">
<div style="display:grid;width:100%;grid-template-columns:24px 1fr;grid-template-rows:16px auto;row-gap:4px"><span style=""></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));gap:2px;padding:0 2px"><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(1,44px);gap:2px;padding:2px 0;"><span style="display:flex;align-items:center;justify-content:center;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span></div>
<div style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));grid-template-rows:repeat(1,44px);gap:2px;padding:2px;background:#0E0F12;border-radius:4px">
<button type="button" aria-label="A1, occupied" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">A1</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">20</span></button>
<button type="button" aria-label="C1, occupied" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">C1</span></button>
<button type="button" aria-label="D1, Hex nut M3, 210 left, selected" aria-pressed="true" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#2F3CFF;border:2px solid #FFFFFF;outline:3px solid #2F3CFF;outline-offset:2px;box-shadow:0 0 0 7px #FFFFFF;position:relative;z-index:1;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#FFFFFF">D1</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#FFFFFF">210</span></button>
<button type="button" aria-label="E1, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFFFFF;"></button></div></div></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div role="group" aria-label="Box 01 compartments" style="width:100%">
<div style="display:grid;width:100%;grid-template-columns:24px 1fr;grid-template-rows:16px auto;row-gap:4px"><span style=""></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(6,minmax(44px,1fr));gap:2px;padding:0 2px"><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">F</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(4,44px);gap:2px;padding:2px 0;"><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">2</span><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">3</span><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">4</span></div>
<div style="display:grid;grid-template-columns:repeat(6,minmax(44px,1fr));grid-template-rows:repeat(4,44px);gap:2px;padding:2px;background:#8C9099;border-radius:4px">
<button type="button" aria-label="A1, occupied" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">A1</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">20</span></button>
<button type="button" aria-label="C1, occupied" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">C1</span></button>
<button type="button" aria-label="D1, 210 left" aria-pressed="false" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">210</span></button>
<button type="button" aria-label="B2, Heat-set insert M3×5×4, 132 left, selected" aria-pressed="true" style="grid-column:2/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">B2</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12">132</span></button>
<button type="button" aria-label="C3, low" aria-pressed="false" style="grid-column:3/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFD23F;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12"></span></span></button>
<button type="button" aria-label="E3-F4, empty" aria-pressed="false" style="grid-column:5/span 2;grid-row:3/span 2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">E3-F4</span></button>
<button type="button" aria-label="E1, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="F1, empty" aria-pressed="false" style="grid-column:6/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="A2, empty" aria-pressed="false" style="grid-column:1/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="C2, empty" aria-pressed="false" style="grid-column:3/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="D2, empty" aria-pressed="false" style="grid-column:4/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="E2, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="F2, empty" aria-pressed="false" style="grid-column:6/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="A3, empty" aria-pressed="false" style="grid-column:1/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="B3, empty" aria-pressed="false" style="grid-column:2/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="D3, empty" aria-pressed="false" style="grid-column:4/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="A4, empty" aria-pressed="false" style="grid-column:1/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="B4, empty" aria-pressed="false" style="grid-column:2/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="C4, empty" aria-pressed="false" style="grid-column:3/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="D4, empty" aria-pressed="false" style="grid-column:4/span 1;grid-row:4/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button></div></div></div>
```

```html
<ul aria-label="Map key" style="display:flex;flex-wrap:wrap;gap:8px 16px;margin:0;padding:0;list-style:none">
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#17181C"></span>Empty</li>
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#17181C"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">9</span></span>Occupied</li>
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#FFD23F">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg></span>Low</li>
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#17181C">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg></span>Out</li>
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#7480FF"></span>Selected</li>
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#7480FF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg></span>Selected, low</li>
<li style="display:flex;align-items:center;gap:8px;color:#F1F1EE;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;box-sizing:border-box;border:1px solid #8C9099;background:#7480FF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/></svg></span>Selected, out</li></ul>
```

```html
<div style="display:flex;flex-direction:column;gap:4px;width:max-content">
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(7,44px);column-gap:2px;padding:0 2px"><span style="grid-column:1/span 4;display:flex;flex-direction:column;gap:2px;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;text-align:center">Not selected<span style="display:block;height:1px;background:#A3A6AD"></span></span><span style="grid-column:5/span 3;display:flex;flex-direction:column;gap:2px;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;text-align:center">Selected<span style="display:block;height:1px;background:#A3A6AD"></span></span></div>
<div role="group" aria-label="Compartment cell states" style="display:grid;grid-template-columns:repeat(7,44px);grid-template-rows:44px;gap:2px;padding:2px;background:#8C9099;border-radius:4px">
<button type="button" aria-label="A1, empty" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="B1, 210 left" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">210</span></button>
<button type="button" aria-label="C1, 6 left, low" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFD23F;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></span></button>
<button type="button" aria-label="D1, out" aria-pressed="false" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">0</span></span></button>
<button type="button" aria-label="E1, example part, 132 left, selected" aria-pressed="true" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">E1</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12">132</span></button>
<button type="button" aria-label="F1, example part, 6 left, low, selected" aria-pressed="true" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">F1</span><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></span></button>
<button type="button" aria-label="G1, example part, out, selected" aria-pressed="true" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">G1</span><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">0</span></span></button></div>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(7,44px);column-gap:2px;padding:0 2px"><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Empty</span><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">In</span><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Low</span><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Out</span><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">In</span><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Low</span><span style="text-align:center;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">Out</span></div></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%">
<div role="group" aria-label="Wide box compartments, 10 columns, scrolls sideways" style="width:100%;overflow-x:auto;overscroll-behavior-x:contain">
<div style="display:grid;width:max-content;padding:0 6px 6px 0;grid-template-columns:24px max-content;grid-template-rows:16px auto;row-gap:4px"><span style="position:sticky;left:0;z-index:2;background:#0E0F12;"></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(10,44px);gap:2px;padding:0 2px"><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">F</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">G</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">H</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">I</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">J</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(3,44px);gap:2px;padding:2px 0;position:sticky;left:0;z-index:2;background:#0E0F12;"><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">2</span><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">3</span></div>
<div style="display:grid;grid-template-columns:repeat(10,44px);grid-template-rows:repeat(3,44px);gap:2px;padding:2px;background:#8C9099;border-radius:4px">
<button type="button" aria-label="A1, 132 left" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">132</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">20</span></button>
<button type="button" aria-label="C1, 6 left" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">6</span></button>
<button type="button" aria-label="D1, 6 left, low" aria-pressed="false" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFD23F;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></span></button>
<button type="button" aria-label="E1, 38 left" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">38</span></button>
<button type="button" aria-label="F1, empty" aria-pressed="false" style="grid-column:6/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="G1, 50 left" aria-pressed="false" style="grid-column:7/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">50</span></button>
<button type="button" aria-label="H1, 10 left" aria-pressed="false" style="grid-column:8/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">10</span></button>
<button type="button" aria-label="I1, out" aria-pressed="false" style="grid-column:9/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">0</span></span></button>
<button type="button" aria-label="J1, 4 left" aria-pressed="false" style="grid-column:10/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">4</span></button>
<button type="button" aria-label="A2, 132 left" aria-pressed="false" style="grid-column:1/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">132</span></button>
<button type="button" aria-label="B2, empty" aria-pressed="false" style="grid-column:2/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="C2, Socket cap screw M3×23, 6 left, low, selected" aria-pressed="true" style="grid-column:3/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">C2</span><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">6</span></span></button>
<button type="button" aria-label="D2, 6 left" aria-pressed="false" style="grid-column:4/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">6</span></button>
<button type="button" aria-label="E2-F2, 210 left" aria-pressed="false" style="grid-column:5/span 2;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">E2-F2</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">210</span></button>
<button type="button" aria-label="G2, 38 left" aria-pressed="false" style="grid-column:7/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">38</span></button>
<button type="button" aria-label="H2, empty" aria-pressed="false" style="grid-column:8/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="I2, 50 left" aria-pressed="false" style="grid-column:9/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">50</span></button>
<button type="button" aria-label="J2, 10 left" aria-pressed="false" style="grid-column:10/span 1;grid-row:2/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">10</span></button>
<button type="button" aria-label="A3-B3, 4 left" aria-pressed="false" style="grid-column:1/span 2;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">A3-B3</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">4</span></button>
<button type="button" aria-label="C3, 132 left" aria-pressed="false" style="grid-column:3/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">132</span></button>
<button type="button" aria-label="D3, out" aria-pressed="false" style="grid-column:4/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">0</span></span></button>
<button type="button" aria-label="E3, 20 left" aria-pressed="false" style="grid-column:5/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">20</span></button>
<button type="button" aria-label="F3, 6 left" aria-pressed="false" style="grid-column:6/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">6</span></button>
<button type="button" aria-label="G3, empty" aria-pressed="false" style="grid-column:7/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button>
<button type="button" aria-label="H3, 4 left, low" aria-pressed="false" style="grid-column:8/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#FFD23F;border:2px solid #0E0F12;"><span style="display:flex;align-items:center;gap:2px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" aria-hidden="true" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">4</span></span></button>
<button type="button" aria-label="I3, 38 left" aria-pressed="false" style="grid-column:9/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">38</span></button>
<button type="button" aria-label="J3, empty" aria-pressed="false" style="grid-column:10/span 1;grid-row:3/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button></div></div></div>
<p style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">10 columns: swipe sideways for G–J. Row numbers stay put; the map opens with the found cell in view.</p></div>
```

```html
<div role="group" aria-label="Box 01 compartments" style="width:100%">
<div style="display:grid;width:100%;grid-template-columns:24px 1fr;grid-template-rows:16px auto;row-gap:4px"><span style=""></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));gap:2px;padding:0 2px"><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(1,44px);gap:2px;padding:2px 0;"><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span></div>
<div style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));grid-template-rows:repeat(1,44px);gap:2px;padding:2px;background:#8C9099;border-radius:4px">
<button type="button" aria-label="A1, occupied" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">A1</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">20</span></button>
<button type="button" aria-label="C1, occupied" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;outline:3px solid #7480FF;outline-offset:2px;box-shadow:0 0 0 7px #0E0F12;position:relative;z-index:1;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">C1</span></button>
<button type="button" aria-label="D1, Hex nut M3, 210 left, selected" aria-pressed="true" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">D1</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12">210</span></button>
<button type="button" aria-label="E1, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button></div></div></div>
```

```html
<div role="group" aria-label="Box 01 compartments" style="width:100%">
<div style="display:grid;width:100%;grid-template-columns:24px 1fr;grid-template-rows:16px auto;row-gap:4px"><span style=""></span>
<div aria-hidden="true" style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));gap:2px;padding:0 2px"><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">A</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">B</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">C</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">D</span><span style="text-align:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">E</span></div>
<div aria-hidden="true" style="display:grid;grid-template-rows:repeat(1,44px);gap:2px;padding:2px 0;"><span style="display:flex;align-items:center;justify-content:center;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;">1</span></div>
<div style="display:grid;grid-template-columns:repeat(5,minmax(44px,1fr));grid-template-rows:repeat(1,44px);gap:2px;padding:2px;background:#8C9099;border-radius:4px">
<button type="button" aria-label="A1, occupied" aria-pressed="false" style="grid-column:1/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">A1</span></button>
<button type="button" aria-label="B1, 20 left" aria-pressed="false" style="grid-column:2/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#F1F1EE">20</span></button>
<button type="button" aria-label="C1, occupied" aria-pressed="false" style="grid-column:3/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">C1</span></button>
<button type="button" aria-label="D1, Hex nut M3, 210 left, selected" aria-pressed="true" style="grid-column:4/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#7480FF;border:2px solid #0E0F12;outline:3px solid #7480FF;outline-offset:2px;box-shadow:0 0 0 7px #0E0F12;position:relative;z-index:1;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0em;color:#0E0F12">D1</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12">210</span></button>
<button type="button" aria-label="E1, empty" aria-pressed="false" style="grid-column:5/span 1;grid-row:1/span 1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:44px;min-height:44px;margin:0;padding:2px;box-sizing:border-box;border:0;border-radius:0;font-family:inherit;cursor:pointer;background:#17181C;"></button></div></div></div>
```

</details>

### 7.18 Drawers list item

Tool-cabinet drawers as 72 px link rows: a 44 px code tile (D2) with a 1 px wall outline on surface, name, a small muted summary, chevron-right. Under an expanded drawer, after its tool rows, a last row "Open <drawer name>" ("Open Drawer 2"): the same link row, 72 px tall, the label at the left and a chevron-right at the right, and the whole row is the link (amendment 20).

**States**

- default
- pressed: surface2
- current drawer: background accentQuiet plus an 8 px accent square marker centred in the 16 px left padding (position:absolute;left:4px), aria-current="true"

**Rules**

- The summary is counts and kinds, never a list of every tool.
- The code tile is outlined, never ink-filled: ink fill means selected or current, and a tile on every row would read as a selection.
- The marker is the same 8 px accent square as the inventory row (7.5) and the desktop table (7.27); accent on accentQuiet is 5.40:1 light, 3.96:1 dark.

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;width:100%;box-sizing:border-box;border:1px solid #0E0F12;border-radius:10px;overflow:hidden">
<a href="/places/12" style="position:relative;display:flex;align-items:center;gap:12px;min-height:72px;padding:12px 8px 12px 16px;box-sizing:border-box;background:#FFFFFF;color:#0E0F12;text-decoration:none"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;">D1</span><span style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Drawer 1</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Empty</span></span>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#575A60" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m9 18 6-6-6-6" /></svg></a>
<a href="/places/12" aria-current="true" style="position:relative;display:flex;align-items:center;gap:12px;min-height:72px;padding:12px 8px 12px 16px;box-sizing:border-box;border-top:1px solid #C8C9CC;background:#E6E8FF;color:#0E0F12;text-decoration:none"><span aria-hidden="true" style="position:absolute;left:4px;top:50%;margin-top:-4px;display:block;width:8px;height:8px;background:#2F3CFF"></span><span style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;">D2</span><span style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Drawer 2</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">3 tools · hex and Torx drivers</span></span>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#575A60" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m9 18 6-6-6-6" /></svg></a></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;width:100%;box-sizing:border-box;border:1px solid #8C9099;border-radius:10px;overflow:hidden">
<a href="/places/12" style="position:relative;display:flex;align-items:center;gap:12px;min-height:72px;padding:12px 8px 12px 16px;box-sizing:border-box;background:#17181C;color:#F1F1EE;text-decoration:none"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;">D1</span><span style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Drawer 1</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Empty</span></span>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#A3A6AD" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m9 18 6-6-6-6" /></svg></a>
<a href="/places/12" aria-current="true" style="position:relative;display:flex;align-items:center;gap:12px;min-height:72px;padding:12px 8px 12px 16px;box-sizing:border-box;border-top:1px solid #3A3D45;background:#262B5C;color:#F1F1EE;text-decoration:none"><span aria-hidden="true" style="position:absolute;left:4px;top:50%;margin-top:-4px;display:block;width:8px;height:8px;background:#7480FF"></span><span style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-size:16px;line-height:20px;font-weight:800;font-stretch:75%;letter-spacing:0.04em;text-transform:uppercase;">D2</span><span style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Drawer 2</span><span style="font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">3 tools · hex and Torx drivers</span></span>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#A3A6AD" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m9 18 6-6-6-6" /></svg></a></div>
```

</details>

### 7.19 Label preview frame

The part label drawn at one CSS px per printer dot: 35 × 15 mm = 280 × 120 dots at 203 dpi, which is about 2× true size on screen (true size at 100 % zoom is 132 × 57 CSS px), pure black on white in both themes, in a 1 px line frame with radius 10 and a caption that says so. The drawing follows `label-spec.json`, which is the authority for every coordinate below. The drawing is an `<img>` whose source is a data-URI SVG (`renderLabelSvg`), so the page's fonts (Archivo, Martian Mono) cannot reach it: the text is set in the stack in `src/lib/labels/svg.ts`, `'Barlow Condensed', 'Roboto Condensed', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif` at weight 700 and `font-stretch: condensed`, whichever the viewer's system has, as a stand-in for the printer's resident font. The real QR module pattern is drawn, so the drawing scans. Each line's width is forced with SVG `textLength` to the printer's glyph width: characters × the printer's `glyphWidthRatio` × the cell width (0.56 until a printer says otherwise, 0.6 when drawn with no options), so the drawing is as wide as the print and a line that fitted for the printer is drawn at that width. The preview must be given the ratio the label was fitted with.

**States**

- default: the standard part label ("M3×5×4" / "HEAT-SET INSERT" / "BRASS")
- bagged part: third line "BRASS  20 PCS" (material, two spaces, quantity)
- printing: caption reads "Sending to ZD420-203dpi…"
- printer offline: the frame stays; the Print button is disabled and the printer strip explains

**Rules**

- QR: version 2 (25 × 25 modules), error correction M, alphanumeric payload `HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X` (the public base URL upper-cased, then /I/ and the item code), 3 dots per module = 75 dots, at x 12, y 22. The snippet draws the real module pattern as one path on a 0 0 25 25 viewBox, scaled 3 and placed with transform="translate(12 22) scale(3)".
- Text column: x 100 to x 272. All text is upper-case and printed in the printer's built-in bold condensed font; on screen Archivo at font-stretch 62 % and weight 800 is the stand-in, with each line fitted by SVG textLength = characters × the printer's glyph width ratio × cell width (lengthAdjust="spacingAndGlyphs"), so line widths match the dot budget. In the app the stand-in is the font stack named in the introduction, not Archivo, because the drawing is an image. Text is cell height / cell width in dots; baseline y = top + round(0.78 × cell height). "×" may be shown on screen.
- Part label, hero line = the spec: tier A up to 7 characters, y 6, cell 44 / 40; tier B up to 10 characters, y 6, cell 44 / 28; tier C up to 13 characters, y 12, cell 34 / 22. Name line: y 52, cell 22 / 16 (up to 17 characters). Third line: y 84, cell 22 / 17 (up to 13 characters), stopping short of the mark.
- A part's name that does not fit the name line (17 characters at the budget's own glyph ratio, 18 on a new printer) continues on the third line at a word boundary when that line would otherwise be empty (no material, no quantity), as a tool's name flows on; "M3×8" with "Socket Head Cap Screw" prints M3x8 / SOCKET HEAD CAP / SCREW, while "BHCS Machine Screw" is 18 characters, fits the second line on a new printer and does not continue; a bagged part prints "10 PCS" on the third line, and its name stays on the second (cut with `..` when it is too long). Everything that fits prints exactly as before (amendment 25).
- Third line = the material alone ("BRASS"). A quantity is added ONLY for a part kept in a bag ("BRASS  20 PCS"; the item's label quantity is set); a part loose in a compartment or bin shows no quantity. There is NO location bar and no location text on a part label: the QR and the shelf find the part, and the label never goes stale when a part moves.
- Mark: 24 × 24 dots at x 248, y 88, drawn on an 8-unit grid of 3 dots: back wall 2 units wide and 8 tall, floor 2 units thick across the bottom, front wall 2 units wide starting 3 units down, and a 2 × 2 unit module at column 3, row 3. Always black; optional.
- Place label (box, drawer, shelf, cabinet): name as the hero (same tiers), path tail at y 52 (22 / 16), kind at y 84 (22 / 17), e.g. "BOX 01" / "OFFICE / SHELF A" / "ORGANISER 6×4". Tool label: name on two lines, 32 / 24 at y 8 and y 42 (up to 11 characters each), meta at y 84 (22 / 17) and up to 13 characters. The meta line is the tool's spec, else its brand, else its category (the spec tells two calipers or wrenches apart), e.g. "2.5 MM HEX" / "DRIVER" / "HEX DRIVERS" (a tool with no spec or brand, so its category) or, for a tool that has a spec, "DIGITAL" / "CALIPERS" / "150 MM". Same QR position, text column and mark.
- The caption is Archivo running text, so "35 × 15 mm" may use spaced ×. Values set in Martian Mono never do: "35×15 mm".

**Snippet (light)**

```html
<figure style="display:flex;flex-direction:column;align-items:flex-start;gap:8px;flex:none;margin:0">
<div style="width:280px;height:120px;box-sizing:content-box;border:1px solid #C8C9CC;border-radius:10px;overflow:hidden;background:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="280" height="120" viewBox="0 0 280 120" role="img" aria-label="Label preview: Heat-set insert, M3×5×4, Brass" style="display:block"><rect width="280" height="120" fill="#FFFFFF"/><g transform="translate(12 22) scale(3)" shape-rendering="crispEdges"><path fill="#000000" d="M0 0h7v1h-7zM10 0h1v1h-1zM13 0h2v1h-2zM18 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h1v1h-1zM13 1h4v1h-4zM18 1h1v1h-1zM24 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM9 2h2v1h-2zM12 2h2v1h-2zM18 2h1v1h-1zM20 2h3v1h-3zM24 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM10 3h1v1h-1zM14 3h3v1h-3zM18 3h1v1h-1zM20 3h3v1h-3zM24 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM12 4h2v1h-2zM15 4h2v1h-2zM18 4h1v1h-1zM20 4h3v1h-3zM24 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h2v1h-2zM11 5h3v1h-3zM15 5h2v1h-2zM18 5h1v1h-1zM24 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h7v1h-7zM11 7h1v1h-1zM16 7h1v1h-1zM0 8h1v1h-1zM3 8h1v1h-1zM5 8h2v1h-2zM8 8h1v1h-1zM10 8h4v1h-4zM15 8h1v1h-1zM17 8h1v1h-1zM19 8h1v1h-1zM0 9h3v1h-3zM5 9h1v1h-1zM8 9h2v1h-2zM12 9h1v1h-1zM14 9h1v1h-1zM16 9h1v1h-1zM23 9h2v1h-2zM0 10h1v1h-1zM2 10h2v1h-2zM6 10h1v1h-1zM9 10h1v1h-1zM11 10h1v1h-1zM15 10h3v1h-3zM19 10h1v1h-1zM21 10h1v1h-1zM23 10h2v1h-2zM2 11h1v1h-1zM5 11h1v1h-1zM11 11h4v1h-4zM16 11h4v1h-4zM24 11h1v1h-1zM3 12h2v1h-2zM6 12h1v1h-1zM9 12h4v1h-4zM15 12h2v1h-2zM20 12h1v1h-1zM22 12h1v1h-1zM1 13h1v1h-1zM7 13h8v1h-8zM18 13h1v1h-1zM22 13h3v1h-3zM0 14h1v1h-1zM4 14h1v1h-1zM6 14h2v1h-2zM10 14h1v1h-1zM12 14h1v1h-1zM15 14h3v1h-3zM19 14h2v1h-2zM23 14h1v1h-1zM1 15h1v1h-1zM7 15h1v1h-1zM10 15h1v1h-1zM12 15h1v1h-1zM14 15h1v1h-1zM16 15h2v1h-2zM19 15h1v1h-1zM21 15h1v1h-1zM0 16h2v1h-2zM4 16h4v1h-4zM9 16h1v1h-1zM11 16h3v1h-3zM15 16h8v1h-8zM24 16h1v1h-1zM8 17h1v1h-1zM10 17h1v1h-1zM13 17h4v1h-4zM20 17h1v1h-1zM22 17h3v1h-3zM0 18h7v1h-7zM12 18h5v1h-5zM18 18h1v1h-1zM20 18h3v1h-3zM0 19h1v1h-1zM6 19h1v1h-1zM8 19h1v1h-1zM10 19h2v1h-2zM14 19h1v1h-1zM16 19h1v1h-1zM20 19h1v1h-1zM0 20h1v1h-1zM2 20h3v1h-3zM6 20h1v1h-1zM11 20h2v1h-2zM14 20h11v1h-11zM0 21h1v1h-1zM2 21h3v1h-3zM6 21h1v1h-1zM8 21h2v1h-2zM11 21h2v1h-2zM16 21h1v1h-1zM19 21h1v1h-1zM21 21h1v1h-1zM0 22h1v1h-1zM2 22h3v1h-3zM6 22h1v1h-1zM12 22h4v1h-4zM17 22h3v1h-3zM22 22h1v1h-1zM24 22h1v1h-1zM0 23h1v1h-1zM6 23h1v1h-1zM9 23h2v1h-2zM16 23h3v1h-3zM20 23h2v1h-2zM24 23h1v1h-1zM0 24h7v1h-7zM8 24h1v1h-1zM10 24h2v1h-2zM13 24h6v1h-6zM20 24h1v1h-1zM22 24h1v1h-1zM24 24h1v1h-1z"/></g><text x="100" y="40.6" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:44px;font-weight:800;font-stretch:62%;white-space:pre">M3×5×4</text><text x="100" y="69.3" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">HEAT-SET INSERT</text><text x="100" y="101.3" textLength="47.6" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">BRASS</text><g transform="translate(248 88)"><path fill="#000000" d="M0 0H6V18H18V9H24V24H0Z"/><rect fill="#000000" x="9" y="9" width="6" height="6"/></g></svg></div>
<figcaption style="color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">35 × 15 mm label · 1 px per printer dot (about 2× true size)</figcaption></figure>
```

<details><summary>Snippet (dark)</summary>

```html
<figure style="display:flex;flex-direction:column;align-items:flex-start;gap:8px;flex:none;margin:0">
<div style="width:280px;height:120px;box-sizing:content-box;border:1px solid #3A3D45;border-radius:10px;overflow:hidden;background:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="280" height="120" viewBox="0 0 280 120" role="img" aria-label="Label preview: Heat-set insert, M3×5×4, Brass" style="display:block"><rect width="280" height="120" fill="#FFFFFF"/><g transform="translate(12 22) scale(3)" shape-rendering="crispEdges"><path fill="#000000" d="M0 0h7v1h-7zM10 0h1v1h-1zM13 0h2v1h-2zM18 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h1v1h-1zM13 1h4v1h-4zM18 1h1v1h-1zM24 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM9 2h2v1h-2zM12 2h2v1h-2zM18 2h1v1h-1zM20 2h3v1h-3zM24 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM10 3h1v1h-1zM14 3h3v1h-3zM18 3h1v1h-1zM20 3h3v1h-3zM24 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM12 4h2v1h-2zM15 4h2v1h-2zM18 4h1v1h-1zM20 4h3v1h-3zM24 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h2v1h-2zM11 5h3v1h-3zM15 5h2v1h-2zM18 5h1v1h-1zM24 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h7v1h-7zM11 7h1v1h-1zM16 7h1v1h-1zM0 8h1v1h-1zM3 8h1v1h-1zM5 8h2v1h-2zM8 8h1v1h-1zM10 8h4v1h-4zM15 8h1v1h-1zM17 8h1v1h-1zM19 8h1v1h-1zM0 9h3v1h-3zM5 9h1v1h-1zM8 9h2v1h-2zM12 9h1v1h-1zM14 9h1v1h-1zM16 9h1v1h-1zM23 9h2v1h-2zM0 10h1v1h-1zM2 10h2v1h-2zM6 10h1v1h-1zM9 10h1v1h-1zM11 10h1v1h-1zM15 10h3v1h-3zM19 10h1v1h-1zM21 10h1v1h-1zM23 10h2v1h-2zM2 11h1v1h-1zM5 11h1v1h-1zM11 11h4v1h-4zM16 11h4v1h-4zM24 11h1v1h-1zM3 12h2v1h-2zM6 12h1v1h-1zM9 12h4v1h-4zM15 12h2v1h-2zM20 12h1v1h-1zM22 12h1v1h-1zM1 13h1v1h-1zM7 13h8v1h-8zM18 13h1v1h-1zM22 13h3v1h-3zM0 14h1v1h-1zM4 14h1v1h-1zM6 14h2v1h-2zM10 14h1v1h-1zM12 14h1v1h-1zM15 14h3v1h-3zM19 14h2v1h-2zM23 14h1v1h-1zM1 15h1v1h-1zM7 15h1v1h-1zM10 15h1v1h-1zM12 15h1v1h-1zM14 15h1v1h-1zM16 15h2v1h-2zM19 15h1v1h-1zM21 15h1v1h-1zM0 16h2v1h-2zM4 16h4v1h-4zM9 16h1v1h-1zM11 16h3v1h-3zM15 16h8v1h-8zM24 16h1v1h-1zM8 17h1v1h-1zM10 17h1v1h-1zM13 17h4v1h-4zM20 17h1v1h-1zM22 17h3v1h-3zM0 18h7v1h-7zM12 18h5v1h-5zM18 18h1v1h-1zM20 18h3v1h-3zM0 19h1v1h-1zM6 19h1v1h-1zM8 19h1v1h-1zM10 19h2v1h-2zM14 19h1v1h-1zM16 19h1v1h-1zM20 19h1v1h-1zM0 20h1v1h-1zM2 20h3v1h-3zM6 20h1v1h-1zM11 20h2v1h-2zM14 20h11v1h-11zM0 21h1v1h-1zM2 21h3v1h-3zM6 21h1v1h-1zM8 21h2v1h-2zM11 21h2v1h-2zM16 21h1v1h-1zM19 21h1v1h-1zM21 21h1v1h-1zM0 22h1v1h-1zM2 22h3v1h-3zM6 22h1v1h-1zM12 22h4v1h-4zM17 22h3v1h-3zM22 22h1v1h-1zM24 22h1v1h-1zM0 23h1v1h-1zM6 23h1v1h-1zM9 23h2v1h-2zM16 23h3v1h-3zM20 23h2v1h-2zM24 23h1v1h-1zM0 24h7v1h-7zM8 24h1v1h-1zM10 24h2v1h-2zM13 24h6v1h-6zM20 24h1v1h-1zM22 24h1v1h-1zM24 24h1v1h-1z"/></g><text x="100" y="40.6" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:44px;font-weight:800;font-stretch:62%;white-space:pre">M3×5×4</text><text x="100" y="69.3" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">HEAT-SET INSERT</text><text x="100" y="101.3" textLength="47.6" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">BRASS</text><g transform="translate(248 88)"><path fill="#000000" d="M0 0H6V18H18V9H24V24H0Z"/><rect fill="#000000" x="9" y="9" width="6" height="6"/></g></svg></div>
<figcaption style="color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">35 × 15 mm label · 1 px per printer dot (about 2× true size)</figcaption></figure>
```

</details>

### 7.20 Printer status strip

A 56 px status row: lead symbol, title (bodyStrong), detail in code role, one action.

**States**

- ready: okGlyph square, "Printer ready", ghost "Test"
- offline: wifi-off in dangerText, "Printer offline", secondary "Retry"
- out of labels: warnFill strip, ink text and icon, outlined "Calibrate"

**Rules**

- role="status" so changes are announced.
- The desktop top bar shows the same state as a compact chip.

**Snippet (light)**

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:4px 4px 4px 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px"><span style="display:block;width:12px;height:12px;background:#15904A"></span></span><span style="display:flex;flex-direction:column;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Printer ready</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">ZD420-203dpi · 35×15 mm</span></span>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Test</button></div>
```

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:4px 4px 4px 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9A1019" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M12 20h.01" /> <path d="M8.5 16.429a5 5 0 0 1 7 0" /> <path d="M5 12.859a10 10 0 0 1 5.17-2.69" /> <path d="M19 12.859a10 10 0 0 0-2.007-1.523" /> <path d="M2 8.82a15 15 0 0 1 4.177-2.643" /> <path d="M22 8.82a15 15 0 0 0-11.288-3.764" /> <path d="m2 2 20 20" /></svg><span style="display:flex;flex-direction:column;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Printer offline</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">192.0.2.10:9100</span></span>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Retry</button></div>
```

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:4px 4px 4px 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#F2B200;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0E0F12" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" /></svg><span style="display:flex;flex-direction:column;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Out of labels</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#0E0F12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Load a 35×15 mm roll</span></span>
<button type="button" style="display:inline-flex;align-items:center;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Calibrate</button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:4px 4px 4px 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE"><span style="display:flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px"><span style="display:block;width:12px;height:12px;background:#3DBE6E"></span></span><span style="display:flex;flex-direction:column;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Printer ready</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">ZD420-203dpi · 35×15 mm</span></span>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Test</button></div>
```

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:4px 4px 4px 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FF5A4F" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M12 20h.01" /> <path d="M8.5 16.429a5 5 0 0 1 7 0" /> <path d="M5 12.859a10 10 0 0 1 5.17-2.69" /> <path d="M19 12.859a10 10 0 0 0-2.007-1.523" /> <path d="M2 8.82a15 15 0 0 1 4.177-2.643" /> <path d="M22 8.82a15 15 0 0 0-11.288-3.764" /> <path d="m2 2 20 20" /></svg><span style="display:flex;flex-direction:column;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Printer offline</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">192.0.2.10:9100</span></span>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Retry</button></div>
```

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:4px 4px 4px 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#FFD23F;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0E0F12" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" /></svg><span style="display:flex;flex-direction:column;flex:1;min-width:0"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Out of labels</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#0E0F12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Load a 35×15 mm roll</span></span>
<button type="button" style="display:inline-flex;align-items:center;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">Calibrate</button></div>
```

</details>

### 7.21 Toast

Inverse ink strip, radius 4, 52 px, a 20 px icon, one sentence, optional Undo in accentOnInverse. Bottom of the screen, 8 px above the tab bar or action bar.

**States**

- success with Undo (role="status")
- info without action
- error: triangle-alert icon, text stays onInverse, one recovery action (Retry), role="alert"

**Rules**

- Stays 5 s, 10 s when it has Undo. Errors stay until dismissed or retried. One toast at a time.
- The toast is inverse in both themes; never tint it red. The icon and the words carry the error.

**Snippet (light)**

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:4px 4px 4px 16px;box-sizing:border-box;border-radius:4px;background:#0E0F12;color:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg><span style="flex:1;min-width:0;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Removed 1. 131 left.</span>
<button type="button" style="height:44px;padding:0 12px;border:0;background:transparent;color:#7480FF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;text-decoration:underline;text-underline-offset:3px;cursor:pointer">Undo</button></div>
```

```html
<div role="alert" style="display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:4px 4px 4px 16px;box-sizing:border-box;border-radius:4px;background:#0E0F12;color:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" /></svg><span style="flex:1;min-width:0;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Printer offline. Not printed.</span>
<button type="button" style="height:44px;padding:0 12px;border:0;background:transparent;color:#7480FF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;text-decoration:underline;text-underline-offset:3px;cursor:pointer">Retry</button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div role="status" style="display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:4px 4px 4px 16px;box-sizing:border-box;border-radius:4px;background:#F1F1EE;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg><span style="flex:1;min-width:0;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Removed 1. 131 left.</span>
<button type="button" style="height:44px;padding:0 12px;border:0;background:transparent;color:#2F3CFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;text-decoration:underline;text-underline-offset:3px;cursor:pointer">Undo</button></div>
```

```html
<div role="alert" style="display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:4px 4px 4px 16px;box-sizing:border-box;border-radius:4px;background:#F1F1EE;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /> <path d="M12 9v4" /> <path d="M12 17h.01" /></svg><span style="flex:1;min-width:0;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Printer offline. Not printed.</span>
<button type="button" style="height:44px;padding:0 12px;border:0;background:transparent;color:#2F3CFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;text-decoration:underline;text-underline-offset:3px;cursor:pointer">Retry</button></div>
```

</details>

### 7.22 Empty state

A label card (surface, 1 px wall border, radius 10) with centred content: the empty bin (the mark without its module) at 48 px in ink, an h3, one or two sentences in muted, one secondary button. When it replaces the rows of an existing list card, drop its own border and radius.

**States**

- no results
- nothing low
- empty place

**Rules**

- Say what is empty and what to do next. No illustrations beyond the bin.

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;align-items:center;gap:12px;width:100%;box-sizing:border-box;padding:24px 16px;text-align:center;background:#FFFFFF;border:1px solid #0E0F12;border-radius:10px;color:#0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 240 240" aria-hidden="true" style="display:block"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/></svg>
<h3 style="margin:0;font-size:18px;line-height:24px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Nothing is low</h3>
<p style="margin:0;max-width:280px;color:#575A60;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Every part is above its minimum. Set a minimum on an item to see it here.</p>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Show all items</button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;align-items:center;gap:12px;width:100%;box-sizing:border-box;padding:24px 16px;text-align:center;background:#17181C;border:1px solid #8C9099;border-radius:10px;color:#F1F1EE">
<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 240 240" aria-hidden="true" style="display:block"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/></svg>
<h3 style="margin:0;font-size:18px;line-height:24px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Nothing is low</h3>
<p style="margin:0;max-width:280px;color:#A3A6AD;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Every part is above its minimum. Set a minimum on an item to see it here.</p>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Show all items</button></div>
```

</details>

### 7.23 Stock-check progress

One square per compartment or item to count: counted = ink, current = accent, remaining = surface with a 1 px muted border. Count text in the code role.

**States**

- in progress
- complete: all ink, text "9 of 9 counted"
- more than 40 steps: one continuous 12 px bar, 1 px muted border, ink fill on surface (no current-step square)

**Rules**

- role="progressbar" with aria-valuenow / max.
- Up to 40 steps: one square per step (they stay at least 6 px wide on a phone). Above 40: the continuous bar.

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%;color:#0E0F12">
<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Box 01 · stock check</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">6 of 9 counted</span></div>
<div role="progressbar" aria-label="Stock check progress" aria-valuemin="0" aria-valuemax="9" aria-valuenow="6" style="display:grid;grid-template-columns:repeat(9,1fr);gap:2px"><span style="display:block;height:12px;box-sizing:border-box;background:#0E0F12"></span><span style="display:block;height:12px;box-sizing:border-box;background:#0E0F12"></span><span style="display:block;height:12px;box-sizing:border-box;background:#0E0F12"></span><span style="display:block;height:12px;box-sizing:border-box;background:#0E0F12"></span><span style="display:block;height:12px;box-sizing:border-box;background:#0E0F12"></span><span style="display:block;height:12px;box-sizing:border-box;background:#0E0F12"></span><span style="display:block;height:12px;box-sizing:border-box;background:#2F3CFF"></span><span style="display:block;height:12px;box-sizing:border-box;background:#FFFFFF;border:1px solid #575A60"></span><span style="display:block;height:12px;box-sizing:border-box;background:#FFFFFF;border:1px solid #575A60"></span></div></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%;color:#0E0F12">
<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Box 01 · stock check</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">6 of 9 counted</span></div>
<div role="progressbar" aria-label="Stock check progress" aria-valuemin="0" aria-valuemax="9" aria-valuenow="6" style="height:12px;box-sizing:border-box;border:1px solid #575A60;background:#FFFFFF"><span style="display:block;width:66.7%;height:100%;background:#0E0F12"></span></div></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%;color:#F1F1EE">
<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Box 01 · stock check</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">6 of 9 counted</span></div>
<div role="progressbar" aria-label="Stock check progress" aria-valuemin="0" aria-valuemax="9" aria-valuenow="6" style="display:grid;grid-template-columns:repeat(9,1fr);gap:2px"><span style="display:block;height:12px;box-sizing:border-box;background:#F1F1EE"></span><span style="display:block;height:12px;box-sizing:border-box;background:#F1F1EE"></span><span style="display:block;height:12px;box-sizing:border-box;background:#F1F1EE"></span><span style="display:block;height:12px;box-sizing:border-box;background:#F1F1EE"></span><span style="display:block;height:12px;box-sizing:border-box;background:#F1F1EE"></span><span style="display:block;height:12px;box-sizing:border-box;background:#F1F1EE"></span><span style="display:block;height:12px;box-sizing:border-box;background:#7480FF"></span><span style="display:block;height:12px;box-sizing:border-box;background:#17181C;border:1px solid #A3A6AD"></span><span style="display:block;height:12px;box-sizing:border-box;background:#17181C;border:1px solid #A3A6AD"></span></div></div>
```

```html
<div style="display:flex;flex-direction:column;gap:8px;width:100%;color:#F1F1EE">
<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><span style="font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">Box 01 · stock check</span><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">6 of 9 counted</span></div>
<div role="progressbar" aria-label="Stock check progress" aria-valuemin="0" aria-valuemax="9" aria-valuenow="6" style="height:12px;box-sizing:border-box;border:1px solid #A3A6AD;background:#17181C"><span style="display:block;width:66.7%;height:100%;background:#F1F1EE"></span></div></div>
```

</details>

### 7.24 Bottom sheet (scan result)

Surface panel attached to the bottom edge, radius 10 on top corners, 1 px wall border, 36×4 grabber. Scan result: photo, "Found it" (h2; the display role is desktop-only), name and spec, glyph + qtyXL + location chip with the canonical code, quick amounts, primary "Open item" (52). On the scanner the sheet uses the dark snippet whatever the app theme.

**States**

- peek, in stock: solid glyph, quantity, location chip, primary "Open item"
- peek, low: outlined glyph, quantity, location chip, then the warn chip "LOW · MIN n" after it on the quantity line (the line wraps when it does not fit); a secondary "Reorder" (52) sits beside the primary
- peek, out: empty-bin glyph, "0", location chip, danger chip "OUT"; secondary "Reorder" beside the primary
- expanded (drag up): adds location breadcrumb and recent movements
- dismissed: swipe down or Close

**Rules**

- Scrim behind it. On the scanner use the dark tokens.
- Low and out are never shown by glyph alone: the chip carries the word, as in the list rows (7.5).
- The primary stays "Open item" and stays last, with flex:1; Reorder never becomes a second primary.

**Snippet (light)**

```html
<section role="dialog" aria-modal="true" aria-labelledby="scan-title" style="display:flex;flex-direction:column;gap:12px;width:100%;padding:8px 16px 16px;box-sizing:border-box;border:1px solid #0E0F12;border-bottom:0;border-radius:10px 10px 0 0;background:#FFFFFF;color:#0E0F12"><span aria-hidden="true" style="display:block;align-self:center;width:36px;height:4px;border-radius:2px;background:#575A60"></span>
<div style="display:flex;align-items:flex-start;gap:12px"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
<h2 id="scan-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Found it</h2>
<p style="margin:0;color:#0E0F12;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Heat-set insert</p>
<p style="margin:0;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;">M3×5×4</p></div>
<button type="button" aria-label="Close" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;">132</span><span style="color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">left in</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></div>
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(4,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Open item</button></section>
```

```html
<section role="dialog" aria-modal="true" aria-labelledby="scan-title" style="display:flex;flex-direction:column;gap:12px;width:100%;padding:8px 16px 16px;box-sizing:border-box;border:1px solid #0E0F12;border-bottom:0;border-radius:10px 10px 0 0;background:#FFFFFF;color:#0E0F12"><span aria-hidden="true" style="display:block;align-self:center;width:36px;height:4px;border-radius:2px;background:#575A60"></span>
<div style="display:flex;align-items:flex-start;gap:12px"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
<h2 id="scan-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Found it</h2>
<p style="margin:0;color:#0E0F12;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Socket cap screw</p>
<p style="margin:0;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;">M3×23</p></div>
<button type="button" aria-label="Close" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M100 100V140H140V100Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;">6</span><span style="color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">left in</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / A1</span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F2B200;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span></div>
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(4,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
<div style="display:flex;gap:8px">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" /> <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" /> <circle cx="18" cy="20" r="2" /> <circle cx="8" cy="20" r="2" /></svg>Reorder</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">Open item</button></div></section>
```

```html
<section role="dialog" aria-modal="true" aria-labelledby="scan-title" style="display:flex;flex-direction:column;gap:12px;width:100%;padding:8px 16px 16px;box-sizing:border-box;border:1px solid #0E0F12;border-bottom:0;border-radius:10px 10px 0 0;background:#FFFFFF;color:#0E0F12"><span aria-hidden="true" style="display:block;align-self:center;width:36px;height:4px;border-radius:2px;background:#575A60"></span>
<div style="display:flex;align-items:flex-start;gap:12px"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
<h2 id="scan-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Found it</h2>
<p style="margin:0;color:#0E0F12;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Button head screw</p>
<p style="margin:0;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;">M3×12</p></div>
<button type="button" aria-label="Close" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;">0</span><span style="color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">left in</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / C2</span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#9A1019;color:#FFFFFF;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span></div>
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(4,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
<div style="display:flex;gap:8px">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" /> <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" /> <circle cx="18" cy="20" r="2" /> <circle cx="8" cy="20" r="2" /></svg>Reorder</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">Open item</button></div></section>
```

<details><summary>Snippet (dark)</summary>

```html
<section role="dialog" aria-modal="true" aria-labelledby="scan-title" style="display:flex;flex-direction:column;gap:12px;width:100%;padding:8px 16px 16px;box-sizing:border-box;border:1px solid #8C9099;border-bottom:0;border-radius:10px 10px 0 0;background:#17181C;color:#F1F1EE"><span aria-hidden="true" style="display:block;align-self:center;width:36px;height:4px;border-radius:2px;background:#A3A6AD"></span>
<div style="display:flex;align-items:flex-start;gap:12px"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
<h2 id="scan-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Found it</h2>
<p style="margin:0;color:#F1F1EE;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Heat-set insert</p>
<p style="margin:0;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;">M3×5×4</p></div>
<button type="button" aria-label="Close" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;">132</span><span style="color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">left in</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></div>
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(4,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Open item</button></section>
```

```html
<section role="dialog" aria-modal="true" aria-labelledby="scan-title" style="display:flex;flex-direction:column;gap:12px;width:100%;padding:8px 16px 16px;box-sizing:border-box;border:1px solid #8C9099;border-bottom:0;border-radius:10px 10px 0 0;background:#17181C;color:#F1F1EE"><span aria-hidden="true" style="display:block;align-self:center;width:36px;height:4px;border-radius:2px;background:#A3A6AD"></span>
<div style="display:flex;align-items:flex-start;gap:12px"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
<h2 id="scan-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Found it</h2>
<p style="margin:0;color:#F1F1EE;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Socket cap screw</p>
<p style="margin:0;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;">M3×23</p></div>
<button type="button" aria-label="Close" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#F1F1EE" fill-rule="evenodd" d="M90 90H150V150H90Z M100 100V140H140V100Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;">6</span><span style="color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">left in</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / A1</span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#FFD23F;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span></div>
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(4,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
<div style="display:flex;gap:8px">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" /> <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" /> <circle cx="18" cy="20" r="2" /> <circle cx="8" cy="20" r="2" /></svg>Reorder</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">Open item</button></div></section>
```

```html
<section role="dialog" aria-modal="true" aria-labelledby="scan-title" style="display:flex;flex-direction:column;gap:12px;width:100%;padding:8px 16px 16px;box-sizing:border-box;border:1px solid #8C9099;border-bottom:0;border-radius:10px 10px 0 0;background:#17181C;color:#F1F1EE"><span aria-hidden="true" style="display:block;align-self:center;width:36px;height:4px;border-radius:2px;background:#A3A6AD"></span>
<div style="display:flex;align-items:flex-start;gap:12px"><span style="display:block;flex:none;width:48px;height:48px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="48" height="48" style="display:block;width:48px;height:48px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
<h2 id="scan-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Found it</h2>
<p style="margin:0;color:#F1F1EE;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Button head screw</p>
<p style="margin:0;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;">M3×12</p></div>
<button type="button" aria-label="Close" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:48px;line-height:52px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.02em;">0</span><span style="color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">left in</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / C2</span><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F0443A;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span></div>
<div role="group" aria-label="Quick amounts" style="display:grid;width:100%;grid-template-columns:repeat(4,1fr);gap:8px">
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−5</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">−1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+1</button>
<button type="button" style="height:44px;min-width:44px;padding:0;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:700;font-stretch:75%;letter-spacing:0em;font-size:16px;cursor:pointer">+50</button></div>
<div style="display:flex;gap:8px">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" /> <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" /> <circle cx="18" cy="20" r="2" /> <circle cx="8" cy="20" r="2" /></svg>Reorder</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">Open item</button></div></section>
```

</details>

### 7.25 Desktop sidebar item

44 px link with a 20 px icon and body label inside the 240 px sidebar.

**States**

- default: ink on surface
- hover: surface2
- active: inverse fill, onInverse, bodyStrong, aria-current="page"
- focus-visible: focus ring

**Rules**

- Order: Inventory, Places, Stock check, Labels, Reorder, Settings.

**Snippet (light)**

```html
<a href="/inventory" aria-current="page" style="display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;box-sizing:border-box;border-radius:4px;background:#0E0F12;color:#FFFFFF;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /> <path d="M12 22V12" /> <polyline points="3.29 7 12 12 20.71 7" /> <path d="m7.5 4.27 9 5.15" /></svg>Inventory</a>
```

```html
<a href="/places" style="display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;box-sizing:border-box;border-radius:4px;background:transparent;color:#0E0F12;text-decoration:none;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="7" height="7" x="3" y="3" rx="1" /> <rect width="7" height="7" x="14" y="3" rx="1" /> <rect width="7" height="7" x="14" y="14" rx="1" /> <rect width="7" height="7" x="3" y="14" rx="1" /></svg>Places</a>
```

<details><summary>Snippet (dark)</summary>

```html
<a href="/inventory" aria-current="page" style="display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;box-sizing:border-box;border-radius:4px;background:#F1F1EE;color:#0E0F12;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /> <path d="M12 22V12" /> <polyline points="3.29 7 12 12 20.71 7" /> <path d="m7.5 4.27 9 5.15" /></svg>Inventory</a>
```

```html
<a href="/places" style="display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;box-sizing:border-box;border-radius:4px;background:transparent;color:#F1F1EE;text-decoration:none;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="7" height="7" x="3" y="3" rx="1" /> <rect width="7" height="7" x="14" y="3" rx="1" /> <rect width="7" height="7" x="14" y="14" rx="1" /> <rect width="7" height="7" x="3" y="14" rx="1" /></svg>Places</a>
```

</details>

### 7.26 Desktop top bar

64 px, surface, hairline bottom. Search (max 480; a 48 px field with a 44 px input, like the phone field) on the left; the printer status chip and the primary Add button on the right.

**States**

- printer chip mirrors the printer strip: okGlyph square / wifi-off dangerText / warnFill chip

**Rules**

- Add item is the one primary on the desktop Inventory list; detail-panel actions are secondary. "Add part here" and "Add tool here" are the kind-specific actions on a place page.

**Snippet (light)**

```html
<header style="display:flex;align-items:center;gap:16px;width:100%;height:64px;padding:0 24px;box-sizing:border-box;background:#FFFFFF;border-bottom:1px solid #C8C9CC;color:#0E0F12">
<div style="display:flex;align-items:center;gap:8px;flex:1;max-width:480px;height:48px;padding-left:12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#575A60" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21 21-4.34-4.34" /> <circle cx="11" cy="11" r="8" /></svg>
<label for="desk-search" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Search inventory</label>
<input id="desk-search" type="search" placeholder="Name, spec or code" style="flex:1;min-width:0;height:44px;padding:0;border:0;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;"></div><span style="flex:1"></span>
<a href="/settings/printer" style="display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;color:#0E0F12;text-decoration:none;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:600;font-stretch:75%;letter-spacing:0em;"><span style="display:block;width:10px;height:10px;background:#15904A"></span>ZD420-203dpi · Ready</a>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg>Add part</button></header>
```

<details><summary>Snippet (dark)</summary>

```html
<header style="display:flex;align-items:center;gap:16px;width:100%;height:64px;padding:0 24px;box-sizing:border-box;background:#17181C;border-bottom:1px solid #3A3D45;color:#F1F1EE">
<div style="display:flex;align-items:center;gap:8px;flex:1;max-width:480px;height:48px;padding-left:12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#A3A6AD" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m21 21-4.34-4.34" /> <circle cx="11" cy="11" r="8" /></svg>
<label for="desk-search" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Search inventory</label>
<input id="desk-search" type="search" placeholder="Name, spec or code" style="flex:1;min-width:0;height:44px;padding:0;border:0;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;"></div><span style="flex:1"></span>
<a href="/settings/printer" style="display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;color:#F1F1EE;text-decoration:none;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:600;font-stretch:75%;letter-spacing:0em;"><span style="display:block;width:10px;height:10px;background:#3DBE6E"></span>ZD420-203dpi · Ready</a>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg>Add part</button></header>
```

</details>

### 7.27 Desktop table header and row

Header 40 px on surface2 in capsLabel muted with a 1 px wall underline. Rows 56 px with hairlines. Columns: selection marker (24) · Name link, fills the row height (rest) · Spec (92) · Material (128) · Quantity: glyph 20 + qtySm in a 3ch right-aligned box, then the short LOW or OUT chip (132) · Minimum (68) · Place (its content) · Code (60).

**States**

- in stock: solid-module glyph + quantity, no chip
- low: outlined-module glyph + quantity + warn chip "LOW" after the number (the minimum is the next column)
- out: empty-bin glyph + "0" + danger chip "OUT" after the number
- hover: surface2
- selected: accentQuiet background + 8 px accent square marker (accent on accentQuiet 5.40:1 light, 3.96:1 dark), aria-selected="true" (chips keep their fills)
- focus-visible: focus ring on the name link

**Rules**

- Low and out always show the chip: a 4 px glyph difference is never the only signal.
- The table condenses by its own width, with the detail panel docked or not (a container query on its wrapper). The table gives up Material and Code before it cuts a place. All seven columns show only when the table is at least as wide as the fixed columns (504 px with the marker) plus Name's 200 px plus the longest place of the rows shown (about 890 px for "Garage / Wall rack +1"); the container query uses the smallest of the fixed widths 860, 920, 980, 1040, 1100, 1160, 1220 and 1280 px that holds that. Place takes the width its content needs (estimated from the chip's monospace text), with no percentage cap, down to what leaves Name 200 px, and Name takes the rest. A place is cut with an ellipsis only when even the condensed set (about 516 px plus the place) cannot hold it; its "+n" never is. Spec is 92 px. From a 1024 px window the table never scrolls sideways (amendment 17).
- Name truncates with ellipsis; never wrap rows. The widths above include 12 px cell padding each side; the two snippets below are the layout before amendment 29 (a Status column, "LOW · MIN 10" in it, Location instead of Place, no Minimum or Code); the columns and widths of the first paragraph of this section are the ones the table has.

**Snippet (light)**

```html
<table style="width:100%;table-layout:fixed;border-collapse:collapse;background:#FFFFFF">
<thead>
<tr style="height:40px;background:#E2E2E2">
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #0E0F12;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:12px;padding:0 0 0 12px"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Selected</span></th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #0E0F12;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:72px">Stock</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #0E0F12;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Name</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #0E0F12;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:88px">Spec</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #0E0F12;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:104px">Location</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #0E0F12;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:112px">Status</th></tr></thead>
<tbody>
<tr aria-selected="true" style="height:56px;background:#E6E8FF;color:#0E0F12">
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;padding:0 0 0 12px"><span style="display:block;width:8px;height:8px;background:#2F3CFF"></span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">132</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#0E0F12;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Heat-set insert</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3×5×4</td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"></td></tr>
<tr style="height:56px;background:#FFFFFF;color:#0E0F12">
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;padding:0 0 0 12px"></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#0E0F12" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">6</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#0E0F12;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Socket cap screw</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3×23</td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / A1</span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F2B200;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span></td></tr>
<tr style="height:56px;background:#FFFFFF;color:#0E0F12">
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;padding:0 0 0 12px"></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#9A1019" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">0</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#0E0F12;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Button head screw</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3×12</td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / C2</span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#9A1019;color:#FFFFFF;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span></td></tr>
<tr style="height:56px;background:#FFFFFF;color:#0E0F12">
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;padding:0 0 0 12px"></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">210</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#0E0F12;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Hex nut</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;color:#575A60;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3</td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / D1</span></td>
<td style="padding:0 12px;border-bottom:1px solid #C8C9CC;"></td></tr></tbody></table>
```

<details><summary>Snippet (dark)</summary>

```html
<table style="width:100%;table-layout:fixed;border-collapse:collapse;background:#17181C">
<thead>
<tr style="height:40px;background:#22242A">
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #8C9099;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:12px;padding:0 0 0 12px"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Selected</span></th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #8C9099;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:72px">Stock</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #8C9099;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Name</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #8C9099;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:88px">Spec</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #8C9099;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:104px">Location</th>
<th scope="col" style="padding:0 12px;text-align:left;border-bottom:1px solid #8C9099;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;;width:112px">Status</th></tr></thead>
<tbody>
<tr aria-selected="true" style="height:56px;background:#262B5C;color:#F1F1EE">
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;padding:0 0 0 12px"><span style="display:block;width:8px;height:8px;background:#7480FF"></span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">132</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#F1F1EE;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Heat-set insert</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3×5×4</td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"></td></tr>
<tr style="height:56px;background:#17181C;color:#F1F1EE">
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;padding:0 0 0 12px"></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Low stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><path fill="#F1F1EE" fill-rule="evenodd" d="M90 90H150V150H90Z M105 105V135H135V105Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">6</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#F1F1EE;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Socket cap screw</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3×23</td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / A1</span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#FFD23F;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">LOW · MIN 10</span></td></tr>
<tr style="height:56px;background:#17181C;color:#F1F1EE">
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;padding:0 0 0 12px"></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="Out of stock" style="display:block;flex:none"><path fill="#FF5A4F" d="M0 0H60V180H180V90H240V240H0Z"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">0</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#F1F1EE;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Button head screw</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3×12</td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 02 / C2</span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#F0443A;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap">OUT</span></td></tr>
<tr style="height:56px;background:#17181C;color:#F1F1EE">
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;padding:0 0 0 12px"></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="-30 -30 300 300" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;min-width:3ch;text-align:right">210</span></span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
<a href="/items/42" style="display:flex;align-items:center;height:56px;overflow:hidden;color:#F1F1EE;text-decoration:none;font-size:16px;line-height:22px;font-weight:600;font-stretch:100%;letter-spacing:0em;"><span style="overflow:hidden;text-overflow:ellipsis">Hex nut</span></a></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;color:#A3A6AD;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;white-space:nowrap">M3</td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / D1</span></td>
<td style="padding:0 12px;border-bottom:1px solid #3A3D45;"></td></tr></tbody></table>
```

</details>

### 7.28 Desktop detail panel

400 px panel docked right at ≥1440 (overlays below that), 1 px wall left border. Eyebrow with code + close, photo 72, h2 name, spec, glyph + qty + min + location chip, stepper, label preview, secondary Print label. Natural height about 500 px, more for a part with a long reorder block (about 1150 px for a bare part). Docked, the 400 px column is as tall as the shell and the panel is laid over it (absolute, all four edges), so a panel taller than the window scrolls inside itself and the page does not get a scrollbar of its own. From 1440 px the docked panel's surface reaches the bottom edge of the window: the dock column takes main's 1.5 rem foot as a negative bottom margin, and the page is still no taller than the window (amendment 22). Below 1440 px the overlaid panel and its scrim reach the bottom edge too: both extend 1.5 rem below the shell (the foot `main` keeps under it), so no strip of page background shows under them at 1024 × 700 or 1280 × 800 (amendment 22).

**States**

- open / closed
- shorter window than content (768 px laptop, board): the panel scrolls inside itself, and the page does not; the stepper stays 52 px and the button 44 px
- editing: fields replace the read-only values; Save becomes the primary and Add item in the top bar is hidden

**Rules**

- The aside is a flex column with overflow-y:auto, and every direct child has flex:none. Without that, flex-shrink squeezes the stepper and the Print label button under their 52 / 44 px minimums when the window is short.
- Close returns focus to the selected row.

**Snippet (light)**

```html
<aside aria-label="Item details" style="display:flex;flex-direction:column;gap:12px;width:100%;height:100%;overflow-y:auto;padding:12px 24px 24px;box-sizing:border-box;background:#FFFFFF;border-left:1px solid #0E0F12;color:#0E0F12">
<div style="display:flex;align-items:center;justify-content:space-between;flex:none"><span style="color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Part · AB012</span>
<button type="button" aria-label="Close details" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#0E0F12;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;gap:16px;align-items:flex-start;flex:none"><span style="display:block;flex:none;width:72px;height:72px;box-sizing:border-box;border:1px solid #C8C9CC;border-radius:4px;overflow:hidden;background:#E2E2E2"><img src="/media/items/42.jpg" alt="" width="72" height="72" style="display:block;width:72px;height:72px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:4px;min-width:0">
<h2 style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Heat-set insert</h2><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#575A60">M3×5×4 · Brass</span><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#0E0F12" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#15904A" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;">132</span><span style="color:#575A60;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">min 20</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#E2E2E2;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></span></div></div>
<div style="display:flex;align-items:stretch;width:100%;height:52px;flex:none;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;overflow:hidden;background:#FFFFFF">
<button type="button" aria-label="Remove 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#FFFFFF;color:#0E0F12;cursor:pointer;border-right:1px solid #0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /></svg></button>
<label for="qty-42" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Quantity</label>
<input id="qty-42" type="text" inputmode="numeric" value="132" style="flex:1;min-width:0;height:50px;padding:0;border:0;text-align:center;background:transparent;color:#0E0F12;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;">
<button type="button" aria-label="Add 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#FFFFFF;color:#0E0F12;cursor:pointer;border-left:1px solid #0E0F12">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></div>
<figure style="display:flex;flex-direction:column;align-items:flex-start;gap:8px;flex:none;margin:0">
<div style="width:280px;height:120px;box-sizing:content-box;border:1px solid #C8C9CC;border-radius:10px;overflow:hidden;background:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="280" height="120" viewBox="0 0 280 120" role="img" aria-label="Label preview: Heat-set insert, M3×5×4, Brass" style="display:block"><rect width="280" height="120" fill="#FFFFFF"/><g transform="translate(12 22) scale(3)" shape-rendering="crispEdges"><path fill="#000000" d="M0 0h7v1h-7zM10 0h1v1h-1zM13 0h2v1h-2zM18 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h1v1h-1zM13 1h4v1h-4zM18 1h1v1h-1zM24 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM9 2h2v1h-2zM12 2h2v1h-2zM18 2h1v1h-1zM20 2h3v1h-3zM24 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM10 3h1v1h-1zM14 3h3v1h-3zM18 3h1v1h-1zM20 3h3v1h-3zM24 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM12 4h2v1h-2zM15 4h2v1h-2zM18 4h1v1h-1zM20 4h3v1h-3zM24 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h2v1h-2zM11 5h3v1h-3zM15 5h2v1h-2zM18 5h1v1h-1zM24 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h7v1h-7zM11 7h1v1h-1zM16 7h1v1h-1zM0 8h1v1h-1zM3 8h1v1h-1zM5 8h2v1h-2zM8 8h1v1h-1zM10 8h4v1h-4zM15 8h1v1h-1zM17 8h1v1h-1zM19 8h1v1h-1zM0 9h3v1h-3zM5 9h1v1h-1zM8 9h2v1h-2zM12 9h1v1h-1zM14 9h1v1h-1zM16 9h1v1h-1zM23 9h2v1h-2zM0 10h1v1h-1zM2 10h2v1h-2zM6 10h1v1h-1zM9 10h1v1h-1zM11 10h1v1h-1zM15 10h3v1h-3zM19 10h1v1h-1zM21 10h1v1h-1zM23 10h2v1h-2zM2 11h1v1h-1zM5 11h1v1h-1zM11 11h4v1h-4zM16 11h4v1h-4zM24 11h1v1h-1zM3 12h2v1h-2zM6 12h1v1h-1zM9 12h4v1h-4zM15 12h2v1h-2zM20 12h1v1h-1zM22 12h1v1h-1zM1 13h1v1h-1zM7 13h8v1h-8zM18 13h1v1h-1zM22 13h3v1h-3zM0 14h1v1h-1zM4 14h1v1h-1zM6 14h2v1h-2zM10 14h1v1h-1zM12 14h1v1h-1zM15 14h3v1h-3zM19 14h2v1h-2zM23 14h1v1h-1zM1 15h1v1h-1zM7 15h1v1h-1zM10 15h1v1h-1zM12 15h1v1h-1zM14 15h1v1h-1zM16 15h2v1h-2zM19 15h1v1h-1zM21 15h1v1h-1zM0 16h2v1h-2zM4 16h4v1h-4zM9 16h1v1h-1zM11 16h3v1h-3zM15 16h8v1h-8zM24 16h1v1h-1zM8 17h1v1h-1zM10 17h1v1h-1zM13 17h4v1h-4zM20 17h1v1h-1zM22 17h3v1h-3zM0 18h7v1h-7zM12 18h5v1h-5zM18 18h1v1h-1zM20 18h3v1h-3zM0 19h1v1h-1zM6 19h1v1h-1zM8 19h1v1h-1zM10 19h2v1h-2zM14 19h1v1h-1zM16 19h1v1h-1zM20 19h1v1h-1zM0 20h1v1h-1zM2 20h3v1h-3zM6 20h1v1h-1zM11 20h2v1h-2zM14 20h11v1h-11zM0 21h1v1h-1zM2 21h3v1h-3zM6 21h1v1h-1zM8 21h2v1h-2zM11 21h2v1h-2zM16 21h1v1h-1zM19 21h1v1h-1zM21 21h1v1h-1zM0 22h1v1h-1zM2 22h3v1h-3zM6 22h1v1h-1zM12 22h4v1h-4zM17 22h3v1h-3zM22 22h1v1h-1zM24 22h1v1h-1zM0 23h1v1h-1zM6 23h1v1h-1zM9 23h2v1h-2zM16 23h3v1h-3zM20 23h2v1h-2zM24 23h1v1h-1zM0 24h7v1h-7zM8 24h1v1h-1zM10 24h2v1h-2zM13 24h6v1h-6zM20 24h1v1h-1zM22 24h1v1h-1zM24 24h1v1h-1z"/></g><text x="100" y="40.6" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:44px;font-weight:800;font-stretch:62%;white-space:pre">M3×5×4</text><text x="100" y="69.3" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">HEAT-SET INSERT</text><text x="100" y="101.3" textLength="47.6" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">BRASS</text><g transform="translate(248 88)"><path fill="#000000" d="M0 0H6V18H18V9H24V24H0Z"/><rect fill="#000000" x="9" y="9" width="6" height="6"/></g></svg></div>
<figcaption style="color:#575A60;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">35 × 15 mm label · 1 px per printer dot (about 2× true size)</figcaption></figure>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:none;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Print label</button></aside>
```

<details><summary>Snippet (dark)</summary>

```html
<aside aria-label="Item details" style="display:flex;flex-direction:column;gap:12px;width:100%;height:100%;overflow-y:auto;padding:12px 24px 24px;box-sizing:border-box;background:#17181C;border-left:1px solid #8C9099;color:#F1F1EE">
<div style="display:flex;align-items:center;justify-content:space-between;flex:none"><span style="color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Part · AB012</span>
<button type="button" aria-label="Close details" style="display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:transparent;color:#F1F1EE;cursor:pointer;">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button></div>
<div style="display:flex;gap:16px;align-items:flex-start;flex:none"><span style="display:block;flex:none;width:72px;height:72px;box-sizing:border-box;border:1px solid #3A3D45;border-radius:4px;overflow:hidden;background:#22242A"><img src="/media/items/42.jpg" alt="" width="72" height="72" style="display:block;width:72px;height:72px;object-fit:cover"></span>
<div style="display:flex;flex-direction:column;gap:4px;min-width:0">
<h2 style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Heat-set insert</h2><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:14px;line-height:20px;font-weight:400;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">M3×5×4 · Brass</span><span style="display:flex;align-items:center;gap:8px">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 240 240" role="img" aria-label="In stock" style="display:block;flex:none"><path fill="#F1F1EE" d="M0 0H60V180H180V90H240V240H0Z"/><rect fill="#3DBE6E" x="90" y="90" width="60" height="60"/></svg><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;">132</span><span style="color:#A3A6AD;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">min 20</span><span style="display:inline-flex;align-items:center;height:24px;padding:0 8px;box-sizing:border-box;border-radius:2px;background:#22242A;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;white-space:nowrap">Box 01 / B2</span></span></div></div>
<div style="display:flex;align-items:stretch;width:100%;height:52px;flex:none;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;overflow:hidden;background:#17181C">
<button type="button" aria-label="Remove 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#17181C;color:#F1F1EE;cursor:pointer;border-right:1px solid #8C9099">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /></svg></button>
<label for="qty-42" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Quantity</label>
<input id="qty-42" type="text" inputmode="numeric" value="132" style="flex:1;min-width:0;height:50px;padding:0;border:0;text-align:center;background:transparent;color:#F1F1EE;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:24px;line-height:28px;font-weight:700;font-stretch:87.5%;letter-spacing:-0.01em;color-scheme:dark;">
<button type="button" aria-label="Add 1" style="display:flex;align-items:center;justify-content:center;flex:none;width:52px;height:50px;padding:0;border:0;background:#17181C;color:#F1F1EE;cursor:pointer;border-left:1px solid #8C9099">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></button></div>
<figure style="display:flex;flex-direction:column;align-items:flex-start;gap:8px;flex:none;margin:0">
<div style="width:280px;height:120px;box-sizing:content-box;border:1px solid #3A3D45;border-radius:10px;overflow:hidden;background:#FFFFFF">
<svg xmlns="http://www.w3.org/2000/svg" width="280" height="120" viewBox="0 0 280 120" role="img" aria-label="Label preview: Heat-set insert, M3×5×4, Brass" style="display:block"><rect width="280" height="120" fill="#FFFFFF"/><g transform="translate(12 22) scale(3)" shape-rendering="crispEdges"><path fill="#000000" d="M0 0h7v1h-7zM10 0h1v1h-1zM13 0h2v1h-2zM18 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h1v1h-1zM13 1h4v1h-4zM18 1h1v1h-1zM24 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM9 2h2v1h-2zM12 2h2v1h-2zM18 2h1v1h-1zM20 2h3v1h-3zM24 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM10 3h1v1h-1zM14 3h3v1h-3zM18 3h1v1h-1zM20 3h3v1h-3zM24 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM12 4h2v1h-2zM15 4h2v1h-2zM18 4h1v1h-1zM20 4h3v1h-3zM24 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h2v1h-2zM11 5h3v1h-3zM15 5h2v1h-2zM18 5h1v1h-1zM24 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h7v1h-7zM11 7h1v1h-1zM16 7h1v1h-1zM0 8h1v1h-1zM3 8h1v1h-1zM5 8h2v1h-2zM8 8h1v1h-1zM10 8h4v1h-4zM15 8h1v1h-1zM17 8h1v1h-1zM19 8h1v1h-1zM0 9h3v1h-3zM5 9h1v1h-1zM8 9h2v1h-2zM12 9h1v1h-1zM14 9h1v1h-1zM16 9h1v1h-1zM23 9h2v1h-2zM0 10h1v1h-1zM2 10h2v1h-2zM6 10h1v1h-1zM9 10h1v1h-1zM11 10h1v1h-1zM15 10h3v1h-3zM19 10h1v1h-1zM21 10h1v1h-1zM23 10h2v1h-2zM2 11h1v1h-1zM5 11h1v1h-1zM11 11h4v1h-4zM16 11h4v1h-4zM24 11h1v1h-1zM3 12h2v1h-2zM6 12h1v1h-1zM9 12h4v1h-4zM15 12h2v1h-2zM20 12h1v1h-1zM22 12h1v1h-1zM1 13h1v1h-1zM7 13h8v1h-8zM18 13h1v1h-1zM22 13h3v1h-3zM0 14h1v1h-1zM4 14h1v1h-1zM6 14h2v1h-2zM10 14h1v1h-1zM12 14h1v1h-1zM15 14h3v1h-3zM19 14h2v1h-2zM23 14h1v1h-1zM1 15h1v1h-1zM7 15h1v1h-1zM10 15h1v1h-1zM12 15h1v1h-1zM14 15h1v1h-1zM16 15h2v1h-2zM19 15h1v1h-1zM21 15h1v1h-1zM0 16h2v1h-2zM4 16h4v1h-4zM9 16h1v1h-1zM11 16h3v1h-3zM15 16h8v1h-8zM24 16h1v1h-1zM8 17h1v1h-1zM10 17h1v1h-1zM13 17h4v1h-4zM20 17h1v1h-1zM22 17h3v1h-3zM0 18h7v1h-7zM12 18h5v1h-5zM18 18h1v1h-1zM20 18h3v1h-3zM0 19h1v1h-1zM6 19h1v1h-1zM8 19h1v1h-1zM10 19h2v1h-2zM14 19h1v1h-1zM16 19h1v1h-1zM20 19h1v1h-1zM0 20h1v1h-1zM2 20h3v1h-3zM6 20h1v1h-1zM11 20h2v1h-2zM14 20h11v1h-11zM0 21h1v1h-1zM2 21h3v1h-3zM6 21h1v1h-1zM8 21h2v1h-2zM11 21h2v1h-2zM16 21h1v1h-1zM19 21h1v1h-1zM21 21h1v1h-1zM0 22h1v1h-1zM2 22h3v1h-3zM6 22h1v1h-1zM12 22h4v1h-4zM17 22h3v1h-3zM22 22h1v1h-1zM24 22h1v1h-1zM0 23h1v1h-1zM6 23h1v1h-1zM9 23h2v1h-2zM16 23h3v1h-3zM20 23h2v1h-2zM24 23h1v1h-1zM0 24h7v1h-7zM8 24h1v1h-1zM10 24h2v1h-2zM13 24h6v1h-6zM20 24h1v1h-1zM22 24h1v1h-1zM24 24h1v1h-1z"/></g><text x="100" y="40.6" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:44px;font-weight:800;font-stretch:62%;white-space:pre">M3×5×4</text><text x="100" y="69.3" textLength="134.4" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">HEAT-SET INSERT</text><text x="100" y="101.3" textLength="47.6" lengthAdjust="spacingAndGlyphs" fill="#000000" style="font-family:'Archivo',sans-serif;font-size:22px;font-weight:800;font-stretch:62%;white-space:pre">BRASS</text><g transform="translate(248 88)"><path fill="#000000" d="M0 0H6V18H18V9H24V24H0Z"/><rect fill="#000000" x="9" y="9" width="6" height="6"/></g></svg></div>
<figcaption style="color:#A3A6AD;font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;">35 × 15 mm label · 1 px per printer dot (about 2× true size)</figcaption></figure>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:none;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Print label</button></aside>
```

</details>

### 7.29 Code block with copy button

Surface2 block, 1 px wall border, radius 4, header row with a muted file/context name and a 44 px Copy button; code role at 18 px line height; scrolls horizontally, never wraps.

**States**

- copy pressed: button text becomes "Copied" with check icon for 2 s
- token hidden: secret shown as bdx_7Q2M…

**Rules**

- Show a secret once, then only its prefix.
- Break commands with a trailing backslash so no line is longer than 40 characters (fits a 336 px block at 12 px); the pre keeps overflow:auto for longer lines.
- The inner <code> carries style="font:inherit": without it the browser sets its own monospace and drops Martian Mono.
- The MCP endpoint is the app address plus /mcp (https://bindex.example.com/mcp in the sample).

**Snippet (light)**

```html
<div style="display:flex;flex-direction:column;width:100%;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;overflow:hidden;background:#E2E2E2;color:#0E0F12">
<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 0 0 12px;background:#FFFFFF;border-bottom:1px solid #C8C9CC"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60">Claude Code · terminal</span>
<button type="button" aria-label="Copy connection snippet" style="display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;border:0;background:transparent;color:#0E0F12;font-family:inherit;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>Copy</button></div><pre style="margin:0;padding:12px 16px;overflow:auto;white-space:pre;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;line-height:18px"><code style="font:inherit">claude mcp add --transport http bindex \
  https://bindex.example.com/mcp \
  --header \
  "Authorization: Bearer bdx_7Q2M…"</code></pre></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="display:flex;flex-direction:column;width:100%;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;overflow:hidden;background:#22242A;color:#F1F1EE">
<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 0 0 12px;background:#17181C;border-bottom:1px solid #3A3D45"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD">Claude Code · terminal</span>
<button type="button" aria-label="Copy connection snippet" style="display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;border:0;background:transparent;color:#F1F1EE;font-family:inherit;font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>Copy</button></div><pre style="margin:0;padding:12px 16px;overflow:auto;white-space:pre;font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;line-height:18px"><code style="font:inherit">claude mcp add --transport http bindex \
  https://bindex.example.com/mcp \
  --header \
  "Authorization: Bearer bdx_7Q2M…"</code></pre></div>
```

</details>

### 7.30 Dialog

Centred panel on the scrim, max 440 px, radius 10, 1 px wall border, padding 24: h2 title, one or two sentences, actions right-aligned (secondary then primary or danger).

**States**

- confirm destructive: Cancel + danger
- confirm neutral: Cancel + primary

**Rules**

- Focus moves to the dialog title on open and returns on close. Esc closes.

**Snippet (light)**

```html
<div role="dialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-desc" style="display:flex;flex-direction:column;gap:16px;width:100%;max-width:440px;padding:24px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:10px;background:#FFFFFF;color:#0E0F12">
<h2 id="dlg-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Delete Heat-set insert?</h2>
<p id="dlg-desc" style="margin:0;color:#575A60;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Removes the part, its 132 in stock and its history. Its printed labels stop working.</p>
<div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Cancel</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #9A1019;border-radius:4px;background:#9A1019;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>Delete part</button></div></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div role="dialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-desc" style="display:flex;flex-direction:column;gap:16px;width:100%;max-width:440px;padding:24px;box-sizing:border-box;border:1px solid #8C9099;border-radius:10px;background:#17181C;color:#F1F1EE">
<h2 id="dlg-title" style="margin:0;font-size:22px;line-height:28px;font-weight:700;font-stretch:100%;letter-spacing:0em;">Delete Heat-set insert?</h2>
<p id="dlg-desc" style="margin:0;color:#A3A6AD;font-size:16px;line-height:24px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Removes the part, its 132 in stock and its history. Its printed labels stop working.</p>
<div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Cancel</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 16px;box-sizing:border-box;border:1px solid #F0443A;border-radius:4px;background:#F0443A;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>Delete part</button></div></div>
```

</details>

### 7.31 Action bar

The carrier of the screen's single primary action on phone: a surface bar with a 1 px wall top border, padding 12 / 16, buttons 52 px with gap 8, the primary last (right, under the thumb) with flex:1. Three variants: above the tab bar (item detail; no safe-area padding because the tab bar below has it), in flow (replaces the tab bar in add part, stock check and printer setup; bottom padding calc(12px + env(safe-area-inset-bottom))), and primary only.

**States**

- primary + secondary, above tab bar (item detail: Reorder + Print label)
- ghost + secondary + primary, in flow (stock check: Skip, Adjust, Confirm)
- primary only, in flow (add part: Save and print)
- primary disabled (required field missing): disabled button style, the bar stays
- busy: the primary shows its progress word ("Printing…") and ignores presses until done (aria-disabled, so a keyboard user keeps focus; amendment 26)

**Rules**

- In the app add position:fixed;left:0;right:0;bottom:0 (or bottom:calc(64px + env(safe-area-inset-bottom)) when above the tab bar). The snippet leaves positioning out so it renders in place.
- Scrolling content gets bottom padding = bar height (77 px + inset) + 16.
- At most three buttons; only one is primary. Never put a danger button here.
- Toasts sit 8 px above the bar.

**Snippet (light)**

```html
<div role="group" aria-label="Actions" style="display:flex;gap:8px;width:100%;padding:12px 16px;box-sizing:border-box;background:#FFFFFF;border-top:1px solid #0E0F12">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" /> <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" /> <circle cx="18" cy="20" r="2" /> <circle cx="8" cy="20" r="2" /></svg>Reorder</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Print label</button></div>
```

```html
<div role="group" aria-label="Actions" style="display:flex;gap:8px;width:100%;padding:12px 16px calc(12px + env(safe-area-inset-bottom));box-sizing:border-box;background:#FFFFFF;border-top:1px solid #0E0F12">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Skip</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #0E0F12;border-radius:4px;background:#FFFFFF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Adjust</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg>Confirm</button></div>
```

```html
<div role="group" aria-label="Actions" style="display:flex;gap:8px;width:100%;padding:12px 16px calc(12px + env(safe-area-inset-bottom));box-sizing:border-box;background:#FFFFFF;border-top:1px solid #0E0F12">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #2F3CFF;border-radius:4px;background:#2F3CFF;color:#FFFFFF;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Save and print</button></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div role="group" aria-label="Actions" style="display:flex;gap:8px;width:100%;padding:12px 16px;box-sizing:border-box;background:#17181C;border-top:1px solid #8C9099">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18" /> <path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25" /> <circle cx="18" cy="20" r="2" /> <circle cx="8" cy="20" r="2" /></svg>Reorder</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Print label</button></div>
```

```html
<div role="group" aria-label="Actions" style="display:flex;gap:8px;width:100%;padding:12px 16px calc(12px + env(safe-area-inset-bottom));box-sizing:border-box;background:#17181C;border-top:1px solid #8C9099">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid transparent;border-radius:4px;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Skip</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #8C9099;border-radius:4px;background:#17181C;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">Adjust</button>
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;flex:1;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M20 6 9 17l-5-5" /></svg>Confirm</button></div>
```

```html
<div role="group" aria-label="Actions" style="display:flex;gap:8px;width:100%;padding:12px 16px calc(12px + env(safe-area-inset-bottom));box-sizing:border-box;background:#17181C;border-top:1px solid #8C9099">
<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-width:44px;height:52px;padding:0 20px;box-sizing:border-box;border:1px solid #7480FF;border-radius:4px;background:#7480FF;color:#0E0F12;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer;white-space:nowrap;">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6" /> <rect x="6" y="14" width="12" height="8" rx="1" /></svg>Save and print</button></div>
```

</details>

### 7.32 Scanner overlay and capture button

Full-screen camera views are always dark, whatever the app theme, and use dark values. Scanner: the video fills the screen; Close (x) top-left and Torch top-right are 44 px icon buttons on a dark scrim square (rgba(0,0,0,0.64), radius 4), placed at calc(12px + env(safe-area-inset-top)); a 200 px target square with a 2 px scannerFrame (#7480FF) border sits in the centre; a hint on the same scrim sits 12 px above the bottom. A hit raises the scan-result bottom sheet (dark). Add part step 1 uses the capture bar: a 72 px capture button (2 px #F1F1EE ring, radius 10, 8 px gap, a 52 px #F1F1EE inverse square inside) centred, a ghost "Photos" button on the left.

**Markers and the square (amendment 24).** The 200 px square decides what is taken by itself; it is also where the eye goes. Every code in the part of the camera picture that the screen shows is outlined on the live picture, from the decoder's four corner points, mapped from the decoded frame through the video's `object-fit: cover` to the screen (the part of the picture that is on the screen is what is read, so no code in view goes unmarked). The one code that will be taken has a 4 px solid `accent` (Index Blue) outline, a faint `accent` tint and four L-shaped corner brackets 8 px outside its box, a shape no other marker has; a code in the square that will not be taken (several are there, or a barcode beside a Bindex label) has a 3 px solid `scannerFrame` outline; a code outside the square has a 2 px dashed `scannerFrame` outline. Each outline sits on a 3 px wider `bg` line, so it shows on a white label as well as a dark one. A real button lies over each marker, named "Bindex label 7K2Q9X" (a Bindex label by its short code) or "Barcode 5901234123457", with a target of at least 44 × 44 px centred on the code (the code's own box when that is larger) and kept inside the picture; a point inside a code's own drawn outline belongs to that code and to no other, however small its neighbour is (the 44 px target of a 20 px code reaches into the outline of a larger code beside it, and the larger code keeps every point of its outline); only what is left of two overlapping targets is shared, and there a tap reaches the code whose middle is nearer, as it does where two outlines themselves overlap, so the middle of every code reaches its own button. Only a code of the latest reading has a button; a marker of an older reading (a marker goes about half a second after its code was last read, and 1.5 s after it when the code vanished in the square) is drawn without one, because the phone may have moved, but it takes part like every drawn marker, so its own outline and the area it would have had are a dead zone: a tap inside it takes nothing, whatever the size of the live marker beside it, and never reaches that marker. A button whose target is clipped by an overlap gets its keyboard focus ring drawn in the overlay (a 4 px `focus` outline around the part it keeps), because its own outline would be cut off. The caption is drawn at once and follows every reading; the live region that screen readers hear (`<output>`, visually hidden) repeats a sentence only once it has been the caption for about a second. On a phone the toast stands 5 rem higher on this screen (`--action-bar-offset`), so it does not cover the caption, and the row of controls takes no taps except on the controls themselves.

**States**

- nothing yet: the hint "Point at a Bindex label"
- one label in the square: its marker is the heavy `accent` one with brackets, caption "Found label 7K2Q9X." (with " Other codes are outside the square." when there are any), and it is taken once it has been the only candidate in the square and has stayed within a fifth of its own size of where the wait began for 450 ms and two readings; a code last seen in the square that is no longer read is still a candidate, drawn without a button, for 1.5 s and three readings
- a label that counts as already seen (it was in the square when a sheet closed or the page came back, or it was first read in the square within 1.5 s of the first reading back, or it was taken before and its answer is no longer kept) and is the one code in the square: the marker is the found one, but it is not taken by itself, and the caption says so: "Label 7K2Q9X counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back." ("... not looked up by itself. To look it up, ..." in Look up and Count)
- a label that stays in view after it was taken (answered, refused or lost): the marker is as before and the caption says what happened and how to take another: "One taken from label 7K2Q9X. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back." ("Nothing was taken from label 7K2Q9X. To try again, ..." after a refusal, "Not sure that one was taken from label 7K2Q9X. To try again, ...; within two minutes it is not taken twice." when no answer came; "Label 7K2Q9X was looked up. To look again, ..." in Look up and Count)
- several in the square: every marker is a 3 px `scannerFrame` one, nothing is taken, caption "2 labels in the square. Move closer so that one is in the square, or tap the one you want."
- only outside the square: dashed markers, nothing is taken, caption "Label 7K2Q9X is outside the square. Move it into the square, or tap it." ("2 labels outside the square. Move one into the square, or tap the one you want." for several)
- "Starting the camera" and "Looking up" take the caption while they last
- the code reader cannot be loaded: after three tries the camera view gives way to the sentence "The code reader could not be loaded, so type the code printed on the label, or try again.", with the typed code first (a photo needs the same reader), then "Try a photo of the label" and "Try the camera again"
- torch on: Torch button aria-pressed="true", inverse fill (#F1F1EE) with an ink icon
- found: frame stays, sheet slides up over the bottom half
- no camera permission: video area shows the empty-state recipe in dark with "Allow camera" as the primary
- capture pressed: inner square becomes #A3A6AD for 120 ms

**Rules**

- scannerFrame is #7480FF in both themes: 6.27:1 on a black frame and 5.73:1 on dark bg. Never use accentOnInverse here: in the dark theme that token is #2F3CFF (2.9:1 on ink).
- Overlay text and icons are `onScrim` (#F1F1EE) on the 64 % black scrim: 5.91:1 even over a white video frame.
- No other chrome on the camera view: no tab bar, no header.
- Index Blue (`accent`) is only the found marker. On the scan screen `accent` and `scannerFrame` are the same #7480FF, so the state is never shown by colour: the found marker is the heaviest line and the only one with corner brackets and a tint, a code outside the square is dashed, and the caption says it in words.
- No animation: markers appear, move and go without a transition, so there is nothing to switch off for a person who asks for reduced motion.
- The square stays 200 px (a larger one would hold more neighbouring labels at once; a smaller one is hard to aim). It shrinks only in a box so small that it would pass 70% of the box's shorter side. The drawing and the hit test both take it from `scanSquare` in `src/components/scan/geometry.ts`.
- The mode control, the torch, the keyboard button and the caption lie above the markers (they are never covered by a target); the row and the caption take no taps outside their controls, so they never block a code that is shown under them.

**Snippet (light)**

```html
<div style="position:relative;width:100%;height:300px;overflow:hidden;background:#000000;color:#F1F1EE"><video autoplay muted playsinline aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>
<div style="position:absolute;top:calc(12px + env(safe-area-inset-top));left:12px;right:12px;display:flex;justify-content:space-between">
<button type="button" aria-label="Close scanner" style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:rgba(0,0,0,0.64);color:#F1F1EE;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button>
<button type="button" aria-label="Torch" aria-pressed="false" style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:rgba(0,0,0,0.64);color:#F1F1EE;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M12 13v1" /> <path d="M17 2a1 1 0 0 1 1 1v4a3 3 0 0 1-.6 1.8l-.6.8A4 4 0 0 0 16 12v8a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-8a4 4 0 0 0-.8-2.4l-.6-.8A3 3 0 0 1 6 7V3a1 1 0 0 1 1-1z" /> <path d="M6 6h12" /></svg></button></div>
<div aria-hidden="true" style="position:absolute;left:50%;top:50%;width:200px;height:200px;margin:-100px 0 0 -100px;box-sizing:border-box;border:2px solid #7480FF"></div>
<p role="status" style="position:absolute;left:12px;right:12px;bottom:12px;display:flex;justify-content:center;margin:0"><span style="padding:4px 8px;border-radius:2px;background:rgba(0,0,0,0.64);color:#F1F1EE;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Point at a Bindex label</span></p></div>
```

```html
<div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;width:100%;padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box;background:#000000">
<button type="button" style="justify-self:start;display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;border:0;border-radius:4px;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="18" height="18" x="3" y="3" rx="2" ry="2" /> <circle cx="9" cy="9" r="2" /> <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" /></svg>Photos</button>
<button type="button" aria-label="Take photo" style="display:block;width:72px;height:72px;padding:8px;box-sizing:border-box;border:2px solid #F1F1EE;border-radius:10px;background:transparent;cursor:pointer"><span style="display:block;width:100%;height:100%;border-radius:4px;background:#F1F1EE"></span></button><span></span></div>
```

<details><summary>Snippet (dark)</summary>

```html
<div style="position:relative;width:100%;height:300px;overflow:hidden;background:#000000;color:#F1F1EE"><video autoplay muted playsinline aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>
<div style="position:absolute;top:calc(12px + env(safe-area-inset-top));left:12px;right:12px;display:flex;justify-content:space-between">
<button type="button" aria-label="Close scanner" style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:rgba(0,0,0,0.64);color:#F1F1EE;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M18 6 6 18" /> <path d="m6 6 12 12" /></svg></button>
<button type="button" aria-label="Torch" aria-pressed="false" style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;border-radius:4px;background:rgba(0,0,0,0.64);color:#F1F1EE;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><path d="M12 13v1" /> <path d="M17 2a1 1 0 0 1 1 1v4a3 3 0 0 1-.6 1.8l-.6.8A4 4 0 0 0 16 12v8a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-8a4 4 0 0 0-.8-2.4l-.6-.8A3 3 0 0 1 6 7V3a1 1 0 0 1 1-1z" /> <path d="M6 6h12" /></svg></button></div>
<div aria-hidden="true" style="position:absolute;left:50%;top:50%;width:200px;height:200px;margin:-100px 0 0 -100px;box-sizing:border-box;border:2px solid #7480FF"></div>
<p role="status" style="position:absolute;left:12px;right:12px;bottom:12px;display:flex;justify-content:center;margin:0"><span style="padding:4px 8px;border-radius:2px;background:rgba(0,0,0,0.64);color:#F1F1EE;font-size:14px;line-height:20px;font-weight:400;font-stretch:100%;letter-spacing:0em;">Point at a Bindex label</span></p></div>
```

```html
<div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;width:100%;padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box;background:#000000">
<button type="button" style="justify-self:start;display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;border:0;border-radius:4px;background:transparent;color:#F1F1EE;font-family:inherit;font-size:16px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;cursor:pointer">
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" style="display:block;flex:none"><rect width="18" height="18" x="3" y="3" rx="2" ry="2" /> <circle cx="9" cy="9" r="2" /> <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" /></svg>Photos</button>
<button type="button" aria-label="Take photo" style="display:block;width:72px;height:72px;padding:8px;box-sizing:border-box;border:2px solid #F1F1EE;border-radius:10px;background:transparent;cursor:pointer"><span style="display:block;width:100%;height:100%;border-radius:4px;background:#F1F1EE"></span></button><span></span></div>
```

</details>

### 7.33 Movement row (recent movements)

A static 48 px row in the "Recent movements" label card on item detail: signed amount in qtySm (true minus sign, right-aligned in a 48 px column), what happened (small 600) over an optional detail (caption, muted, ellipsis), and the time in the code role, muted, right-aligned in a <time> element. Hairlines between rows.

**States**

- used (−4, "Today 14:02")
- received (+20, detail "Pack of 20", "12 Nov")
- counted (the counted quantity, 116, "2 Nov")
- more than 5 movements: a ghost "Show all" button under the list

**Rules**

- Amounts are never coloured; the sign carries the direction.
- Today shows the time ("Today 14:02"), this week the weekday, older the date ("12 Nov").
- Rows are not links; if a row opens detail it becomes an <a> at least 48 px tall.

**Snippet (light)**

```html
<section style="display:flex;flex-direction:column;gap:12px;width:100%;padding:16px;box-sizing:border-box;background:#FFFFFF;border:1px solid #0E0F12;border-radius:10px;color:#0E0F12">
<h2 style="margin:0;color:#575A60;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Recent movements</h2>
<ol style="margin:0;padding:0;list-style:none">
<li style="display:grid;grid-template-columns:48px 1fr auto;align-items:center;column-gap:12px;min-height:48px;padding:4px 0;box-sizing:border-box;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12;text-align:right">−4</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;color:#0E0F12">Used</span></span><time datetime="2026-11-27T14:02" style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">Today 14:02</time></li>
<li style="display:grid;grid-template-columns:48px 1fr auto;align-items:center;column-gap:12px;min-height:48px;padding:4px 0;box-sizing:border-box;border-top:1px solid #C8C9CC;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12;text-align:right">+20</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;color:#0E0F12">Received</span><span style="font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;color:#575A60;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Pack of 20</span></span><time datetime="2026-11-12" style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">12 Nov</time></li>
<li style="display:grid;grid-template-columns:48px 1fr auto;align-items:center;column-gap:12px;min-height:48px;padding:4px 0;box-sizing:border-box;border-top:1px solid #C8C9CC;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#0E0F12;text-align:right">116</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;color:#0E0F12">Counted</span></span><time datetime="2026-11-02" style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#575A60;white-space:nowrap">2 Nov</time></li></ol></section>
```

<details><summary>Snippet (dark)</summary>

```html
<section style="display:flex;flex-direction:column;gap:12px;width:100%;padding:16px;box-sizing:border-box;background:#17181C;border:1px solid #8C9099;border-radius:10px;color:#F1F1EE">
<h2 style="margin:0;color:#A3A6AD;font-size:12px;line-height:16px;font-weight:700;font-stretch:75%;letter-spacing:0.06em;text-transform:uppercase;">Recent movements</h2>
<ol style="margin:0;padding:0;list-style:none">
<li style="display:grid;grid-template-columns:48px 1fr auto;align-items:center;column-gap:12px;min-height:48px;padding:4px 0;box-sizing:border-box;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#F1F1EE;text-align:right">−4</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;color:#F1F1EE">Used</span></span><time datetime="2026-11-27T14:02" style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">Today 14:02</time></li>
<li style="display:grid;grid-template-columns:48px 1fr auto;align-items:center;column-gap:12px;min-height:48px;padding:4px 0;box-sizing:border-box;border-top:1px solid #3A3D45;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#F1F1EE;text-align:right">+20</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;color:#F1F1EE">Received</span><span style="font-size:12px;line-height:16px;font-weight:500;font-stretch:100%;letter-spacing:0.005em;color:#A3A6AD;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Pack of 20</span></span><time datetime="2026-11-12" style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">12 Nov</time></li>
<li style="display:grid;grid-template-columns:48px 1fr auto;align-items:center;column-gap:12px;min-height:48px;padding:4px 0;box-sizing:border-box;border-top:1px solid #3A3D45;"><span style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:16px;line-height:20px;font-weight:700;font-stretch:87.5%;letter-spacing:0em;color:#F1F1EE;text-align:right">116</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:14px;line-height:20px;font-weight:600;font-stretch:100%;letter-spacing:0em;color:#F1F1EE">Counted</span></span><time datetime="2026-11-02" style="font-family:'Martian Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;font-size:12px;line-height:16px;font-weight:500;font-stretch:75%;letter-spacing:0em;color:#A3A6AD;white-space:nowrap">2 Nov</time></li></ol></section>
```

</details>

---

## 8. Screen recipes

Compose screens only from the recipes above. One primary per screen is named for each.

### Phone

| Screen | Top to bottom | Primary |
|---|---|---|
| Inventory | Header (top level, "Inventory") · search · segmented All / Parts / Tools / Low n / Out n · size chips (All sizes, M3 n ...; amendment 29) · inventory list · tab bar | none (Add item is the header + icon, which opens a sheet: "From a packaging photo" or "By hand") |
| Item detail | Header (pushed) · photo 96 + h2 name + spec · glyph 24 + qtyXL + chip · stepper + quick amounts · location breadcrumb · reorder block · label card "Label" with label preview · label card "Recent movements" (movement rows, 7.33) · action bar above the tab bar (7.31: Reorder + Print label) · tab bar | Print label |
| Add item 1 · start | Header "Add item" (pushed, back to Inventory) · one sentence · when opened from a place (`/add?place=`), the line "The new item will live in <the place's path>." · "Take photo" (primary, 80 px tall) and "Choose photos" (while the draft is being made the button reads "Starting a draft…"; after a refused photo both buttons are enabled again, with the refusal's sentence and a link: "Open that item" when an item already holds the photo, "Open that draft" when a live draft does) · the drafts still open · link "Add by hand instead" · tab bar | Take photo |
| Add item 2 · check and save | Header "Add item" · a line that says the draft is saved as you go · card "1 · Photos" (photo strip, reading status "Read from your photo. Check before saving.") · card "2 · Check details" (name, spec, material, kind, category, quantity, minimum, supplier card, "Where" place picker, toggles "In a bag: print quantity on label" and "Print label after saving"), each field read from the packaging with a chip "from photo", "from store" or "edited" · "Discard draft" · action bar in flow (primary only: Save, or "Save and print label" while the print toggle is on; no tab bar) | Save |
| Scanner | Scanner overlay (7.32): full-screen dark, video fills the screen, the mode control, the keyboard button and Torch as 44 px controls on the dark scrim (rgba(0,0,0,0.64)), a 200 px square of corner brackets in `scannerFrame` (#7480FF), a marker on every code (the one that will be taken heavy, in `accent`, with corner brackets and a tint, the others lighter, a code outside the square dashed), a caption that says what the camera sees ("Point at a Bindex label" until something is in view) · one code in the square, steady for about half a second, is taken by itself; several, one outside, or one that is moving are tapped on their marker · on a hit, the dark scan-result bottom sheet (7.24); a photo with several labels opens the "Which label?" sheet (amendment 24) | Open item |
| Place · organiser box (Put something here) | The selected compartment's card ends with a full-width secondary "Put something here", which opens the sheet "Put something in <box> / <cell>": search, the matching items with "Put here", the section "Add a new item here" with a primary "Take photo" and a secondary "Add by hand" (amendment 25), and Cancel | Take photo |
| Place · organiser box | Header (pushed, "Box 01") · inverse bar "Box 01 · Office / Shelf A" · compartment map (scrolls sideways when wider than 7 columns, opens on the found cell) · inventory list of the contents (tapping a row selects its cell) · the selected compartment's card, where each item has Open and Take out 1 side by side and a full-width secondary Print label under them, which opens that item's label in a sheet (amendment 23) · the place actions block: Start stock check, Print box label, Edit (amendments 20 and 23) | none |
| Place · tool cabinet | Header · inverse bar · drawers list · tapping a drawer shows its tools list, then its "Open <drawer>" row · the place actions block (two columns on a phone, fixed order, icons; amendment 20) | none |
| Stock check start, refused | Header "Stock check" (back) · empty state "Another check is open here": one sentence that names which place contains which ("Box 02 is inside Shelf A, which already has an open stock check. Finish or abandon that one first."), both paths, secondary "Open the check of Shelf A" and "Back to stock checks" | none |
| Stock check review | Header "Review" with the scope · sentence of counts · list "Differences": a row for every line Finish will change, with the signed change and "stock now → quantity Finish sets" (for example "132 → 128"), and a muted "N taken out since you counted M" or "N added since you counted M" when stock moved after the count · card "Lines not counted" ("Leave them", "Treat as zero") · danger-ghost "Abandon check" · action bar in flow ("Keep counting", primary "Finish and update stock"; no tab bar) | Finish and update stock |
| Stock check session | Header "Stock check" (close, not back) · progress (squares up to 40 steps, continuous bar above) · current compartment: inverse bar "Box 01 / B2" + photo + name + spec · two label cards side by side "Expected 132" / "Counted" with a stepper · action bar in flow: ghost Skip, secondary Adjust, primary Confirm | Confirm |
| More | Header "More" · list "Labels" (hint "Waiting and recent labels") and "Reorder" · caption "Settings" and the rows "Printer", "Label settings", "API & MCP", "Account" (the settings section is named "Label settings", the print queue "Labels") · Sign out · app version · tab bar with More current | none |
| Printer (More → Printer) | Header · printer status strip · label card "Connection" (address field, port field, Test connection secondary) · label card "Media" (select media size, darkness stepper 0–30) · label preview · action bar in flow (primary only) | Print test label |

### Desktop

| Screen | Layout | Primary |
|---|---|---|
| Inventory | Sidebar · top bar · segmented filters + size chips + table · detail panel on row select | Add item |
| Places | Sidebar · top bar · place list left (320) · inverse bar + compartment map (cells 64 px tall, amendment 27; 12 columns fit without scrolling) + contents table right (with the Status column) | Add place |
| Settings · Printer | Label cards: Status (printer strip, Identify ghost: the printer feeds one blank label) · Connection (address, port 9100, Test connection) · Media and darkness (select, darkness stepper, speed select) · Stored format (status chip INSTALLED / NOT INSTALLED, Install format secondary) · Maintenance (Calibrate secondary, Test print secondary) | Save |
| Settings · API & MCP | Label card "Tokens": table of tokens (name, prefix in code, created, last used) with a danger-ghost "Revoke" button per row (7.10; it opens the destructive confirm dialog) and "New token" · label card "Connect Claude": code block with copy | New token |

---

## 9. Copy and tone

- Sentence case everywhere except chips, `capsLabel` and `capsTitle`, which are set in caps by style.
- Terse and concrete. Lead with the fact, then the number, then the place: "Found it. Box 01 / B2. 132 left." "Low: 6 left, minimum 10." "Label sent to ZD420-203dpi." Locations are always the canonical code, range included.
- Numbers with units: `20 pcs`, `M3×5×4` and `35×15 mm` (no spaces around × in anything set in Martian Mono), `192.0.2.10:9100`. A running Archivo sentence may space the sign: "Load a 35 × 15 mm roll."
- Buttons are verbs: Print label, Save, Reorder, Open store page, Calibrate, Retry, Count. Never "OK" or "Submit".
- Errors say what to do: "Enter a whole number, like 20." "Printer offline. Check it is on and at 192.0.2.10."
- No exclamation marks, no emoji, no "Oops", no "Successfully". Past tense for confirmations: "Saved.", "Removed 1. 131 left."
- The product is "Bindex" in running text; the wordmark is lowercase "bindex" and only appears as the logo.

---

## 10. Tailwind in the app

The app runs Tailwind v4 (CSS-first, loaded through `@tailwindcss/turbopack`). There is no `tailwind.config.js`; everything below lives in `src/app/globals.css`, in this order.

1. **Colour variables.** Every colour in `tokens.json` → `color` is a CSS variable (`--bg`, `--surface`, `--surface-2`, `--line`, `--wall`, `--ink`, `--muted`, `--accent`, `--focus`, `--focus-halo`, `--inverse` ...). Light values sit on `:root`, dark values on `:root` inside `@media (prefers-color-scheme: dark)`. The app follows the system setting: no toggle, no `.dark` class. One extra variable is not in `tokens.json`: `--label-paper` (always `#FFFFFF`, in the light block only), the paper of the label preview.
2. **`@theme inline`.** It starts with `--color-*: initial`, which removes Tailwind's default palette, so `bg-white` or `text-gray-500` do not compile. Then each variable is mapped (`--color-surface: var(--surface)` and so on), which gives the token utilities `bg-surface`, `text-ink`, `text-muted`, `border-wall`, `bg-accent`, `text-on-accent`, `bg-inverse`, `bg-label-paper`, `outline-focus` ... Radius is reset and set to `rounded-sm` / `rounded-md` / `rounded-lg` (2 / 4 / 10 px).
3. **`@theme` (not inline).** Fonts and motion, which must stay plain variables on `:root`: `--font-sans` (from the next/font variable `--font-archivo`), `--font-mono` (`--font-martian-mono`), the two easings, and the `animate-toast-in`, `animate-sheet-in` and `animate-fade-in` animations (120 / 200 / 280 ms).
4. **Base layer.** `color-scheme: light dark`; placeholders in `muted` at full opacity; disabled controls keep `opacity: 1`; `code` inside `pre` inherits the pre's font; the 2 px focus ring with 2 px offset on `:focus-visible`; the compartment-map cell ring (`[data-map-cell]:focus-visible`: 3 px, offset 2, a 7 px `focus-halo` shadow, raised above the walls); and the `prefers-reduced-motion` reset.
5. **Type roles.** One `@utility` per role in section 3 (`type-h1`, `type-body`, `type-spec`, `type-qty`, `type-chip` ...). Each sets family, size, line height, weight, `font-stretch`, tracking and case; the mono roles set tabular figures and their own width.

Components never contain a literal hex value or a font-family name: colour is a token utility, type is `font-sans`, `font-mono` or a `type-*` utility. A test (`src/app/globals.test.ts`) checks every token against `tokens.json`, that the palette is closed, and that no component writes a hex colour or a Tailwind palette class. The literal-hex snippets in section 7 are board drawings, not app code; translate them into token utilities.

**Restart note.** After editing `globals.css`, restart `next dev`: the Turbopack dev server can keep serving the previous stylesheet.

## 11. Amendments

The code follows these twenty rules. Where they disagree with a recipe in section 7 or a line elsewhere in this file, they win.

1. **No literal fonts or colours in components.** Fonts come from the next/font variables (`--font-archivo`, `--font-martian-mono`) through `font-sans` and `font-mono`; colours come from token utilities (`bg-surface`, `text-ink`, `border-wall` ...). One code path serves both themes.
2. **Tailwind v4, CSS-first.** Tokens are CSS variables in `src/app/globals.css` (`:root` light, `prefers-color-scheme: dark` dark, no theme toggle) exposed with `@theme inline`. There is no `tailwind.config.js`; section 10 describes the real set-up.
3. **Martian Mono width.** Its default width is 112.5%, so every mono role sets `font-stretch` explicitly: 75% for specs, codes and chips, 87.5% for quantities. Quantities and specs use tabular figures.
4. **Global base CSS.** `color-scheme: light dark`; `::placeholder` in `muted` at full opacity; disabled controls keep `opacity: 1` and use explicit token colours; `code` inside `pre` inherits the pre's font; `:focus-visible` draws the 2 px focus ring with 2 px offset.
5. **Map cell focus.** A compartment-map cell shows keyboard focus as a 3 px focus-colour outline with 2 px offset, a 7 px `focus-halo` shadow and `position: relative; z-index: 1`. The map's scroll box leaves 8 px on the left, right and bottom so the ring and halo are never clipped, and the sticky row numbers close with a right wall.
6. **Selected or current rows.** A selected or current row (phone list rows, drawer rows and desktop table rows) carries an 8 px accent square marker in its left padding plus `aria-current="true"` (`aria-selected="true"` in a selectable list). The tint alone is not enough.
7. **Chips and fills.** The PRINTED chip is neutral (`surface-2` with a check icon, like COUNTED). Drawer code tiles are outlined with a 1 px `wall` border, not ink-filled. An ink (`inverse`) fill always means selected or current, plus ink bars and toasts.
8. **Scan-result sheet.** It has low and out variants: the LOW · MIN n or OUT chip follows the location chip, and a secondary "Reorder" sits beside the primary "Open item", which stays last.
9. **Index Blue.** The mark and lockup always keep their blue module: the one sanctioned non-functional use. Everywhere else blue means found or selected, the single primary action, focus, or a link.
10. **Checkbox.** It is custom: a 20 px box with a 1 px `wall` border, an ink fill and an on-inverse tick when checked, inside a label at least 44 px tall.
11. **Targets and inputs.** Every interactive target is at least 44 × 44 px, including the desktop search field, table sort controls and breadcrumb links (a link is as wide as its text and its 44 × 44 px target is a pseudo-element centred on the text, amendment 22). Body text in inputs is 16 px.
12. **Multiplication sign.** Values set in the mono face use × without spaces ("35×15 mm", "M3×5×4"); a running sentence in Archivo may space it.
13. **Ids.** Element ids come from React's `useId`; never a fixed id. The signed-in shell's skip link and `main` share one generated id.
14. **Printed labels.** A label never shows a location bar and shows a quantity only for a bagged part. The preview is drawn by `renderLabelSvg` from `src/lib/labels`, following `label-spec.json`, on the `label-paper` token.
15. **Merged compartments.** A merged compartment is named by its range everywhere ("A3-C4").
16. **Scan is a tab.** The scanner is one of the five tab destinations, so it keeps the tab bar with Scan current, and has no Close button and no header: leaving it is a tap on another tab. Its camera view is still always dark. The tab bar is hidden only inside a flow: an add-part draft, and a stock-check session and its review. (This replaces "scanner" in the list of full-screen flows in section 5 and the Close button in recipe 7.32.)
17. **Desktop inventory table.** The table gives the name room first, with the detail panel docked or not: it condenses by its own width (a container query on its wrapper, not the window width). The columns it drops, Material and Code (which the panel shows anyway), and the short LOW or OUT chip, now depend on the longest place shown, not on a fixed 860 px: see 7.27 and amendment 22, which replace the old 860 px and 40% rules (amendment 29 drops the State column and the LOW or OUT chip that switched with the columns). Spec is 92 px. From a 1024 px window the table never scrolls sideways.
18. **Inventory filter.** The inventory filter has five segments: All, Parts, Tools, Low n and Out n. The owner needs Out as well as Low, so this one control exceeds the four-segment limit of 7.4. It stays one joined row (`FilterChips`, the joined control with tighter padding), never wraps onto a second line, and holds at 320 px. The selected segment is ink-filled. The counts follow the search typed in.
19. **Names the app now uses.** These renames and corrections are recorded here, and the text of section 7 and `screens.md` is corrected to match, instead of being rewritten silently. The generic add action is "Add item" (the top bar button, and the Inventory header's + on a phone, which opens "From a packaging photo" or "By hand"); "Add part here" and "Add tool here" remain as the kind-specific actions on a place page. A place's label action says what it prints: "Print box label" on an organiser box and "Print place label" on every other place, never "Print drawer label" or another kind's name (amendment 23, which replaces the single "Print label" this entry first recorded); the sheets it opens are titled "Box label" and "Place label". An item in a compartment has its own "Print label" (amendment 23). The print queue is "Labels" (sidebar and More row) and the settings section that holds the public address and copies is "Label settings". The "Tools Claude can use" card marks `print_label` with a PRINT chip, `adjust_stock`, `move_stock` and `add_item` with WRITE and the rest with READ. The add flow is one draft screen headed "Add item" (a photos card and a details card, then Save), not three steps. The label preview is an `<img>` of a data-URI SVG, so it uses the stack in `src/lib/labels/svg.ts` with the width forced to the printer's glyph width (7.19). A tool label's third line is its spec, else its brand, else its category. Place kind icons are Archive (drawer), Layout grid (cabinet, box, compartment) and Map pin (room, shelf, other), as in `src/components/places/kind-icon.tsx`. The stock-check review lists a line when Finish will change it, and shows "stock now → the quantity Finish sets" with a muted "N taken out since you counted M" (or "N added ...") when stock moved after the count: a count is kept on top of later movements, it does not replace them. Starting a check on a place that contains, or sits inside, an open check's scope shows "Another check is open here" with both paths and a button to the open check, and resumes silently only for the very same place.
20. **Place actions, drawer link row, photo badge, link-style actions, Reorder labels and the review row.** What the screens now do, recorded here and in the recipes above. (a) **Place actions.** Every kind of place (room, shelf, cabinet, drawer, organiser box) shows its actions as one block of secondary buttons, each with an icon from `design/icons`, in one fixed order that a kind shortens but never reorders: Add part here, Add tool here, Add place inside, Add organiser box here, Start stock check, the label action (amendment 23), Edit. Below 640 px the block is a two-column grid of equal-width buttons: Edit takes one column; Add part here and Add tool here take one column from a 360 px phone up and both below that; the longer labels span both. From 640 px it is a wrapping row at content width. A label is never wrapped or cut. Edit reads "Edit" (then "Done" while its panel is open) and is named "Edit box", "Edit place" or "Done editing". "Put something here" is a full-width button. (b) **Open row.** An expanded drawer ends with the link row "Open <name>" (7.18). (c) **Photo remove badge.** In the add-from-photo draft, the remove control is a 28 px round dark badge with a light cross, 4 px in from the thumbnail's top-right corner, with a 44 × 44 px target inside the thumbnail (7.16). Its cross was first drawn with `on-inverse` in the light theme and `inverse` in the dark theme, because no token was light in both; amendment 21 added `onScrim` and the cross uses it. (d) **Link-style actions.** "Use the whole box", in the place picker when a compartment is chosen, is a link-style action like "Add link" on the supplier card: accent text, underlined, 44 px minimum height, not a ghost button. (e) **Reorder.** The control's two segments are "Low and out" and "All with a link", short enough to sit on one line in a half-width segment at 320 px; the summary reads "N items low or out" (amendment 22 (i)) or "N items with a link", and the empty low list offers "Show all with a link". (f) **Inventory table.** The narrow column set applies whenever the table's own container is narrow, panel or not (amendment 17). (g) **Review rows.** In the stock-check review and its "What changed" list, a row's name and spec sit in a wrapping row, with no ellipsis: the spec goes onto its own line when the name leaves no room, down to a 320 px phone.
21. **Find field, item total, row wrap, docked panel, breadcrumb, whole-box link and `onScrim`.** What the screens do now, recorded here and in the recipes above (7.5, 7.8, 7.14, 7.16, 7.17, 7.27, 7.28, 7.32). (a) **Finding the store product.** The Supplier card of the add-from-photo draft and the item page's store-link form have one field, "Product link, code or name", and a secondary "Find" button, in place of a field that took only a pasted address. The help line, the outcomes and their sentences are in 7.14. Nothing is saved by Find on the item page: the answer fills the form and Save is its only primary. (b) **Stock state is the item's total.** On a place page, in the compartment map, in the compartment list and in the box summary ("3 parts · 1 low"), the state of an item is its total in every place against its minimum, as Inventory shows it; the quantity shown is the one in that place. A place that holds 0 of an item that is in stock elsewhere shows 0 and no OUT chip, and the place tree's low and out counts count the same way. (c) **Inventory row.** The second line wraps: the spec is never cut, the place chip cuts its own text with an ellipsis and keeps its "+n", and the glyph, quantity and state chip never shrink; the row is at least 80 px and taller when it wraps (7.5). (d) **Inventory table, Place column.** Replaced by amendment 22 (e): the table gives up Material and Code before it cuts a place. (e) **Docked detail panel.** From 1440 px the panel scrolls inside its own 400 px column and does not make the page taller; the Inventory screen is exactly as tall as the window (7.28; amendment 22 (g) adds that its surface reaches the bottom edge). (f) **Breadcrumb.** Replaced by amendment 22 (f). (g) **"Use the whole box"** is a link-style action: accent text, `type-small-strong`, underlined, 44 px minimum height, no padding, flush left under the compartment map (7.10). (h) **Token `onScrim`.** `onScrim` is #F1F1EE in both themes (5.91:1 on the dark scrim). It is the cross, icon or text on a dark scrim in either theme: the remove-photo badge of the add-from-photo strip and the camera overlays. The cross of the photo badge is `onScrim`, so the dark-theme exception of amendment 20 is gone (7.16, 7.32).
22. **Supplier link, refused photo, variant list, by-hand Find, table, breadcrumb, docked panel and place summaries.** What the screens do now, recorded here and in the recipes above (7.8, 7.14, 7.27, 7.28 and the Add item start screen); it replaces amendment 21 (d) and (f) and the width rules of amendments 11 and 17. (a) **Supplier card.** A matched product shows the variant's full printed name ("M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012"), the code line ("AB012 · Pack of 20"), then a text link "Open store page" (ExternalLink icon, Index Blue, underlined, at least 44 px tall, new tab with `rel="noopener noreferrer"`) for any stored http(s) address, the store's or another shop's; "Change link" stays below it. (b) **Refused photo on the Add page.** The buttons are at rest again (Take photo and Choose photos enabled, never "Starting a draft…", which shows only while the draft is being made). The refusal's link is "Open that item" (to the item's page, which works from the row id) when an item holds the photo, and "Open that draft" when a live draft does. (c) **Variant list.** "These store products fit. Choose yours." when the choices come from more than one store page, "The page lists several variants. Choose yours." for one page; the list keeps the service's order, with no sorting in the screen. (d) **By-hand and edit forms.** The "Store link (optional)" card starts with the same Find field as the item page's store-link sheet (7.14); it reads the form's unsaved Name and Spec, saves nothing, Enter presses Find, and it appears only when the page runs its script. (e) **Inventory table.** (The numbers and the State column of this paragraph are replaced by amendment 29: seven columns, 504 px of fixed columns, about 890 px for this place.) The table gives up Material and Code (and shows the short LOW or OUT chip) before it cuts a place. The eight columns show only when the table is at least as wide as 522 px of fixed columns plus Name's 200 px plus the longest place of the rows shown (about 908 px for "Garage / Wall rack +1"), using the smallest of the container-query widths 860, 920, 980, 1040, 1100, 1160, 1220 and 1280 px that holds it. Place has no 40% cap; it is cut with an ellipsis, its "+n" never, only when even the condensed set (about 524 px plus the place) cannot hold it. At a 1180 px window (an 890 px table) "Garage / Wall rack +1" is whole and the table is condensed; at 1280 px (992 px of table) it shows eight columns. Nothing scrolls sideways from 1024 px. (f) **Breadcrumb.** A link is exactly as wide as its text, so the first crumb is flush with the card's text. Its 44 × 44 px target is a pseudo-element centred on the text (at least 44 px wide, the 44 px height of the row) that does not widen the layout. The space either side of every "/" is the same, 16 px, which lets two one-letter links keep separate targets. (g) **Docked panel.** From 1440 px the docked panel's surface reaches the bottom edge of the window (the dock column takes main's 1.5 rem foot as a negative bottom margin); the page is still no taller than the window. Below 1440 px the overlaid panel and its scrim reach the bottom edge too (both extend 1.5 rem below the shell, as the docked column does), so no strip of page background shows under them. (h) **Place summaries.** A shelf, cabinet or drawer summary on its parent's page counts distinct items (an item low in two sub-places counts once as low), as the place tree and Inventory do. The summary line of an organiser box ("9 parts · 1 low") counts the same way: it counts distinct items, not stock rows, for the total, for low and for out, so a part kept in two compartments of one box is "1 part" and, when low, "1 low", the words its shelf's page and the place tree use. (i) **Reorder summary.** "N items low or out" ("1 item low or out"), in the words of the segment "Low and out" beside it; it replaces "N items at or below the minimum", which was not true of an item that is out and has no minimum set.
23. **Print a part's label from its compartment; the place label says what it prints.** What the screens now do, recorded here and in `screens.md` (M5, M6 and D2); it replaces the single "Print label" of amendments 19 and 20 (a). (a) **Item label in the compartment card.** Each item of the selected compartment, and each item under "Kept in the box itself", has a third action under "Open" and "Take out 1": a full-width secondary button "Print label" with the Printer icon from `design/icons`, 44 px tall, named "Print label for <name> <spec>" (the name holds the visible text, and tells two items in one compartment apart). It opens a bottom sheet (a centred dialog from 768 px) titled "Part label", or "Tool label" for a tool, holding exactly the block the item page shows in its Label card: the preview of the 35 × 15 mm label, the warnings, "In a bag: print quantity on label" for a part, Copies, and the print buttons. In the sheet Print label is the primary button, as in the place label sheets, or Print in browser when no printer is set up. The block is read when the sheet opens: a skeleton while it waits, and a short message with "Try again" when it cannot be read. Saving the bag quantity in the sheet reads the block again, so the preview shows the quantity that will print and loses it when the switch goes off; closing and opening the sheet shows current data. Nothing about a label's layout changes, and no stored format on the printer is touched. (b) **Names.** On an organiser box the place action is "Print box label" (its sheet is still titled "Box label"); on every other place it is "Print place label" (its sheet is still titled "Place label"). (c) **Fit.** Measured in the real page (a button is its label, the 20 px icon, an 8 px gap, 32 px of padding and a 2 px border): "Print box label" is 166 px and "Print place label" 179 px. A phone column is 140 px at 320 px and 160 px at 360 px, so neither fits one column and each spans both, as the other long labels do; on an organiser box "Edit" is the only one left in its column (on other places "Add part here" and "Add tool here" also take one column from a 360 px phone). A label is never wrapped or cut.
24. **The scanner outlines every code and the square decides.** What the scan screen now does, recorded here and in `screens.md` (M4) and in recipe 7.32; the 200 px square of amendment 16's screen is kept. (a) **The square decides.** A code is in the square when the centre of its outline (the mean of its four corners) is inside the square as drawn, edges included. Only a code in the square is ever taken by itself, and only one: a Bindex label counts before any other kind of code (a product barcode is considered only when no label is in the square); exactly one candidate is the target. The candidates are the codes whose last sighting was in the square and that still count: a code that the reader then misses (glare, a blur) is probably still there, so it counts for 1.5 s after its last sighting and for at least three readings (a slow phone reads every half second or less often), but never for more than 5 s (a decoder that stalls does not block for ever), and its marker stays drawn, without a button, for as long as it counts; a code whose last sighting was outside the square left, and is drawn for half a second but holds nothing up. So one reading that misses a label never lets its neighbour be taken, and what is drawn and what is decided always agree (never two found markers; the caption names the code the decision names). The target is taken only after it has been the one candidate and has stayed where it was for a dwell: by time and over the whole dwell, not between two readings, so it does not depend on the reading rate. The dwell is at least 450 ms and at least two readings, and the centre of the code's outline stays within 20% of the code's own size (and at least 4 px of room for the hand) of where the dwell began; a reading further away, or one more than 2 s after the last, starts the dwell again there. A hand's tremor of a few pixels still takes; a wobble wider than a fifth of the label, a pan of more than about 0.4 label sizes a second, or a sweep takes nothing, and aiming and holding takes it, in every mode. What happens after it is taken is unchanged in Look up, Take out and Count. Nothing is ever retried by itself. The repeat filter is a window of 3.75 s, counted from the last reading that showed the label: a label counts again once it has gone unread for the whole window, and while it stays in view, through a slow request, an open sheet or a tab left for a while, it is held and is not taken a second time by itself, however the request ended: answered, refused by the server (none left) or lost (no answer within 20 s). The window is longer than any glare on purpose. A taken label that is held still and cannot be read for up to 2.5 s, at a reading every 125, 250, 400 or 500 ms (at a reading every second, up to 2 s), and is then read again in the same place is the same sighting and is not taken a second time (measured with simulated readings at every phase: not taken again for any time unreadable up to 3.5 s at 125 ms, 3.25 s at 250 ms, 3.2 s at 400 ms and 3.0 s at 500 ms, and always taken again from 3.63 s, 3.5 s, 3.6 s and 3.5 s); a label that is out of the picture for 4 s or more is a new sighting and is taken by itself after the dwell. Only leaving the picture counts: a label moved out of the square while it stays on the screen is still read, so it is still the same sighting, and the words say "out of the picture", not "out of the square". When a request starts, a sheet opens or the page is left, what is held is the code that was taken, the codes that were in the square at that moment, and the codes in view that were taken before and are still held (read in the last reading before that moment, or within the gap before it, whichever is longer, whatever the reading period), not every code on the screen: a label that was only in view outside the square and was never taken is the next one the person moves to, and is taken by itself, after the usual dwell, once it is in the square (so a row of labels is taken one after another). The time a request, a sheet or a hidden tab lasts is not time away, and what is carried across it does not depend on how often the phone reads: every code the repeat filter holds that was read in the last reading before the pause began (or within the gap between the last two readings, or half a second, whichever is longer) is held again when reading resumes (for a hidden tab, by the first reading after the page returns, whether or not that reading shows the code, so a picture that cannot be read while the camera settles changes nothing), not only the codes whose marker is still drawn (a marker outside the square lasts half a second, less than one reading of a slow phone; a reading is dated by when its picture was grabbed, which can be well before the pause is noticed). A code whose take is still being saved when the camera stops is carried too (a tap on a label that was never held, with the tab hidden while the request runs), so it is held again by the first reading back like the rest and is not taken a second time when it is read in the square later. So A taken, B taken with a slow request (or the Type a code sheet open, or the tab hidden) for five seconds or a minute while A stays on the screen outside the square, and A moved back, takes nothing, at a reading every 125, 250, 500, 600, 750 or 1000 ms and wherever between two readings the pause begins, after the marker's half second included (tested with a sheet and with a hidden tab of 2, 5 and 60 s). A label that really left the picture during such a pause counts as away from when reading resumes (for a hidden tab, from the first reading after the page returns), and a label never taken that is outside the square when the page returns counts as new. Reading pauses while a request runs and while any sheet is open (the result sheet, the photo chooser and "Type a code"), and what is in the square when it resumes is not a new scan; nor is what is in the square when the page is visible again and the camera restarts (a tab left and returned to, a page restored from the back-forward cache), however long it was away: it is held by the first reading back and by every reading within 1.5 s (`BLOCK_MS`) of that one, so one or two pictures that cannot be read while the camera settles do not turn what was already there into a new scan, and a tap there still takes. A label never taken that is first read in the square more than 1.5 s after the first reading back is taken by itself after the dwell as usual; one first read in the square within that 1.5 s is held and needs a tap, or to be taken out of the picture for 4 s and brought back, and its caption says so ("Label 7K2Q9X counts as already seen, so it is not taken by itself. To take it, tap it, or take it out of the picture for 4 seconds and bring it back."; "... not looked up by itself. To look it up, ..." in Look up and Count). On a phone that reads every second, a label first read two pictures after the return is 2 s in and counts as new. On a slow phone a label slid into the square just as a sheet closes can be held and then needs a tap, because what is in the square when the sheet closes counts as already seen. (b) **Several in the square.** Nothing is taken. The markers show, the caption says "N labels in the square. Move closer so that one is in the square, or tap the one you want." (N counts what can be taken: a barcode beside labels is not counted), and a tap on a marker takes that code. In Take out a tap removes one of that label's part, as the scan would have. A tap is never blocked by the repeat filter, but it is ignored from the moment a request for that code starts until 2 s after it has finished, whoever started it (the scan or an earlier tap), so the tap of a person who reached for the marker while the scan took the label takes nothing; to take two of one part, tap, wait for the toast and a moment more, and tap again, or use the sheet's amounts. Only a code of the latest reading answers a tap, and not when that reading is more than a second old; an older marker is drawn without a target and its area is a dead zone (a tap there takes nothing, never its neighbour). While a take runs, Find and the photo button are disabled, so a typed code or a choice from a photo cannot be sent for a code that is already being taken; the decider is the backstop: a second request for a code whose request runs is refused, with one short message, "Already taking that one." ("Already looking that one up." outside Take out): one removal, one "Removed 1" message. A tap or a scan of a code whose request is running is ignored with no message (reading is paused and the tap guard holds). After a take the caption says what happened ("One taken from label 7K2Q9X. To take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back.", "Nothing was taken from ..." after a refusal, "Not sure that one was taken from ..." when no answer came) instead of "Found label". The idempotency key of a take whose outcome is unknown (the call threw, no answer came, or the answer says the server failed: an internal error or unavailable) is kept for two minutes and sent again with the next try for that code, so a take the server already did is answered, not done twice; after an answer that is a real refusal (invalid, in conflict, not found, none left) or a take, the next take has a new key. The server does the whole take (the look-up of an earlier take by its key, the removal and what the answer shows) in one database transaction, so an error answer means that nothing was removed. In Take out a text is taken without a further press only on an exact identity: a Bindex code, or a product code that exactly one item carries. Every other text that finds something, one item found by its name, size or words included, and the address of another site (a link on any host that ends /I/ and one of your six-character codes counts as a Bindex label link, so labels printed under an earlier address keep working), answers with the list of matches to choose from and removes nothing. Look up still opens a single match (opening a sheet changes nothing), and Count only names the line of a check to go to and changes no stock, so both are as they were. (c) **Outside the square.** The marker shows, dashed and thinner, nothing is taken by itself, and a tap takes the code. (d) **Markers.** Drawn from the detector's corner points, mapped from the decoded frame through the video's `object-fit: cover` to the screen, in pure functions with tests (`geometry.ts`). The decoded frame is the part of the camera picture that is on the screen (the `object-fit: cover` crop of the video box), scaled down to at most 921,600 pixels (the limit is on the area, not on the long side: an upright 1080 × 1920 picture is read at 679 × 1357, not 481 × 960, which keeps the resolution inside the square that a small label needs, at about twice the time of a reading), so every code in view can get a marker, in a tall box over a landscape picture and in an upright phone alike; nothing is read until the box has a size. A marker stays about half a second after its code was last read (1.5 s for a code that vanished in the square). The camera is read every 125 ms at most, with a pause of at least a third of the time the last reading took, so a phone that decodes slowly is eased off (`pace.ts`). (e) **Tap targets.** A marker is a real button, at least 44 × 44 px however small the code is on the screen, named by its short code ("Bindex label 7K2Q9X") or "Barcode ...". A point inside a code's own outline is that code's, whatever the sizes (its button when the marker is current, a dead zone when it is not); targets that overlap share only what is left of the overlap, by which code is nearer, and every drawn marker takes part, an older one too (its share is a dead zone); a code keeps every part of its target that no other target reaches. (f) **Caption and colour.** The caption says what the camera sees: nothing yet, one label found, what happened to a label that was taken and stays in view, several in the square ("1 label", not "1 labels", when one is counted), a label outside the square. It is drawn at once; the live region screen readers hear repeats a sentence only once it has been the caption for about a second. Index Blue marks only the found marker; because `accent` and `scannerFrame` are one value on the scan screen, shape (only the found marker has corner brackets and a tint), weight (4, 3 and 2 px) and dashing carry the state with the caption, never colour alone. On a phone the toast rises above the caption, and the row of controls takes no taps except on its controls. There is no animation. (g) **A photo with several labels.** Without a secure address a phone cannot open the live camera, so the photo of the label is its way in. One Bindex label in the photo is taken. Several different ones are not guessed: a sheet titled "Which label?" lists each as a 56 px row button with the part's name and spec (or the place's name) and its short code at the right, "Looking it up" until the lookup answers, "Name not available" when the lookup failed, "N parts match" when a barcode is carried by several parts, and "Not in this inventory" only when the lookup answered and nothing carries it; a tap takes that one (in Take out it removes one of it). With the database briefly down the list still shows, every row "Name not available", and the scan screen stays. A barcode that several parts carry (the same supplier product code on two items) is never resolved to one of them, by the photo or by the live scan: the answer is the list of matches to choose from. If the code reader cannot be loaded the screen leads with the typed code, since a photo is read by the same reader. A list was chosen over "take a closer photo" because the photo already holds what the person wants, so a tap is cheaper than a retake, and a retake does not help when the labels are small whatever the distance; at most eight are listed and a further count asks for a closer photo of the one wanted. The same code twice in a photo counts once, and a barcode counts only when the photo holds no label.
25. **Put something here: Take photo, the place carried into the add screens, and the name the packaging gives.** What the screens and the label do now, recorded here and in `screens.md` (the add screens, M5 and the by-hand form). (a) **The sheet.** "Put something here" opens a sheet that ends with the section "Add a new item here" under a rule: a full-width "Take photo" (Camera icon, the sheet's one primary, 52 px tall) that opens the camera at once (the file chooser on a desktop), makes a draft with this place as its place and opens it exactly as Take photo does on /add, and below it a full-width secondary "Add by hand" (Pencil icon, a link to the by-hand form with the place), named so the two ways are told apart as the phone's add menu names them ("From a packaging photo", "By hand"). The two sit one above the other, never side by side, so no label is cut or wrapped at 320 px; the footer is Cancel alone. Every target is at least 44 px tall. Index Blue is on the primary alone. Coming Back from the draft (the header's Back or the browser's) shows the box page with the sheet closed, and opened again Take photo reads "Take photo" and works a second time; one press opens one file chooser and makes one draft; Add by hand is inert (a link with no address, aria-disabled) while a draft is being made. (b) **/add and the draft.** /add?place=<code or id> says where the new item will live ("The new item will live in Office / Shelf A / Box 01 / B2."), makes its drafts with that place, and keeps it into "Add by hand instead" and back from a refused photo. An unknown or archived place is ignored quietly. The draft shows the place already chosen; its Back goes to the place's page (the draft stays in the list of drafts), and Discard returns to /add with the place kept. (c) **The by-hand form** opened from a place has the link "Add from a packaging photo instead" (a link-style action, 44 px tall) above the form, the mirror of /add's link, so every kind of place page reaches the photo way. (d) **The name.** The name suggested for a draft is the packaging's own words, in their own case, without the size, the pack count (also "x50", "X50", "2 Pack", "4-Pack", "Qty: 50", "(50 Stück)", "50Pcs/Lot" and "(5 Pairs)") and the product code and what joins them, and only the part of the line the label can print (everything from the first character in a script such as Chinese is left out; full-width brackets count as ASCII ones and a count written with 个 is a pack count). A code opening the line before a size ("AA175 M4x10 ...") is the shop's code. A part number at the end of a line ("Stepper Driver TMC2209", "Connector XT60") is the shop's code only after a separator, a bracket, a pack count or a "Model:" or "Part No:" label; otherwise it belongs to the name, so one product written two ways gets one name. The cleaned line is the name whenever the label prints it whole: "whole" is asked of the label code, with a size on the second line (and the third when no material is known), with no size on the first. A name that does not print whole is shortened only by these steps, in this order, each accepted only if what is left prints whole, still names the thing, keeps the word the line is about and leaves out no model, number or qualifier: what follows a comma, " for ", " with " or " - "; the material, when it is known and printed in the name; the photo reading's own name, when it uses only words the line prints, in the order it prints them, and is not a material alone, a size or a count; and, for a line that ends in its noun, describing words at the front ("Round Threaded Brass Heat-Insert Nut" with the material Brass is "Heat-Insert Nut"). When none of them gives a name, the name is the whole cleaned line (with a known material left out), and the label cuts it with its usual warning: a long true name is better than a short wrong one, and a name is never cut down to its last words. No shortening step drops what identifies a part: a four-digit fan size (4010, 5015) or a NEMA frame at the start of a line with no other size is the size, and a designation at the start of the line (608-2RS, LM8UU) is the size; a model (KW10, TMC2209, XT60), a hyphenated part number (221-413), a component value (10k, 100nF) and a qualifier (Male-Female, Compression, Extension) stay in the name. What the rule guarantees is that the name uses only words the line prints, in the order it prints them, without a size, a count or a code (a size in the line that is not the spec is left out of the name too), and that a name made by shortening never ends in a preposition, a comma or a bare standard. It does not guarantee that the name is short, whole on the label, or the right one for the part: it is a suggestion, and it is to be checked before saving. A part with no size has its name on the label's first line only, 13 characters, so a longer name is cut there and the preview says so. A second Find for another product replaces a name and size that an earlier Find filled, and never one that was typed. (e) **The part label.** A name that does not fit the second line continues on the third at a word boundary when the third line would otherwise be empty; a label that fits prints exactly the bytes it printed before, and the stored formats and the layout version are untouched.
26. **Photos not read, Find fills the name, the label sheet's failures and a busy button.** What the screens do now, recorded here and in `screens.md`. (a) **What a photo promises.** "Put something here" and /add promise a reading only when the server reads photos (an API key is set; the server page passes it down). Without one they say "Photos are not read on this server" and what is true: the photo is kept with the item, the details are typed, and the product can be found in the store by its printed name. The Inventory add sheet says only "Start from a photo of the packaging, or type it in", true either way. (b) **Find fills an empty name and spec.** A store match found with Find, or a variant chosen from the list, fills an EMPTY Name and an EMPTY Spec from the matched variant's wording, in the draft and in the by-hand form; what was typed is never replaced. (c) **The label sheet.** While it loads it says "Loading the label…" to a screen reader. A failed load shows the action's own message; for a session that has gone it offers a "Sign in" link (a link-style action, 44 px tall) that comes back to the page, and no Try again. After Try again, focus stays in the sheet. A bag quantity typed in the sheet or on an item page is never dropped: it is saved when a running save ends, when the sheet closes and before a print. (d) **A busy button** is aria-disabled with its press ignored, not natively disabled, so a keyboard user who pressed it keeps focus while it works.
27. **What a compartment holds, in words; places with their description.** What the screens now do, recorded here and in `screens.md` (M5, D2 and the add screens' place field). It replaces the in-cell glyph of 7.17 and the "Occupied" entry of its key.
(a) **A used cell names what it holds.** In place of the in-stock mark a used compartment shows, centred, its size on the first line (code 700, the big line of the printed label, and what tells M3×8 from M3×10), the item's name on the second (`captionCondensed`: Archivo 12/16, 500, width 75%, muted; the on-colour on a fill) and its quantity on the third (code, muted, no glyph). Low adds the outlined-module glyph before the number and keeps the amber fill and its 2 px border; out shows the empty-bin glyph in dangerText and "0". A cell in stock has no glyph, so a glyph in a cell always means low or out. A compartment with several items shows the first item's size with "+n" beside it (never cut), "n items" on the second line and no quantity. An item without a size shows its name instead: the first word on one line, the rest on the next, each cut with an ellipsis on its own and never broken inside a word.
(b) **The size before the name.** Each cell is its own container and the size is monospace, so a cell knows from the size's length whether it fits one line: it needs max(48, characters × 7.3) px inside the cell, rounded up to 48, 56, 64, 72, 80, 96, 128 or 160. With that room the size takes one line and the name shows under it; without it the size takes up to two lines, broken only before a × ("M2×3.5" / "×4"), and the name is left out. A cell two rows tall shows the name from 48 px whatever the size. A cell's border and padding are 4 px a side in every state (4 px padding, or a 2 px border and 2 px padding), so the cells of one map switch together. On a 375 px phone a 5-column box names its parts; at 320 px, in a 6-column box below 430 px and in 44 px cells only sizes show. The spoken label always has the whole name and size ("A5, Hex Nut M3, 20 left"; a compartment with several items says "E3, 2 items: Hex Nut M5, Washer M5, occupied").
(c) **Rows and widths.** Rows are 60 px (64 px from 1024 px) so three lines fit; cells keep their 44 px minimum width, so a box scrolls sideways at the same column count as before. A merged compartment shows its range only when it is empty; a selected cell shows the same words in onAccent (an empty one shows its name).
(d) **The key.** Empty, Low, Out and Selected. A cell with words and no glyph is in stock, so the key has no Occupied entry.
(e) **Type role.** `captionCondensed` (`type-caption-condensed`): Archivo 12/16, weight 500, width 75%, tracking 0.005 em, sentence case, for the words in a map cell. It is in `tokens.json` and `globals.css`.
(f) **A place with its description.** In the place tree and in the place picker a place whose notes have a first line shows it after the name: "Box 01 – Screws & Nuts". The name (bodyStrong) is the anchor: it is never cut while it fits the row by itself. The description (body, muted) follows a no-break space and an en dash; it stays on the name's line when at least 6rem is left there and is cut with an ellipsis, and otherwise it drops, whole, onto a line of its own under the name, leaving the dash at the end of the name's line (the dash gives way before the name does: where it does not fit beside the name it is cut short or left out, and the name stays whole). The second line still says what the place holds. Every kind of place takes a description; the place picker's search also matches it. Screen readers hear the kind, the name, then the description. The Notes field of a place says that its first line is shown in the place list. The place page's "Inside" rows and the box page's subtitle are unchanged.
28. **The notice for a page that is out of date or signed out.** What every screen can now show, recorded here and in `screens.md` ("Notices on every screen") and in `docs/architecture.md`. (a) **When.** It shows only when the page can no longer reach Bindex for one of two reasons: the page is from before an update (a server action is refused as not found, or `/api/health` reports another build), or the sign-in proxy in front of Bindex has ended its session (`/api/health` is redirected). It never shows in the normal case and takes no room: its wrapper is `display: contents`. (b) **The dialog.** It is the Dialog of 7.30, opened by itself, with two forms. "Bindex was updated": "This page is from before the update, so its buttons no longer work. Reload to carry on. Anything typed here and not yet saved is lost when you reload." "Sign in again": "The sign-in page in front of Bindex has signed you out, so nothing on this page reaches Bindex. Reload to sign in." Both have a secondary "Not now" and then the primary "Reload", each 44 px tall, wrapping at 320 px without clipping. Reload is the one primary action, so it is the one use of Index Blue. (c) **Never by itself.** The page is never reloaded without a press, because what is typed and not saved would be lost. (d) **After Not now.** "Bindex was updated" comes back only when another action is refused, at most every 30 seconds; "Sign in again" comes back on a later check that still says signed out, at most every 60 seconds, and a check that finds Bindex answering normally clears it. (e) **Error pages.** The error pages (the signed-in group, the sign-in group, `/i` and the last-resort page) show "Bindex was updated" with a Reload button, in place of "Something went wrong", when the error is a server action the server does not know; inside the signed-in shell the header over it reads "Out of date", so the words are on the screen once. While such an error page is on the page the "Bindex was updated" dialog is not open (it does not open over it, and closes if it was already open); "Sign in again" is not affected. (f) **Checks.** A check of `/api/health` runs one at a time and at most every 15 seconds, except that after a check that could not tell (the server was down for a moment or slow to answer) the next may run 3 seconds later.
29. **Inventory by size; the table's state in the Quantity cell.** What the Inventory screen now does, recorded here and in `screens.md` (M1 and D1); it changes 7.27 and the columns of amendments 17 and 22. (a) **The size of a part.** A part's size, for the filter, is the metric thread its spec starts with: "M" and a number of one or two digits that may have a decimal, followed by the end or anything but a digit or a dot ("M3", "M3×8" and "M3×5×4" are M3, "m2.5 x 10" is M2.5, "M30" is M30 and never M3). Trailing zeros are dropped (M3.0 is M3). Any other size ("10mm × 33m", "608-2RS", "NEMA 17", "#6-32", "1/4-20") and an item with no size has no chip: it is listed under All sizes and found by search. The database works this out from `spec_norm`, so the list, its count, the chips and Load more always agree. (b) **The size row.** Under the five tabs, a row of separate 44 px chips: "All sizes", then every size found, smallest first (M2, M2.5, M3, M4 ...), each with its count in small muted figures. One size at a time. The chosen chip is ink-filled with its count in onInverse, like the tabs: never blue. Under 1024 px the row is one line that scrolls sideways into the page gutter and brings the chosen chip into view, moving only as far as that chip needs (so "All sizes" stays in sight) and leaving the row's own padding, 16 px or 24 px from 768 px, between the chip and the screen edge; from 1024 px it wraps. The row is left out when no item found has a size and none is chosen. (c) **Together with the tabs and the search.** The list is the search, the tab and the size together. A size's count follows the search and the tab, and a size with nothing under them is not shown unless it is the chosen one (then with 0). Low n and Out n follow the search and the size. The address holds it as `size=M3` beside `q`, `filter`, `pages` and `item`; the tabs and the search keep it, a chip starts again at the first page. With a size and nothing found the empty state says "No M6 item matches this filter." and offers "Show all sizes"; with a search too its title ends " in M6". (d) **No State column.** The table drops its first column, which was empty for every item in stock. The Quantity cell (132 px) holds the glyph, the number and, when low or out, the short LOW or OUT chip; the Minimum column beside it gives the minimum. Material is 128 px, so "Carbon Steel" is whole. The full set now needs 704 px plus the longest place, the condensed set 516 px plus the place; the condense steps and the place rules of amendments 17 and 22 are otherwise unchanged. (e) **Separate chips.** `ChoiceChips` is the separate-chip form of the choice group: h-11, 12 px padding, a 1 px wall border, radius 4, an optional quieter detail after the label.
30. **Pictures of parts.** What the screens now show, recorded here and in `screens.md` (M1, M2, M4, M5, M7, D1 and D2), in `README.md` and in `docs/architecture.md` ("Pictures of parts"). It changes the cell of 7.17 and amendment 27, the rows of 7.5 and the Inventory table of amendments 17, 22 and 29. (a) **What a picture is.** A small shaded 3D picture of a standard part (a button, socket or countersunk cap screw, a hex nut, a plain washer or a heat-set insert), drawn by Bindex from the published dimensions of the standard, with its real thread and hex socket, in the look of a CAD program's shaded view and lying on the diagonal. It is decided from the item's name, spec, material and kind alone (`partDrawing` in `src/lib/part-picture`). When Bindex cannot tell what the part is, a part gets no picture: no stand-in, no placeholder and no space kept for it. A tool never has one. (b) **The component.** `PartPicture` (`src/components/part-picture.tsx`) is a `<picture>` with a `(prefers-color-scheme: dark)` source, so the dark scheme has its own rendering (light edges and a strong rim light, with the black finish kept dark so it still reads as black next to steel) with no script; `srcset` for 1x, 2x and 3x; the shown width and height as attributes, so nothing moves while it loads; `loading="lazy"` unless the picture is what the person came to see; and an empty `alt`, because the name is always beside it or in the spoken label. A picture that fails to load (the session ended, the server was busy) is hidden, not shown as the browser's broken-image icon, and its row is then a row with no picture. The image is transparent, so it sits on whatever surface the row has: the card, the selected tint or the accent fill. It never changes what a target is: no picture is a link or a button of its own. (c) **Inventory, phone.** A part with a picture shows it 40 px square before the name, 12 px from it. When any row of the list has one, every part row keeps the 40 px as an empty space (`aria-hidden`), so the names of rows with and without a picture start at the same place. A list with no picture keeps nothing. The row is still one link, at least 80 px tall; the name is still one line and is cut with an ellipsis as before (a row in a scan's matches, which shows a photo frame, shows the picture in the frame's 48 px instead). (d) **Inventory, desktop.** A column of pictures before Name when any row has one: 56 px (40 and the dense table's 8 px either side), its header "Picture" said to a screen reader and not drawn (`hideHeader`), kept in the condensed set. The widths of amendment 22 follow: the full set needs 704 px plus 56 plus the longest place, the condensed set 516 px plus 56 plus the place, and a table with no picture has the old widths. The column makes the table condense a little earlier: for a place as long as "Workshop … / Shelf …" the full set needs 1059 px instead of 1003, so the step at which Material and Code are dropped moves from 1040 to 1100 px, and at window widths of about 1330 to 1390 px the table drops them where it showed them before. Rows stay 56 px and a row without a picture leaves its cell empty. The docked panel shows the picture at 96 px beside the spec. (e) **The compartment map.** A cell that holds one part with a picture shows the size on the first line, the picture as a strip in place of the name line, and the quantity line as it was; a cell with no picture is exactly what it was (size, name, quantity). The spoken label does not change. The same rule as the name decides, from the cell's own width: the size must take one line (it needs max(36, characters × 7.3) px inside the cell, rounded up to 36, 38, 40, 48, 56, 64, 72, 80, 96, 128 or 160; 38 is there because a cell of a 6-column box at 375 px has 39.8 px inside, which a step of 40 would miss); the picture needs 36 px where the name needs 48, because a strip 29 px wide still tells a screw from a nut and every cell is at least 36 px inside. A cell that cannot give the size one line keeps the size alone over two lines, as in amendment 27 (a 5-column box on a 320 px phone, whose cells are about 41 px inside, and a 6-column box on a 375 px phone, whose cells are 48 px wide and 39.8 inside, show pictures for sizes of five characters or fewer such as M3, M5, M3×8, M3×12 and M5×20, and sizes alone for six or more such as M3×5×4, M2×3.5 and M10×50, which need two lines and leave no height for the strip in a 60 px cell; from a 430 px phone, whose cells are 57 px wide, all of them show it). The strip is the 44 × 24 picture shown 16 px high (29 wide) under 48 px inside the cell, 20 px (36 wide) from there, and 24 px (44 wide) from 1024 px, where rows are 64 px; beside a low or out glyph (a 20 px line) it is a step smaller (16 px, 20 px from 1024 px), so the three lines still fit 52 px, or 56 px from 1024 px, and nothing is cut. A cell with several items shows no picture (it would say which of them). A merged cell shows the same strip. (f) **Lists in a box.** The list "In the compartments" shows the picture, 40 px, after the compartment's code tile, and wraps a drawn part's name onto two lines before cutting it; under 360 px it leaves the picture out so the name keeps its room. The card of the selected compartment shows it 40 px before the name and spec. (g) **The part's page.** A part with a picture leads with it, 120 px (96 px under 360 px, and in the desktop panel), then the name, the size and the chips. The packaging photo follows as a 48 px thumbnail that is still a link to the full photo, and the empty photo placeholder is left out because the picture takes its place. A part with no picture keeps the photo frame as before. (h) **Scan and stock check.** The scan result and the card of a stock check show the picture, 48 px, where the photo thumbnail was (a part with none keeps the thumbnail). (i) **The place picker and the other place pages.** The place picker's map (choosing a place in the add and edit forms) shows the strip in its cells by the same rule as the box page, and with the item's real material and kind: a black part is black, a brass one brass, and a nylon nut or a tool has none. The page of a shelf, room, cabinet or drawer shows the picture before the name in its rows ("Kept here" and the rows inside a drawer), as Inventory does, with the material, and with the picture's 40 px kept empty in a list where any row has a picture so the names line up. **Left alone.** The reorder list, "Put something here", the "Which label?" sheet, the drafts and every printed label do not show pictures: they are lists of what to buy, where to put things or what a photo said, and a label is printed from `label-spec.json`. (j) **Where they come from.** The route `/api/v1/part-pictures` (a session or a read token), one picture per part, size, pixel ratio and colour scheme, drawn once and kept; a change to the drawing raises `PICTURE_VERSION`, so the addresses change. The dimensions are for drawing, not for engineering.
