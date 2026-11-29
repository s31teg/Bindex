# Bindex logo

## What the mark is

A lowercase **b** drawn as a parts bin seen from the front. The stem is the bin's back wall, the floor and the low
front wall form the bowl, and the square in the bowl is one part: the item Bindex has indexed. Bin + index.

## Construction

The mark is drawn on an 8 x 8 unit grid. Every edge is on a whole unit and every corner is square.

| Element    | Units (x, y from top left) | 240 viewBox (`mark.svg`)  |
|------------|----------------------------|---------------------------|
| Back wall  | x 0-2, y 0-8               | x 0-60, y 0-240           |
| Floor      | x 2-8, y 6-8               | x 60-240, y 180-240       |
| Front wall | x 6-8, y 3-6               | x 180-240, y 90-180       |
| Part       | x 3-5, y 3-5               | x 90-150, y 90-150        |

Path: `M0 0H60V180H180V90H240V240H0Z` plus `rect x=90 y=90 width=60 height=60`.
Walls and floor are 2 units thick; the part is 2 x 2 with a 1-unit gap to the back wall, front wall and floor;
the front-wall top and the part top share the line 3 units below the top.

### Lockup

`lockup.svg` is 336 x 64. 1 unit = 8.

- Mark: x 0-64, y 0-64, flush to the top, bottom and left. No padding.
- Gap from mark to word: 3 units (24). The word starts at x 88.
- Word: lowercase "bindex", from Martian Mono Bold (wdth 87.5), outlined and edited.
  - Baseline y 64. x-height line y 24: the same line as the front-wall top and the part top (x-height = 5 units).
  - b and d ascenders end at y 0: the height of the back wall (8 units).
  - The i tittle is a 16 x 16 Index Blue square (2 units), top at y 0, 1-unit gap above the stem, centred on the stem.
    It is the same size as the part in the mark at this scale.
  - The x has its ink traps filled; the crossing is solid.
  - The bottom overshoot of b, d and e is trimmed to the baseline so nothing extends below y 64.
- Width 336 = 42 units. The artwork ends at x 334.3; the width is rounded up to a whole unit so the lockup renders at a whole-pixel width at every pixel-exact height.

`lockup-cap.svg` is the capitalised alternate ("Bindex"), built the same way. The B keeps the typeface's cap height
(top at y 12), so it is lower than the d ascender and the tittle.

`wordmark.svg` is the word alone (248 x 64), same construction, word starting at x 0.

## Pixel-exact sizes

On screen the mark is free of anti-aliasing when 1 unit is a whole number of pixels:

- Mark alone: any multiple of 8 px (16, 24, 32, 48, 64 ...).
- Lockup: display height 16, 24, 32, 48 or 64 px (any multiple of 8 px works). Set the height only; let the width follow.

Measured in Chrome: 0 anti-aliased pixels inside the mark at 16, 24, 32, 48, 64, 40, 56, 80, 96 and 128 px tall.
Other heights render correctly but the mark edges will be soft.

## Clear space

Keep 2 units clear on every side of the mark or lockup (1 unit = 1/8 of the mark height; 2 units = a quarter of the
mark height). Nothing else (text, edges, other logos) enters that space.

## Minimum size

- Screen: mark 16 px; lockup 16 px tall.
- Print (thermal labels, 203 dpi): mark 24 dots / 3 mm (1 unit = 3 dots). 32 dots / 4 mm gives 4 dots per unit.
  Use `mark-mono.svg`. On a 35 x 15 mm label use the mark alone; the label already carries the part name.
  On a 50 × 40 mm label the mark is 4 mm (32 dots at 203 dpi, 4 dots per unit).

## Colour

| Role              | Light surfaces | Dark surfaces |
|-------------------|----------------|---------------|
| Bin and word      | `#0E0F12` ink  | `#F1F1EE`     |
| Part and tittle   | `#2F3CFF` Index Blue | `#7480FF` |
| Background (page) | `#EDEDED` or `#FFFFFF` | `#0E0F12` |
| Print             | `#000000` on white label stock, 1-bit |  |

Black, white and one blue. The status colours (green, amber, red) are for the interface, never for the logo.

## Which file

| File | Use |
|------|-----|
| `lockup.svg`, `lockup-dark.svg` | Primary logo: README header, site header, docs. Light or dark backgrounds. |
| `lockup-cap.svg`, `lockup-cap-dark.svg` | Capitalised alternate, for comparison or where sentence case is required. |
| `wordmark.svg`, `wordmark-dark.svg` | The word without the mark, where the mark already appears nearby. |
| `mark.svg`, `mark-dark.svg` | The mark alone: app header, avatars, small spaces. |
| `mark-mono.svg` | 1-bit printing: thermal labels, stamps, engraving. |
| `favicon.svg` | Browser favicon. Transparent; switches to dark-surface colours under `prefers-color-scheme: dark`. |
| `png/favicon-16.png`, `-32.png`, `-48.png` | Fallback favicons, on an opaque white square so they stay visible on dark tabs. |
| `icon.svg` | App icon master (white field, ink bin, blue part). |
| `icon-ink.svg` | App icon on an ink field. |
| `icon-maskable.svg`, `png/icon-maskable-512.png` | Android / PWA `purpose: "maskable"`. The mark sits inside the central 80 % circle. |
| `png/apple-touch-icon.png` | iOS home screen, 180 x 180, square (iOS applies the corner mask). |
| `png/icon-192.png`, `png/icon-512.png` | PWA manifest icons. |
| `png/og-mark-1024.png` | Social preview and repository image. |

```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
```

## Don't

- Don't close the bowl. The front wall stays lower than the back wall and the gaps around the part stay 1 unit. It is never a square inside a square.
- Don't redraw, round, outline or add depth or shadows to the mark.
- Don't move the part, change its size, or colour it anything other than Index Blue (or black in 1-bit print).
- Don't change the lockup spacing, scale the mark against the word, or put the mark after the word.
- Don't set the wordmark in live text; use the outlined files.
- Don't use a round dot on the i.
- Don't place the logo on photographs or mid-tone backgrounds where the ink or blue loses contrast.
- Don't stretch or skew any file.
