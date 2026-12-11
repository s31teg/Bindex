# The insert generator site

`site/` is a small static site, published with GitHub Pages. It is separate from the Bindex app: nothing under `src/` imports it, the Docker image does not carry it (the image's build reads the folder, because the build type-checks the tests of its modules, but the runtime stage copies nothing from it), and the app never serves it. It holds two generators. The first is the **scoop insert generator**: a page where anyone types the inside size of an organiser-box bin and of a label, sees the insert in 3D, and downloads it as STL or 3MF.

Everything happens in the visitor's browser. There is no server, no account, no tracking and no request to any other site: no CDN, no font, no analytics. A test searches the site's files for addresses to prove it (see below).

## What the insert is

A block that sits at the front of one bin. Its top is a flat shelf with a shallow pocket for the label; behind the shelf it drops straight down and then curves forward into the floor with a large radius (the scoop). The sixteen values, their defaults and what each means are in `site/insert/params.js`; the page shows each one with that meaning as its hint. Axes: X side to side, centred on 0; Y from the bin's front wall towards the back; Z up from the floor.

## Layout

```
site/
  index.html          the landing page: what Bindex is, a link to the generator, a link to the repository
  assets/             the Bindex lockup and the tab icon (copies of design/brand files)
  insert/
    index.html        the generator page
    insert.css        the stylesheet (the colours of design/tokens.json, light and dark)
    page.js           the page's own script: the form, the checks, the preview, the downloads
    address.js        the values in the page's address (the query string) and the file names
    params.js         the sixteen values, their limits, and checkValues(), which refuses a combination with a sentence
    geometry.js       the mesh: a sweep of cross-sections along X
    stl.js            the binary STL writer
    threemf.js        the 3MF writer: a store-only zip of three XML files, with a CRC-32
    viewer.js         the small WebGL viewer
```

Plain JavaScript modules with JSDoc types and `// @ts-check`. No build step, no package, no dependency. Every address is relative, because a project site is served under `/<repository>/`: nothing starts with `/`.

## The Gridfinity bin generator

`site/gridfinity/` is a second page: a Gridfinity bin of a chosen grid size with a flat shelf for a stuck-on label along one edge. It shares the insert page's stylesheet, viewer and file writers (`../insert/insert.css`, `viewer.js`, `stl.js`, `threemf.js`) and has its own:

```
site/gridfinity/
  index.html        the page
  gridfinity.css    the one thing insert.css lacks: a field that is a choice
  page.js           the form (numbers and choices), the checks, the preview, the downloads
  params.js         the twenty-one values, checkValues(), the address and the file names
  geometry.js       the mesh: bands between rounded-rectangle loops, plus the feet
```

- **The values.** Units wide, deep and high (42 mm units, 7 mm height units), stacking lip or none, wall thickness, the label's edge (front, back, left, right), where the label is along it (middle, left or right, as that edge is faced from outside the bin), the shelf's width (the whole edge, or only the label and its margin, with the bin open beside it), what is under the label (a 45 degree slope from the shelf's edge down to the wall, an overhang with the bin open under it, or a scoop: a solid block that drops straight from the shelf's edge and curves into the floor with a radius), the label's width and depth, its margin, the shelf's thickness, and the label's pocket (yes or no, the gap round the label, its depth and its corner radius). The defaults are a 2 x 1 x 6 bin for a 35 x 15 mm label, over a slope, with a pocket.
- **The shelf.** It runs the whole inside length of its edge, or is a tab as wide as the label and its margin. A tab at the left or right, or one that ends within 1 mm of a corner's rounding, runs up to the side wall and fills the bin's corner. Under a stacking lip it sits where the lip's underside ends (1.65 mm below the rim with the default wall) and is deeper by the part the lip covers, so the label is clear of the lip and of the feet of a bin stacked on top. In a low bin the slope meets the floor before it meets the wall; the floor is then shorter.
- **The pocket.** The label's size plus the gap, sunk into the shelf, with rounded corners; it sits where the label does, clear of the lip. It needs 0.4 mm of shelf round it and under it.
- **What is refused.** A label wider than its edge, a shelf or a scoop that would leave less than 10 mm of the bin open, a scoop taller than the block under the shelf, an overhang with less than 5 mm under it, a shelf that would reach the floor, and a pocket with too little margin, too deep for the shelf, with corners rounder than half its side or cutting into the bin's rounded corners, each with a sentence that names the value to change.
- **The mesh.** Axes: X side to side and Y front to back, both centred; Z up from the surface the bin stands on. The bin is made with the label's edge at the front and turned at the end. Its section is a list of loops (rounded rectangles at a height), and each surface is the band between two neighbours, so surfaces share vertices. A straight side may carry extra points in one loop and not the next; the band stitches the two rows in step. An inside loop describes its front side in five parts (wall, the shelf's left end, its free edge, its right end, wall), so that two such loops are stitched part by part and a shelf narrower than the edge has ends. The level faces (the shelf's top, an overhang's underside, the floor) are not bands: each is an outline, with the pocket as a hole joined by one cut, clipped into triangles so that every boundary point is a corner. The lowest outside loop carries the points where the feet meet the bin's outline, and the underside between the feet is filled unit by unit. `test/gridfinity.test.ts` makes thousands of bins and checks each is one closed solid with no repeated point, no flat triangle and the stated size, and searches the smaller ones for faces that cross.
- **Not there.** Magnet or screw holes, dividers. Nobody has printed one yet; the page says so.
- Files are named from the bin: `bindex-gridfinity-bin-2x1x6-label-front-slope-pocket.stl`, with `-tab` for a shelf as wide as the label, `-left` or `-right` for the position and `-grooves` for grooves.
- **Grooves and dividers** (off by default). Each grid line inside the bin that is clear of the label gets a groove at both ends: a pair of ribs on the wall, from the floor to the top of the wall, standing 1.5 mm further in than the stacking lip so that a divider goes in from above, and at least as far as the radius of the bin's inside corners. Each rib is rounded into the wall with that standing-out as its radius, so a compartment's corners at a divider are rounded like the bin's own; a rib with no room for it (next to the label's shelf) is square instead, 1.2 mm wide or as little as 0.5 mm where the shelf is that close. Where two dividers cross, the corner stays square. A line along the label's edge is left out when the shelf, or the scoop under it, reaches it; a line away from that edge is left out when it would end at the shelf, so a shelf along the whole edge leaves none. `deriveValues` lists them as `grooves_along` and `grooves_away`. `buildDivider` makes the plate for a line; where two cross, the ones along the label's edge are slotted half way from the top and the others from the bottom. `buildPlate` is what the files hold (the bin with a divider for every groove lying flat behind it and to its right) and `buildAssembled` is what the preview shows (the dividers standing in the bin). In the mesh, a wall with grooves is stitched part by part: bare stretches in step, ribs point with point.

## How the page behaves

- The values are kept in the address (only those that differ from the defaults), so a link reproduces an insert.
- A combination that would fold the shape over itself, leave no flat base, leave the label pocket without a wall, or make the insert deeper than the bin is refused with a plain sentence beside the field and in a summary above the downloads. The preview then keeps the last valid insert, greyed, and the downloads are off and say why.
- The preview turns with a finger or the mouse and zooms with a pinch or the wheel. Buttons give fixed views (front three-quarter, back three-quarter, top, side), and the arrow keys and plus and minus work on the focused preview. Without WebGL the page says so and everything else still works.
- Files are named from the bin: `bindex-scoop-insert-54x54x40.stl` and `.3mf` for the default 54 x 54 x 40 mm bin.

## Publishing

`.github/workflows/pages.yml` publishes the `site/` folder with the three official actions (`configure-pages`, `upload-pages-artifact` and `deploy-pages`). It has two jobs: `build` uploads the folder and `deploy`, which waits for it, publishes it (as one job the deploy step ran straight after the upload and did not find it). It runs on a push to `main` that touches `site/`, and by hand from the Actions tab (workflow_dispatch). Its permissions are only what those actions need: read the code, write Pages, and the identity token.

**One setting has to be switched on, once, by hand, before the first run can succeed:** in the repository's settings, under Pages, set the source to **GitHub Actions**. Until then the run fails at its first Pages step, `configure-pages`, because the repository has no Pages site. The workflow cannot switch it on for you, and it does not run again by itself: it runs only on a push that changes `site/`. **If the push came first**, switch Pages on, then open Actions, choose **Pages** and press **Run workflow** once. After that, the site is at `https://<owner>.github.io/<repository>/`, and the generator at `.../insert/`.

## Running it on your own machine

The page uses ES modules, which a browser will not load from a `file:` address, so serve the folder with any static server. For example, from the repository root:

```sh
python3 -m http.server 8080 --directory site
```

and open <http://localhost:8080/insert/>. Node can do the same with `npx http-server site`, but the Python one needs nothing installed. The end-to-end test `e2e/70-insert-generator.spec.ts` serves the folder itself, under `/Bindex/`, to prove that the addresses are relative.

## How the shape is tested

The tests import the site's modules directly and run with `npm run check`.

- `test/insert-params.test.ts`: every rule that refuses a combination, with the exact sentence; typing a limit a sentence states is accepted, and a hair past it is refused.
- `test/insert-geometry.test.ts`: at the default dimensions the mesh is compared with the original design's volume, surface area, centre of mass and bounding box, and with a reference mesh of the design (`test/fixtures/scoop-insert-reference-mesh.json`, coordinates only) in both directions. A sweep of more than 300 combinations that the checker accepts must each give a closed mesh whose faces all point outward, whose volume agrees within 0.2 % with a second calculation, whose bounding box is exactly the insert's, and whose left and right halves have the same volume. The hand-picked combinations and 80 of the random ones are also searched for faces that cross (a helper looks for pairs of triangles that pass through each other, which closedness alone does not show), and the first 40 are compared with their mirror image point for point. The second calculation, `test/helpers/reference-volume.ts`, is written from the description of the shape and reads the sixteen raw values: it shares no code or constants with the mesh builder, so a value read wrongly there shows up as a different volume. Further sets sit on both sides of the limits that keep the faces from crossing (the front corner radius against the shelf and the base chamfer against the width).
- `test/insert-files.test.ts`: the STL and the 3MF are read back from their bytes and give the same shape; the zip's CRC-32 is recomputed with Node's own.
- `test/site.test.ts`: the workflow file is one GitHub can read, the site makes no request to another origin, and the README names the two file types the page offers.
- `e2e/70-insert-generator.spec.ts`: the page in a real browser at a phone and a desktop size: no console error, a preview that is drawn and changes with a value, a bad value that greys the preview and turns the downloads off, links that reproduce values, the fixed views, both downloads (the STL's size against its triangle count, the 3MF's three files and their checksums), every control at least 44 px, and no sideways overflow at 320 px.

## What has not been checked

Nobody on the project has printed a generated file or sliced one, and the 3MF has not been tried against a 3MF validator. The STL and the 3MF of two sizes (the defaults and a larger bin) were loaded once with the command line of Bambu Studio 02.09.02.62 (`--info`, which loads a file and reports on it): each was read as one manifold part with the insert's size and volume. Some of the limits that refuse a combination are this project's own, found by testing; no test can try every combination, so an odd accepted one could still make a poor shape, and a combination the original design would have built may be refused. The pages workflow has not run yet (it needs the setting above).
