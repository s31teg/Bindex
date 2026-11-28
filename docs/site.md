# The insert generator site

`site/` is a small static site, published with GitHub Pages. It is separate from the Bindex app: nothing under `src/` imports it, the Docker image does not carry it (the image's build reads the folder, because the build type-checks the tests of its modules, but the runtime stage copies nothing from it), and the app never serves it. Its one job is the **scoop insert generator**: a page where anyone types the inside size of an organiser-box bin and of a label, sees the insert in 3D, and downloads it as STL or 3MF.

Everything happens in the visitor's browser. There is no server, no account, no tracking and no request to any other site: no CDN, no font, no analytics. A test searches the site's files for addresses to prove it (see below).

## What the insert is

A block that sits at the front of one bin. Its top is a flat shelf with a shallow pocket for the label; behind the shelf it drops straight down and then curves forward into the floor with a large radius (the scoop). The sixteen values, their defaults and what each means are in `site/insert/params.js`; the page shows each one with that meaning as its hint. Axes: X side to side, centred on 0; Y from the bin's front wall towards the back; Z up from the floor.

## Layout

```
site/
  index.html          the landing page: what Bindex is, a link to the generator, a link to the repository
  assets/             the Bindex mark and the tab icon (copies of design/brand files)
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
