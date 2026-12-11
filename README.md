<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/brand/lockup-dark.svg">
    <img src="design/brand/lockup.svg" alt="Bindex" height="48">
  </picture>
</p>

Bindex is a self-hosted inventory for a workshop: small parts in organiser boxes, tools in cabinets and drawers, and thermal QR labels that open the item when you scan them.

<p align="center">
  <img src="docs/screenshots/hero.png" alt="Three phone screens of Bindex: the inventory list with a search for m3, category and size chips and a small drawn picture of each part; the page of one item, led by the picture of a heat-set insert; and an organiser box with its map of compartments, each used one showing its size and quantity" width="100%">
</p>

## What it does

- Keeps **small parts in organiser boxes**, with a map of the compartments (rows, columns, merged cells), so you can see what is where.
- **Merges compartments and takes it back.** A button under the map opens a page where two taps choose a rectangle and one button merges it; every change has Undo, and a merge keeps the cells it covers (their labels still work).
- **Gridfinity drawers.** "Add here, then Grid" on a drawer (units, or the inside size in millimetres with the spare stated), then bins added by two taps on opposite corners with the size on the button ("Add bin A1-A5"), each with an optional height in units of 7 mm and, behind "Half units", bins of half a unit. Bins are moved, swapped, resized, lifted out, put back and removed, every change saved at once with Undo, and each bin has its own page and label.
- Keeps **tools in cabinets and drawers**, and anything can sit inside anything: a room, a shelf, a box.
- **Adds a part from a photo of its packaging.** Photograph the bag. With an Anthropic key Bindex reads the name, size, pack size and product code, finds the store page, and keeps the **store link for reordering**. It is made for the bags from the Bambu Lab store, reached through MakerWorld. The name is the bag's own words, in their own case, without the size, the pack count and the product code: "M4x10 BHCS Machine Screw (10PCS) - AA175" gives the name "BHCS Machine Screw" and the size M4x10, so the label reads M4x10, then BHCS MACHINE SCREW. The suggested name is the cleaned line whenever the label prints it whole. A name the label cannot print whole is shortened only by safe steps: what follows a comma, "for", "with" or a dash; the material, when it is known and printed in the line; the photo reading's own name, when it uses only the line's words in their order; and, for a line that ends in its noun, describing words at the front ("Heat-Insert Nut" for "Round Threaded Brass Heat-Insert Nut" when the material is Brass). None of these steps drops a model, a number or a qualifier (4010, NEMA 17, KW10, 221-413, 10k, Male-Female). When no safe step gives a name that fits, the whole line is kept and the label cuts it with a warning, because a long true name is better than a short wrong one. The name is a suggestion, so check it before saving. A Chinese line after the English one on the bag is left out, because the label cannot print it. Without an Anthropic key photos are not read: the photo is kept with the item and you type the details in. Type or paste the bag's printed line ("M4x10 BHCS Machine Screw") into Find, on the Supplier card of the draft or in the Store link card of the by-hand form, and Bindex finds the store product, fills the supplier, pack size and price, and fills an empty Name and Spec from the matched variant's wording, the same way a reading would (a name and size that an earlier Find filled are replaced by a later Find; what you typed never is). A code on its own ("AA175") needs a name to search by, because the store's product list has names, not codes: it asks for the Name, so type that first or type the printed line. When a barcode on the bag is a link to a store page, the store's own wording fills an empty name and size in the same way. What you typed is never replaced. You check everything before it is saved.
- **Starts from a place.** Select an empty compartment of an organiser box, press Put something here and then Take photo: the camera opens at once (on a desktop, the file chooser), and the draft starts with that compartment as its place. Add by hand is beside it.
- **Keeps loose contents.** A drawer or a bin of odds and ends that nobody wants to count gets a photo and a short list of names instead: "Power bank, USB sticks, SD cards". Inventory search finds the place by any name on its list, and Claude finds it through MCP. With an Anthropic key, Read the photo has Claude suggest the list, and you untick anything wrong or private before you save. Loose contents are never counted, never printed on a label and never part of a stock check, and any line can become a real item later.
- **Prints 35 × 15 mm labels** (and, optionally, 50 × 40 mm labels for bottles, cupboards and drawers) with a QR code, the spec and the name, on a **Zebra ZD420d**. The label layouts are stored in the printer, so a print job is only the text. Without a printer, print the label from the browser. A label shows a quantity only when the part is kept in a bag.
- **Scan a label with the phone** and the item opens. The scanner outlines every code on the screen. The square in the middle decides: one label held still in it for about half a second is taken by itself, several labels are never guessed (you tap the one you want), and a code outside the square is only taken when you tap its outline. A label that stays in view is not taken again, through up to 2 seconds of glare too: to take another, tap it after a moment, or take it out of the picture for 4 seconds and bring it back. In Take out, a Bindex label, or a product code or remembered barcode that exactly one part carries, opens a sheet that asks how many (it starts at 1); nothing is taken until you press Take out. It has four modes, Look up, Take out, Count and Put away, and remembers the one you used last.
- **Puts a delivery away.** Switch the scanner to Put away (the address `/scan?mode=put-away` opens it too, and so does the Put away shortcut of the Home Screen icon on phones that show such shortcuts) and point it at a packet's barcode. Bindex shows where the item goes in large letters, how many are there, and adds what arrived with one press of Add 20 to Box 01 / B2, with Undo. It says whether the item needs a label from what it has recorded: a part kept in labelled bags needs one for every new bag (each label states the bag size, so a part-filled bag is pointed out), and anything else needs one only if Bindex never sent one. Print is a button; nothing prints by itself. The first time Bindex sees a barcode it asks which item it is and remembers it, and the item's page lists its barcodes so a wrong one is one press from gone. A thing that is not in Bindex yet is one press from Add item, which remembers the barcode too; the quantity you save there is what arrived. Adding a part from a photo of its packet remembers the packet's retail barcode (EAN or UPC) by itself; a shop's own code, such as a Code 128, is offered unticked because it often changes with each delivery: tick it to remember it. A hand-held barcode reader works on a desktop. Bindex never sends a barcode anywhere to find out what it is. See [Putting a delivery away](#putting-a-delivery-away).
- **Shows a picture of a standard part.** A button, socket or countersunk cap screw, a hex nut, a nylon-insert lock nut, a square nut, a plain washer (also one named with its own outside diameter and thickness), a heat-set insert, a dowel pin, a round neodymium magnet, a smooth ball spring plunger or a self-tapping screw for plastics is drawn as a small shaded 3D picture, in Inventory, in a box's compartments (and in the place picker's map), on the page of a shelf, room or drawer and on the part's page (see [Pictures of parts](#pictures-of-parts)). When it cannot tell, the add and edit forms say why, offer a corrected spec when a slip in the spec is the reason, and let you choose the picture, or none, yourself.
- **Search as you type** by name, size, short code or product code. Items that share a name come in the order of their sizes: 3×6, 3×8, 3×10, then 3×12.
- Groups parts by category, read from their names and sizes, and shows each kind as a table of sizes.
- Adds a run of sizes in one go: tick the sizes, then tap the compartments in order.
- **Filter by size.** Under the tabs on Inventory, a row of size chips (M2, M2.5, M3, M4 ...) made from what you have, with how many of each; it works together with the tabs and the search.
- **Take out, add, move and undo** from the item page, from the scanner or from a box.
- **Stock check:** count a box or a drawer, review what Finish will change, and finish. A count is kept on top of any stock movements recorded after it.
- **Low-stock and reorder list:** what is low or out, with pack sizes, how many packs to buy and the store links. A default minimum (Settings > Reorder settings) covers every part that has none of its own.
- A **REST API and an MCP server**, so Claude can answer "what parts do I have?" and check a parts list against your stock.
- **One Docker Compose stack:** the app, PostgreSQL and a one-shot migration job. There is no worker.

Bambu Lab and MakerWorld are trademarks of their owners. Bindex is not affiliated with them.

## A printable insert for organiser box bins

Bindex's owner keeps parts in organiser boxes. The repository also holds a small web page that makes a printable **scoop insert** for one bin of such a box: a block that sits at the front of the bin, with a pocket on top for a 35 x 15 mm label and, behind it, a curved scoop so small parts can be slid up the curve with a finger. You type the inside size of your bin and the size of your label, the page shows the insert in 3D, and you download it as **STL** or **3MF** for your slicer. It prints flat on its base with no supports.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/insert-preview-dark.png">
    <img src="docs/screenshots/insert-preview.png" alt="The generator's 3D preview of the scoop insert at its default size: a block with a label pocket on top and a curved scoop behind it, inside the thin outline of its bin, with zoom buttons, four view buttons (front three-quarter, back three-quarter, top and side) and a switch for the outline" width="560">
  </picture>
</p>

- **Where.** Once GitHub Pages is switched on for the repository, the page is at <https://s31teg.github.io/Bindex/insert/>. The files are in the [`site/`](site/) folder, and [docs/site.md](docs/site.md) says how it is laid out, published and run on your own machine.
- **It runs in your browser.** Plain JavaScript and WebGL, no server, no account, no tracking, no library and no request to any other site. The address of the page holds your values, so a link reproduces an insert.
- **What was checked.** At the default dimensions the generated shape matches the original design's volume, surface area, centre of mass and bounding box, and the surface lies within a few hundredths of a millimetre of a reference mesh of it. Hundreds of combinations of values, from each field's lowest to its highest, each gave a closed solid with every face pointing outward and a volume that agrees with a second calculation written from the description of the shape; more than a hundred of them were also searched for faces that pass through each other, and none had any; both file writers are read back by the tests. A combination that would fold the shape over itself, leave no flat base, leave the label pocket without a wall or make the insert deeper than the bin is refused with a sentence that says which value to change. Testing cannot try every combination, so an odd accepted one could still make a poor shape.
- **What was not.** Nobody on the project has printed a generated file or sliced one, and the 3MF has not been tried against a 3MF validator. The STL and the 3MF of two sizes were loaded once with the command line of Bambu Studio 02.09.02.62, which read each as one sound part of the right size. Treat the first print as a test.

## A Gridfinity bin with a label shelf

A second page makes a **Gridfinity bin** of the grid size you choose, with a flat shelf on one edge for the same 35 x 15 mm label. The shelf runs the whole edge or is only as wide as the label (in the middle, or at the left or right), and under it there is a slope, an overhang or a scoop. The label can sit in a shallow pocket. If you want to split the bin up, it can have **grooves on the grid lines** with **dividers** that slide in and slot through each other: four of them make nine compartments in a 3 x 3 bin, and the grooves round each compartment's corners at the walls like the bin's own.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/gridfinity-preview-dark.png">
    <img src="docs/screenshots/gridfinity-preview.png" alt="The generator's 3D preview of a 3 x 3 Gridfinity bin: an open box on Gridfinity feet with a stacking lip, a small shelf with a label pocket in the middle of one edge, and four dividers standing in grooves on the grid lines, crossing to make nine compartments, with zoom buttons and four view buttons (front three-quarter, back three-quarter, top and side)" width="560">
  </picture>
</p>

- **Where.** <https://s31teg.github.io/Bindex/gridfinity/>, from the same [`site/`](site/) folder; [docs/site.md](docs/site.md) describes it. Like the insert page it runs in your browser and asks nothing of any other site.
- **The files.** STL or 3MF. With grooves, the file holds the bin and a divider for every groove, lying flat beside it; your slicer can split them into separate objects.
- **What was checked.** Thousands of combinations of size, edge, shelf, pocket, lip and grooves were each made into a closed solid of the right outside size with no face passing through another, and a combination that cannot work is refused with a sentence that says which value to change.
- **What was not.** Nobody on the project has printed one. The Gridfinity dimensions (42 mm units, 7 mm height units, the feet and the stacking lip) follow the published dimensions as this project understands them and were not tried on a baseplate, and the play of a divider in its groove is a first guess. Treat the first print as a test.

## Screenshots

<table>
  <tr>
    <td align="center" valign="top"><img src="docs/screenshots/inventory-phone.png" width="240" alt="Inventory on a phone: a search for m3, the filter row All, Parts, Tools, Low and Out, the category chips (All categories, Machine screws, Nuts) and the size chip M3 under it, and four rows that each show the part's picture, name, material, spec, place and quantity, with an OUT or LOW badge where stock is short"><br><sub>Inventory</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/item-phone.png" width="240" alt="An item page on a phone: the drawn picture of a heat-set insert beside its name, spec and short code, the quantity with quick buttons and a field to set the count, the place with a Move button, and the Reorder and Print label buttons in the bar below"><br><sub>An item</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/item-label-phone.png" width="240" alt="The label section of an item page: a preview of the 35 x 15 mm label, the switch for printing the bag quantity, the number of copies, the Print in browser button, the recent movements (used, received, counted), and the Reorder and Print label buttons in the bar"><br><sub>Its label</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/screenshots/box-phone.png" width="240" alt="An organiser box on a phone: its name and description, the map of its compartments, each used one showing its size and quantity (and a picture where the size leaves room) and one selected, a key to the cell states, the parts in the box listed with their pictures, and the selected compartment with its buttons, and the Add here bar above the tabs"><br><sub>An organiser box</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/scan-phone.png" width="240" alt="The scanner on a phone, in dark mode: a camera view of a label with its QR code inside the square and a result sheet that says Found it, with the item's picture and name, its quantity, quick buttons and Open item"><br><sub>Scanning a label</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/add-phone.png" width="240" alt="Adding a part from a packaging photo: the photo of the bag with a note that photos are not read on this server, and the fields to check, which are name, spec, material, kind, the picture Bindex draws and category"><br><sub>Adding from a photo</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/screenshots/check-phone.png" width="240" alt="A stock check on a phone: progress through a box, the current compartment with the part's picture, the expected quantity and a stepper for the counted quantity, and the map of counted compartments"><br><sub>Stock check</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/cabinet-phone.png" width="240" alt="A tool cabinet on a phone: a list of its drawers, each with its description, and the three tools in one drawer shown"><br><sub>A tool cabinet</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/item-phone-dark.png" width="240" alt="The same item page in the dark theme"><br><sub>Dark theme</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/screenshots/category-phone.png" width="240" alt="Inventory on a phone with the category Machine screws chosen: the category chips and the size chips M3 and M4, and one table of M3 machine screws with the lengths down the side and the three heads across, each head with its picture, and in each cell the count and the compartment, a dash where there is none of that size, and the low and the out cells marked"><br><sub>A category as a table of sizes</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/run-sizes-phone.png" width="240" alt="Step 2 of adding a run to an organiser box: the thread M4 and the finish Plain chosen, and a grid of lengths by the three heads in which the eight socket head lengths are ticked and the two sizes already in the inventory show their counts, with the Next: 8 ticked button below"><br><sub>A run: tick the sizes</sub></td>
    <td align="center" valign="top"><img src="docs/screenshots/run-places-phone.png" width="240" alt="Step 3 of adding a run: the map of the box with five compartments in use and the eight new sizes placed in order, numbered 1 to 8, the key to the cell states, the line All 8 have a place, and the Undo, Skip and Check buttons"><br><sub>A run: tap the places</sub></td>
  </tr>
</table>

<img src="docs/screenshots/inventory-desktop.png" alt="Inventory on a desktop: a table of four search results with a picture of each part and the category and size chips above it, and a detail panel for the selected part" width="100%">

<img src="docs/screenshots/place-desktop.png" alt="A place on a desktop: the tree of places on the left, places with their description after the name where they have one, and for the selected organiser box its compartment map with the size and quantity of each used compartment and a picture where it fits, the selected compartment and the list of parts, with Add here beside the box's name" width="100%">

<img src="docs/screenshots/printer-desktop.png" alt="The printer settings on a desktop: the printer status, the table of printer facts (model, resolution, status, media, head) and the connection form with name, address and port" width="100%">

<img src="docs/screenshots/api-desktop.png" alt="API and MCP settings on a desktop: the token list with one token, the command that connects Claude Code, and the tools Claude can use" width="100%">

<img src="docs/screenshots/labels.png" alt="Four 35 x 15 mm labels as Bindex draws them: a loose part, a bagged part with its quantity, a place (an organiser box), and a tool" width="100%">

## Quick start

You need Docker with Compose, on a machine that stays on.

```sh
git clone https://github.com/s31teg/Bindex.git
cd Bindex
cp .env.example .env
```

Edit `.env` and set `POSTGRES_PASSWORD`. `openssl rand -hex 24` makes an easy password: letters and digits need no quoting. A password of your own may use any characters except a single quote and a line break; put it in single quotes, as in `POSTGRES_PASSWORD='p@ss/w:rd#1'`. Compose refuses to start without it. Choose it before the first start: PostgreSQL keeps the password it was first started with, so changing it in `.env` later does not change the database's. [docs/deployment.md](docs/deployment.md#first-start) says what to do if the two differ.

```sh
docker compose up -d
docker compose logs app
```

The first `up` builds the image, which takes a few minutes. To run Bindex as a Portainer stack instead, see [Deploying with Portainer](docs/deployment.md#deploying-with-portainer).

Open `http://localhost:3060`, or `http://<address of the machine>:3060` from another device. The port is `BINDEX_PORT`.

The first time, there is no account. The app prints a one-time setup code to its log, in a box headed "BINDEX FIRST-RUN SETUP". Open `/setup`, enter the code, and choose a user name and a password (10 characters or more). That account is the owner. The code works once and expires after an hour; restart the app (or run `docker compose exec app node dist/cli.cjs setup-code`) for a new one. A new code replaces the one before it, so only the newest works: if the log shows several boxes, use the last one, unless you have run `setup-code` since.

What runs:

| Container | What it does |
|---|---|
| `db` | PostgreSQL 17. The only datastore. Not published outside the Compose network. |
| `migrate` | Applies the database migrations, then exits. `app` starts only after it succeeds. |
| `app` | The web app, the REST API, the MCP endpoint, label rendering, the printer driver and an hourly clean-up timer. |
| `backup` | Optional (`--profile backup`): a nightly database dump and photo archive. |
| `tunnel` | Optional (`--profile tunnel`): a Cloudflare tunnel, for a public HTTPS address. |

There is deliberately **no worker**. Printing is a short TCP write, reading a photo runs inside the app, and the clean-up is a timer. A label that fails to print waits in a tray for you to retry it, and is never retried on a timer, because a retry could print it twice. Run exactly one `app` container. [docs/architecture.md](docs/architecture.md) explains why.

[docs/deployment.md](docs/deployment.md) covers running it for real: HTTPS, a reverse proxy, backups, restoring and updating.

## First steps in the app

1. **Add a place.** Open Places and add a room, then an organiser box inside it (choose its number of columns and rows), or a cabinet with drawers.
2. **Add an item.** On a phone, the plus button on Inventory opens a choice: "From a packaging photo" or "By hand". On a desktop, "Add item" in the top bar opens the form to fill in by hand, and "From a packaging photo" is a separate button on the Inventory page. For a photo, press Take photo or Choose photos, check what Bindex read (without an Anthropic key nothing is read: the photo is kept and you type the details), choose where it lives and how many there are, and press Save. "Print label after saving" is a switch on the same screen. To add something to a place you are looking at, select an empty compartment of a box, press Put something here and then Take photo: the new item's place is already chosen, and Back returns to the box. The add screens keep a place when they are opened from one: /add?place=<code> says where the new item will live, and "Add by hand instead" and "Add from a packaging photo instead" are links between the two ways that keep it.
3. **Set the label address.** Open Settings > Label settings and enter the address the phone will use to reach Bindex, for example `https://bindex.example.com`. It is printed into every QR code, so settle it before you print many labels.
4. **Set up the printer.** Open Settings > Printer, add the printer's address (a fixed IP address) and press Test connection. Then set the media, install the stored formats and press Print test label. [docs/printing.md](docs/printing.md) goes through it.
5. **Print.** On an item, press Print label. On an organiser box, select a compartment and press Print label under the part in it: it prints that part's label, and Print box label prints the box's own. On any other place, press Print place label. On a phone these read Print, at the foot of the page beside Check and Edit. Stick it on, and scan it with the phone.

### Adding to a place

Every place's page has one button that adds to it, "Add here": on a phone in the bar above the tabs, on a desktop beside the place's name. It lists what that place can take: a part or a tool on any place; a place, an organiser box or a Gridfinity grid where one fits; bags in a storage box; a run of sizes or something in the chosen compartment on an organiser box. The page ends with Print, Check and Edit. The buttons that were there before moved like this: Add part here and Add tool here are Add here, then Part or Tool; Add place inside, Add organiser box here and Add a grid are Add here, then Place inside, Organiser box or Grid; Add bags is Add here, then Bags (and still the button of an empty box); Add a run is Add here, then Run of sizes; Start stock check is Check; Print place label (and box, bin, bag) is Print. An archived place can take nothing, and a place inside an archived place the same: Add here and Check stay and say so (a drawer with a grid, and the bins on it, keep their links to the drawer's bins page, "Add bins", "Arrange bins" and "Arrange bins in <drawer>", and that page says the drawer is archived and changes nothing). On the archived place's own page Show Unarchive opens Edit, where Unarchive is; on a place inside it, Open and the archived place's name leads to that place.

### Merging compartments, and undoing it

An organiser box page has a button under its map, "Merge or split compartments". It opens a page for that box (no tab bar) where you tap one cell, then the cell at the opposite corner, and the strip says what you chose ("A3-B4 chosen: 4 compartments, all empty."). The button at the bottom says what will happen: "Merge A3-B4". Press it and the four cells are one compartment, named by its range. A tap on a chosen cell, while two or more are chosen, starts the choice again from that cell; "Clear" drops it.

- **Nothing is deleted.** The cells a merge covers are hidden, not removed: they keep their names, short codes and stock history, and a printed label on one of them still opens the box, at the compartment that covers it, with a line that says why ("B3 is part of A3-B4 now. Split A3-B4 to bring B3 back."). Parts in the cells move into the merged compartment, so a merge of cells that both hold parts is allowed: a sheet first lists what will share the compartment.
- **Undo.** The toast has Undo, and a line under the strip ("Undo: merged A3-B4") stays until you leave the page. Undo right after a merge is exact: every part goes back to the cell it came from, in the quantity it came with. If a part in the compartment has changed since (taken out, put in, counted), Undo is refused and says which part; nothing is half done.
- **Split.** Choose a merged compartment and the button reads "Split A3-B4" (the compartment's card on the box page has the same link). It brings back the cells that merge hid, with their own codes. A compartment that holds parts opens a sheet with one "Goes to" choice per part and Bindex's suggestion already chosen (where the part came from, or "as before" when it came from two cells and has not changed). A compartment merged before cells were hidden has nothing to bring back: its split makes new cells with new codes, and says so.
- **While a stock check is open on the box**, merging and splitting are refused, with a link to the check. "Edit" on the box page now opens only the panel for the name, notes, move and archive, and the map stays where it is; the panel has a link to the grid page, where the grid size (columns and rows) is now too.

### Gridfinity drawers

On a drawer, shelf or other place with no grid, use Add here, then Grid. The sheet takes the grid as **units** (42 mm each, whole or half: 9.5) or as the **inside size** in millimetres: it leaves 1 mm of clearance, rounds down to whole units and says what is left ("9 × 6 units: 378 × 252 mm of baseplate, 12 mm and 8 mm to spare."); a spare of 21 mm or more can be used as half a unit. The drawer page then shows a map of its bins, with free units dashed, "Front" under it and row 1 at the back.

- **Bins are added on "Arrange bins".** (The drawer page's button reads "Add bins" until the first bin is placed, then "Arrange bins".) Tap a free unit, then the opposite corner; the button says what will happen ("Add bin A1-A5", "Add 0.5×1 bin"). A bin is named "Bin 1", "Bin 2" and keeps its name, code and label wherever it goes: its position ("A1-A5") is shown beside the name, never as it. A bin has an optional height in Gridfinity units of 7 mm ("6U", 1 to 30), chosen in a field under the strip that starts at the last height used; each option also says the height with the stacking lip ("6U · 42 mm, 46 with lip"), so a bin measured with a ruler is not entered a unit too tall. The height never changes where a bin sits.
- **Move, swap, resize, lift out, put back, remove.** Tap a bin, then Move and the unit it goes to (a bin of the same size and shape on the target swaps places), Change size and two corners (empty bins in the way are removed, after asking), or Lift out (it stays in the drawer, off the grid, until you Put it back). Remove archives a bin: its label still opens it. Moving a bin moves no stock: it keeps what it holds and its code.
- **Every change is saved at once with Undo**, in its toast and in a line that stays on the page. An Undo is exact, or it is refused with a sentence that says why (the places it would go back to are taken now).
- **Half units.** A drawer's grid counts cells of 21 mm, so a bin may be 0.5 or 1.5 units wide or deep. The map splits only the units a half edge cuts, so every bin and every free half is at least a 44 px target; "Half units" in the header splits every unit while you place half bins. A half is named in words ("B2, right half"). Organiser boxes do not get half units.
- **Tools kept in the drawer itself** are listed under "Kept in Drawer 2 itself", each with "Put in a bin": tap the bin and the item moves there (one ledger move, with Undo).
- **A bin's own page** (its code opens it) shows where it sits in the drawer, what it holds, its height and its label; its Edit panel has a Height card that saves at once, and its Move takes it to another place (never into a bin: its spot on a grid is chosen on "Arrange bins"). A bin whose label was printed cannot be deleted while it sits in a place with a grid, only archived, so the printed code keeps opening it. A labelled bin moved to a plain place, or left in a drawer whose grid was removed, is a plain box again and can be deleted. The label is the 35 × 15 mm place label: the bin's name, its drawer's name and "BIN 1×5 6U", with a line under the preview that says where to stick it.

- **Moving a bin to another drawer.** In the move step "Move to another place…" opens the place picker. A plain place takes the bin off the grid. A drawer with a grid opens its map: tap a free unit to say where the bin goes (it keeps its size, name, code and stock), or leave it off the grid.
- **The rest of Bindex knows about bins.** The place picker opens a drawer's map as it does an organiser box's, so you move a tool into "Bin 4" with a tap on the map; bins are not listed one by one (search for the drawer, then tap the bin). The place tree says how many bins a drawer has ("12 bins · 3 items") and has no row for a bin. In Add a run the drawer is a place with a map: tap the bins in order, and a bin that already holds something asks first. A stock check of a drawer counts every bin on the drawer's own map, with "Drawer 2 / Bin 2" in the bar. Scanning a bin's label opens the bin's page. Claude's `list_locations` lists a bin with where it sits, its size and its height ("Bin 1 (bin at A1-A5, 1×5, 6U high)") and a drawer in units ("9 × 6 Gridfinity units"). In a table of parts by category a part in a bin is in its drawer ("Drawer 2 / Bin 1").

An owner who records no height and places no half bin sees every word, map and label without them: the only things that offer them are the "Half units" button, the height field (at "Not recorded") and the Height card in a bin's Edit panel. Organiser boxes are untouched: their map, page and merge page look and behave as they did before drawers had grids.

### Loose contents

Some places hold things nobody counts: a power bank, USB sticks, a card reader, a tin of hand cream. Every place but a compartment has a "Loose contents" card for them: Take photo, then Type a list (commas or new lines make several lines), or, with an Anthropic key, Read the photo. One photo of a whole drawer makes a list for the drawer; a photo of each bin makes a list for each bin, and a drawer's bin card takes it without leaving the drawer.

Read the photo sends that one photo, reduced in size, to the Anthropic API, and only when you press it: nothing is read by itself. Claude names the things it sees in plain words and is told never to copy text, numbers or names from cards, documents or screens. Its suggestions arrive ticked and unsaved: untick anything wrong or private, then Save list. Without a key, or when the key's account has no credit, the photo and a typed list work just the same.

Inventory search shows the places whose list matches above the items (a row "Drawer 2 / Bin 4" with "Power bank · 4 more" under it), and Claude's `search_parts` answers "where is my power bank?" the same way. Loose contents have no quantity, no low-stock warning and no line in a stock check. When something deserves its own label, tap its line and Make it an item: the by-hand form opens with the name and the place, and the line leaves the list when the item is saved.

<img src="docs/screenshots/loose-contents-phone.png" alt="A bin's page on a phone in the dark theme: a drawn photo of the bin and its list of five loose things" width="390">

### Storage boxes and bags

A storage box holds bags of mixed things, and each bag is a place of its own, with its label, photo and list. Add the box with Add place (Kind "Storage box"), then Add bags (on the empty box; on a box with bags, Add here, then Bags): up to 30 at once, numbered Bag 1, Bag 2 and on, each with a short description such as "USB cables" that prints on its label under the name. Print labels on the box's page sends the box's label and every bag's label in one press when the printer holds the roll of each size: the bags on 35 × 15 mm, and the box on 50 × 40 mm when that size is turned on in Settings, Labels (otherwise on 35 × 15 mm too). With one printer and both sizes, the sheet sends one size, keeps the other waiting with the steps to swap the roll, and sends it on the next press; a label is never sent to the wrong roll. Scan a bag to see its photo and list; Inventory search and Claude find a bag by a thing on its list. A bag here is a place; a part kept in its own bag, whose label states how many pieces it holds, is set on the part.

<img src="docs/screenshots/storage-box-phone.png" alt="Box 07's page on a phone in the dark theme: four bags, two with their drawn photos, and the Add here bar" width="390">

### Putting a delivery away

With the scanner in Put away, a packet's barcode opens a sheet for the item it belongs to: where it goes (the place's name in large letters, with its whole path and "Show on the map" for a compartment), how many are there now, a chip for each place the item lives in, how many came in (a pack or a bag by default, any number you type), the label line, and one button, Add 20 to Box 01 / B2. Only that button changes stock: a scan, the sheet opening and a reload add nothing. If the label line says a label is wanted, Print sends it to the printer's roll and nothing else does. After Add the sheet closes with a toast that has Undo, or stays with Done and Print while a label is still wanted.

To teach Bindex a packet, scan it in Put away. A barcode that nothing carries asks "Which item is this?": choose the item from the ones whose photos show the number, or search for it, or press "Scan its Bindex label" and scan the item's own label (a place's label lists the items kept there to choose from), and Bindex remembers the barcode with Undo. Next time the same packet opens the sheet, and Look up, Take out and Count find the item by it too. A barcode that two items carry asks "Which one came in?" every time and remembers no choice. An item's page lists its barcodes with where each came from, with Remove and "Add a barcode". An archived item is found by its Bindex label, not by a barcode.

<img src="docs/screenshots/put-away-phone.png" alt="The Put away sheet on a phone in the dark theme, over the scanner: a heat-set insert found by its barcode, Box 01 over B2 in large letters with its path and Show on the map, 132 in B2 now, a chip for the place and Another place, the amount 20 to add, the label line with a Print 1 label button, and the one button Add 20 to Box 01 / B2. The picture is drawn from sample data, with a made-up barcode" width="390">

## Configuration

Set these in `.env` (Compose reads it) or, for development, in `.env.local`. The file `.env.example` lists them with comments.

| Variable | What it does | Default |
|---|---|---|
| `POSTGRES_PASSWORD` | Password for the bundled PostgreSQL. Required by Compose. `openssl rand -hex 24` is the easy choice. A password of your own may use any characters except a single quote and a line break; put a password with anything but letters and digits in single quotes, as in `POSTGRES_PASSWORD='p@ss/w:rd#1'`. PostgreSQL reads it only when it first creates its volume, so choose it before the first start. | none |
| `BINDEX_PORT` | Host port the app is published on, or `address:port`. Behind a reverse proxy on the same machine, use `127.0.0.1:3060` so the proxy is the only way in. | `3060` |
| `TZ` | Time zone of the app container, for example `Europe/London`. | `UTC` |
| `BACKUP_KEEP` | How many database dumps and photo archives the `backup` profile keeps. | `14` |
| `TUNNEL_TOKEN` | Token for the `tunnel` profile (Cloudflare). Only needed with that profile. | none |
| `DATABASE_URL` | PostgreSQL connection URL. Required when you run the app outside Compose; Compose sets it for you, without the password, which it passes in `PGPASSWORD`. A password in the URL must have `@ : / # ? %` and spaces percent-encoded (as `%40 %3A %2F %23 %3F %25` and `%20`), or be left out of the URL and set in `PGPASSWORD`. Any PostgreSQL 14 or newer works. | none |
| `PUBLIC_BASE_URL` | Public origin of the app, without a trailing slash. It is encoded into label QR codes. A value saved in Settings > Label settings takes precedence. | none |
| `MEDIA_DIR` | Directory for uploaded photos. In the container it is the `/data/media` volume. | `/data/media` |
| `ANTHROPIC_API_KEY` | Turns on reading packaging photos, and Read the photo on a place's loose contents. Without it, adding from a photo works, the photo is kept with the item and you type the fields yourself; typing or pasting the bag's printed line into Find finds the store product and fills an empty name and size from it. A place's photo is kept and you type its list. | none |
| `BINDEX_VISION_MODEL` | The Claude model that reads the photo. Any model that accepts images and structured output works; a smaller one costs less per photo. | `claude-opus-5-5` |
| `LOG_LEVEL` | `debug`, `info`, `warn` or `error`. | `info` |
| `TRUSTED_PROXY_HOPS` | How many reverse proxies are in front of the app. It decides which entry of `X-Forwarded-For` is believed for sign-in throttling. `0` when the app is reached directly: the header is ignored. `1` only behind one proxy that appends to `X-Forwarded-For`, with the port bound to loopback (`BINDEX_PORT=127.0.0.1:3060`) so nothing reaches the app around the proxy; `2` for two proxies, and so on. | `0` |
| `BINDEX_SIGN_IN` | `always` keeps sign-in on whatever Settings > Account says. Set it on a server the internet can reach with nothing in front. Any other value stops Bindex working, with the reason in the log; no value turns sign-in off. | none |
| `BINDEX_ACCESS_TEAM_DOMAIN` | Your Cloudflare Access team domain (`example-team.cloudflareaccess.com`). With `BINDEX_ACCESS_AUD`, lets sign-in be turned off behind Access, with Bindex checking Access's token. Set both or neither. | none |
| `BINDEX_ACCESS_AUD` | The Audience (AUD) tag of the Access application in front of Bindex. | none |
| `DB_WAIT_SECONDS` | How long the migration runner waits for the database before it gives up. It applies to `npm run db:migrate`, to `node dist/migrate.cjs`, and to the `migrate` service in Compose, which passes it on. | `60` |
| `TEST_DATABASE_URL` | Runs the database tests on a real PostgreSQL instead of PGlite. Development only. | none |

## Pictures of parts

Bindex draws a small picture of a part when it can tell from the item's name, spec, material and kind that the part is a standard one, or when you have chosen one for it (see "Choosing a picture" below). It is a shaded 3D view like a CAD program's, lying on the diagonal, with the real thread, the hex socket and drawn edges. Each picture is **drawn by Bindex itself, on the server, from the dimensions the standards publish** (head diameter and height, socket size, thread pitch, across-flats, thickness) or, where no standard exists, from catalogue tables or the size in the name. **No supplier's CAD file or picture is used, fetched or referred to**, and nothing is sent anywhere. A picture is drawn the first time it is asked for and kept in the media volume; it follows the system's light or dark setting.

**A part Bindex cannot recognise gets no picture**, not a guess and not a stand-in, unless you choose one. It is drawn only when every word of the name is understood, so "Flange Nut", "Spring Washer", "Grub Screw", a hex head bolt, a tool, tape, a spring or a bearing have none. A standard's number in the name ("DIN 985", "ISO 4017") counts only when it is the one the picture follows for that type, and a part with a thread outside the list below has none either.

| Type | Code in the engine | Drawn from |
|---|---|---|
| Button head cap screw (BHCS) | `bhcs` | ISO 7380-1 |
| Socket head cap screw (SHCS) | `shcs` | ISO 4762 |
| Countersunk (flat head) cap screw | `fhcs` | ISO 10642 |
| Hex nut | `nut` | ISO 4032 |
| Plain washer | `washer` | ISO 7089 |
| Heat-set insert ("Heat-Insert Nut", "threaded insert") | `insert` | typical sizes; no standard exists |
| Nylon-insert lock nut ("Nyloc Nut M3", "Self Locking Nut M3") | `nylocnut` | DIN 985 (width across flats and total height, M3 to M10); the collar and the nylon ring are drawn in proportion |
| Square nut | `squarenut` | DIN 562 (width), DIN 557 (height from M5; M2 to M4 are estimates) |
| Flat washer named with its own outside diameter and thickness ("M3×6×0.5") | `washerdim` | ISO 7089 (the hole); the size is the name's |
| Dowel pin ("D3 Dowel Pin 3×16") | `dowel` | ISO 2338 |
| Round magnet ("Round Magnet 10×3", neodymium) | `magnet` | no standard exists; the size is the name's (2 to 50 mm across, up to 20 mm thick) |
| Smooth ball spring plunger (2×3, 3×4, 4×5, 5×6) | `plunger` | catalogue tables; no standard exists; estimates |
| Self-tapping screw for plastics with a button head ("BHCS Self Tapping Screw BT3×8", "Domed Self Tapping Screw BT3×8", or "Self Tapping Screw BT3×8", whose name does not say the head) | `btbhcs` | catalogue tables; no standard exists; estimates |
| Self-tapping screw for plastics with a low socket cap head ("SHCS Self Tapping Screw BT3×8") | `btshcs` | catalogue tables; no standard exists; estimates |

A dowel pin, a magnet, a plunger and a self-tapping screw are drawn only when the name and size say exactly which one they are, and a dowel pin only when a metal is named (a bare "Dowel Pins" is most often wood). A "Self Tapping Screw" whose name does not say the head is drawn with a button head and a hex socket: write "SHCS Self Tapping Screw" for a low socket cap head, and "Black" as the material if it is black. A name that speaks of a cap or a head without saying which ("Cap Self Tapping Screw"), or that names another head (pan, countersunk, a hex head), gets no picture. A "Self Locking Nut" is drawn as a nylon-insert nut, its ring in natural nylon, unless its name says "metal" or its material says "all metal": an all-metal lock nut gets none.

Thread sizes: M2, M2.5, M3, M4, M5, M6, M8 and M10. The length of a screw comes from its spec ("M3×8" is 8 mm; a screw with no length is drawn three diameters long) and an insert's outside diameter and length from "M3×5×4". For the screws, nuts, washers and inserts, "Black" in the material (black oxide, black zinc) gives the dark finish, "brass" gives brass, and any other metal or none gives plain steel. The newer types have their own sizes and finishes: a dowel pin is 2, 2.5, 3, 4, 5, 6, 8 or 10 mm across and is drawn only when a metal is named; a magnet and a plunger are always steel; a self-tapping screw is BT2, BT2.5 or BT3 and steel or black; a nylon-insert nut is M3 to M10, steel, black or brass, with the same ivory ring. Pictures show in Inventory (a phone row, the desktop table and its panel), in a box's compartments and their list, on the part's page, in the scan result and in a stock check, and the add and edit forms show the one being typed. The labels do not change. How it is decided, drawn, kept and served is in [docs/architecture.md](docs/architecture.md#pictures-of-parts).

**Choosing a picture.** Adding a part by hand, editing one or checking a part added from a photo, the form shows the picture Bindex will draw as you type, or says why it draws none: the spec, the material or the name. When a slip in the spec is the reason (a dash or a space where the × belongs, a decimal comma, a point typed for a × in a size that cannot be read any other way), it offers the corrected spec under "Did you mean", and one tap puts it in the Spec field, so the spec that is saved, searched and printed is the corrected one; when the slip can be read two ways (`M2×4.3.2`), it offers both. It never changes a digit, the thread or the order of the sizes, never splits a number like 4.6 that may be a size on its own, and offers nothing when it cannot tell; then Choose picture opens with the nearest picture marked when Bindex can tell what kind of part the name is. **Choose picture** lets you pick any of the pictures above, with its sizes and finish, for a part Bindex does not recognise or draws wrongly, and **Show no picture** hides a picture that is wrong; the choice is kept with the part and shown wherever its picture is shown, and **Let Bindex decide** goes back. A tool never has a picture. Nothing is fetched: a chosen picture is drawn by Bindex like any other.

## Labels and the printer

A label is 35 x 15 mm. On the left is a QR code. On the right are the spec in large letters, the name and the material. A bagged part adds its quantity to the last line, for example `BRASS  20 PCS`.

**A quantity appears only for a part kept in a bag.** A bag holds a pack, so "20 pcs" stays true. A part loose in a compartment changes every time you take one out, so a number printed on it would soon be wrong. You set the bag quantity on the item or when you add it.

**The QR code carries the public address of the app**, for example `HTTPS://BINDEX.EXAMPLE.COM/I/7K2Q9X`. The address is on the paper. Changing it later does not change labels already stuck on boxes. Settle it before you print many labels.

**Stored formats.** The ZD420d can keep label layouts in its flash memory. Bindex installs seven (part, box and tool layouts in a few text sizes), and three more for the 50 × 40 mm label only when you print one, so a print job is only the text and the QR address, and the layout lives in one place. Settings > Printer installs and verifies them, and a print installs any that are missing. If the printer will not say what it holds, Bindex sends the whole label instead.

**Where a label is printed from.** An item's page prints its own label. On an organiser box, each compartment's card has a Print label button under every part in it, which opens the part's label (a tool's label for a tool): label each compartment with the part that is in it. Print box label prints the box's label, and any other place has Print place label (on a phone the button reads Print).

**Two label sizes.** A second label, 50 × 40 mm, is for bottles, cupboards, drawers and anything with room: its top line is always the name, with a larger QR code and the short code in letters. It is off until you turn on **Print 50 × 40 mm labels too** in Settings > Label settings. Then every label popup has two buttons, **Print 35 × 15 mm** and **Print 50 × 40 mm**, always in that order. Bindex does not read which roll is in the printer: you tell it, in Settings > Printer ("Roll in this printer") or from the popup when it refuses a label, and it never sends a label to a roll it was told does not fit. After a label is sent a green notice says so ("Label sent to ZD420-203dpi."), and the popup closes after 3 seconds unless you press **Keep open**. **After printing** in Settings > Label settings chooses between closing the popup and keeping it open. No 50 × 40 mm label has been printed on a real printer yet: [docs/printing.md](docs/printing.md) lists what to look at on the first one.

**Browser printing** is the fallback: "Print in browser" opens the label at its true size, to print on any printer that can print a 35 x 15 mm label.

Labels use plain upper-case letters until the printer's character test shows that it can print `×`, `°` and `Ø`, so `M3×5×4` prints as `M3x5x4` by default.

[docs/printing.md](docs/printing.md) has the printer set-up from the box to the first label, what each button sends, troubleshooting, and a hardware validation checklist.

## Categories and tables of sizes

An item's category is the one typed in its Category field. When the field is empty, Bindex reads one from the item's name and size each time it shows the item, and saves nothing. So renaming an item re-reads it, typing a category replaces the reading, and clearing the field brings the reading back.

Bindex reads eleven categories:

- Machine screws
- Nuts
- Washers
- Inserts
- Lever connectors
- Ferrules
- Crimp terminals
- Self-tapping screws
- Dowel pins
- Magnets
- Spring plungers

It reads a part only when every word of its name is one it knows for that kind, so a part it is not sure of is left alone and has no category until you type one. Tools are never read.

On Inventory, a row of category chips sits under the tabs: "All categories", the built-in ones, the ones you typed, and "No category". The counts follow the search, the tab and the size. Choose one and each kind in it is shown as a table: screws by head type and length, lever connectors by the number of ways, ferrules by mm² and single or twin, crimp terminals by type, size and colour, dowel pins by length and diameter, magnets by diameter and thickness, spring plungers by size, and self-tapping screws by length and head (a screw whose name does not say the head is a button head; one whose name speaks of a cap or a head without saying which sits in an "Unnamed" column, with a line that says to add BHCS or SHCS to its name). A nut called self-locking is a nyloc nut, unless its name says metal. A cell shows how many you have and where they are, and is a link to the item. Anything Bindex cannot read the size of stays an ordinary row, listed under "Also in" the category.

- Search finds only what is typed: a category that Bindex reads is not a search word.
- Nothing is stored. Nothing is changed in an item, in the export, on a label or in the REST API and MCP.
- A dash "–" in a table means no item in that table is that variant. Bindex reads a size such as "M3×12" and, after it, the standard number that the name's head or style lists ("DIN912", "DIN 912", "ISO4762" or "ISO 4762" for a socket cap screw) and one strength or steel grade ("A2", "A4", "A2-70", "A4-80", "8.8", "10.9" or "12.9"), so "M3×12 DIN912" and "M3×12 A2" are M3×12. A grade written with a point straight after the thread of a nut or washer ("M4 8.8") is not read. Any other text after the size (a standard of another head, two standards, a half thread, a second length, a finish) leaves the size unread, and an item whose size Bindex could not read is not in a cell: it is listed under "Also in" the category, so a dash can sit beside an item you have. A dot "·" means two things, and the line under the table says which. With no search and no Low or Out tab, it means you have that variant under another typed category. With a search or the Low or Out tab, every empty cell is a dot and it means none among these results: it does not say whether you have the variant elsewhere.

### Adding a run

A run adds several sizes of one kind at once. It offers the first seven categories above; it does not offer self-tapping screws, dowel pins, magnets or spring plungers. On a box's page use Add here, then Run of sizes (or, on a phone, the + on Inventory and "A run of sizes"), choose the kind, tick the sizes, tap the compartments in order and check. Each size becomes its own item, with its own count, place and label. Bindex gives the new items the names you already use for that kind where it can, and every new item is checked to be read back as the size you ticked. Pressing Add twice adds nothing twice: an item that is already there (the same kind, name, size and material, where two names or materials are the same when they differ only by capitals, or by extra spaces between or around the words) is never made again. A new item starts at 0, which means it lives in that compartment, empty, and shows as Out, unless you type how many you have. Labels print from each item's page, never by themselves from a run. One thing a run cannot catch: something put in the same compartment another way (the item form or "Put something here") while Add is being pressed. The compartment then holds both. If the box is archived while you check, the run keeps it as it was and Add waits: press "Choose again" (or Back). Step 3 then shows "No place yet": choose another place or keep that, and press Check. The archived box is not offered again until you reload the page.

## Using it on an iPhone

Open Bindex in Safari, press Share, then Add to Home Screen. It then opens full screen like an app.

**Live camera scanning needs HTTPS.** A browser gives camera access only to a secure page, and Bindex itself speaks plain HTTP. Without HTTPS, everything else still works, and so does scanning:

- Scan a label with the iPhone's own Camera app. The QR code is a link, and it opens the item.
- In Bindex's Scan tab, take a photo of the label, or type the six-character code. If the photo shows several different labels, Bindex lists them (with the part's name, or how many parts match a barcode that several parts carry) and you choose; it never guesses which one you meant. If the code reader cannot be loaded, the screen says so and asks you to type the code printed on the label, or to try again.

The live scanner also needs iOS 16 or later, because its decoder is WebAssembly that the page's security policy has to allow. On an older Safari, type the code or take a photo. With HTTPS the live scanner draws an outline on every code on the screen (a label cut off by the screen's edge is not read); hold one label still in the square to have it taken by itself, or tap the outline of the one you want. When you come back to the tab, a label the camera reads in the square in its first 1.5 seconds back counts as already seen, so tap it to take it.

To get HTTPS at home:

- the **Cloudflare tunnel profile** in `docker-compose.yml`, which gives a public HTTPS address (set its four `.env` values first, then `docker compose --profile tunnel up -d`; the order matters, see [the tunnel steps](docs/deployment.md#the-tunnel-profile));
- a **reverse proxy with a certificate** (Caddy is the shortest to set up) in front of port 3060;
- a **tailnet**: Tailscale can serve the app over HTTPS inside your private network.

Details and a Caddy example are in [docs/deployment.md](docs/deployment.md#public-address-and-https).

## Claude

Bindex has an MCP server at `/mcp`, so Claude can look things up and, when you ask, change them.

1. In Bindex open Settings > API & MCP and create a token. Name it, and give it the scopes it needs: `read` to look things up, `write` to also record usage and add items, `print` to print labels. Start with `read`. Copy the token; it is shown once.
2. **Claude Code:**

   ```sh
   claude mcp add --transport http bindex https://bindex.example.com/mcp \
     --header "Authorization: Bearer <token>"
   ```

3. **Claude Desktop** reaches it through the `mcp-remote` bridge (needs Node.js). Add this to `claude_desktop_config.json` and restart:

   ```json
   {
     "mcpServers": {
       "bindex": {
         "command": "npx",
         "args": [
           "mcp-remote",
           "https://bindex.example.com/mcp",
           "--header",
           "Authorization:${BINDEX_AUTH}"
         ],
         "env": {
           "BINDEX_AUTH": "Bearer <token>"
         }
       }
     }
   }
   ```

Use your own address in place of `https://bindex.example.com`. On a plain `http://` address in your home network, see [docs/mcp.md](docs/mcp.md).

**Behind a sign-in proxy** (Cloudflare Access with Cloudflare Tunnel, say), the proxy answers Claude with its own HTML sign-in page, and the client reports "Unexpected content type: text/html". Either give `/mcp` its own Access application with a Bypass policy, so the commands above work unchanged and the Bindex token is the only gate on that path, or keep the proxy and send an Access service token's `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers beside the Bindex token. Do not turn on Cloudflare's "Managed OAuth" for Bindex. These steps follow Cloudflare's documentation as it stood in November 2026. The project has not run them against a Cloudflare account. The steps and the commands are in [docs/mcp.md](docs/mcp.md#behind-a-sign-in-proxy).

What Claude can do with it:

| Tool | What it does | Scope |
|---|---|---|
| `search_parts` | Find parts and tools by words, size, short code, product code or a remembered barcode, and places whose loose contents match | `read` |
| `get_item` | One item in full: places, quantities, supplier links, recent movements | `read` |
| `list_locations` | Browse the tree of rooms, cabinets, drawers (a Gridfinity drawer with its bins, each with where it sits, its size and its height), boxes, and storage boxes with their bags | `read` |
| `get_location_contents` | What is in one place, and its loose contents | `read` |
| `check_availability` | Check a whole parts list against stock and say what to reorder | `read` |
| `low_stock` | Items at or below their minimum in force (their own, or the default minimum) | `read` |
| `reorder_list` | What to buy, with store link, pack size and packs to order | `read` |
| `adjust_stock` | Record usage, a delivery or a correction | `write` |
| `move_stock` | Move a quantity between places | `write` |
| `add_item` | Create a part or tool | `write` |
| `print_label` | Print a label for an item or a place | `print` |

Ask it things like "I need eight M3 x 8 screws and four M3 heat-set inserts. Do I have them, and what should I order?"

**Claude on the web and in the phone app is not supported.** Those clients connect from Anthropic's cloud, so Bindex would have to be on the public internet over HTTPS, with OAuth sign-in. OAuth is not built. Use Claude Code or Claude Desktop on a computer that can reach Bindex.

More: [docs/mcp.md](docs/mcp.md) for the MCP endpoint and [docs/api.md](docs/api.md) for the REST API.

## Backups and updating

Start the backup service with `docker compose --profile backup up -d`. It writes a database dump and a photo archive to `./backups` at start and every night at 02:00 UTC, and keeps the newest 14 of each (`BACKUP_KEEP`, `scripts/backup.sh`). The files are private to their owner (mode 600), because the dump holds password hashes; each run also sets mode 600 on the files already in the folder. Copy that folder to another machine: a backup on the same disk is not a backup of the disk.

To restore, stop the app, restore the dump with `pg_restore`, unpack the photo archive into the media volume and start the stack again. The steps are in [docs/deployment.md](docs/deployment.md#restoring).

To update:

```sh
git pull
docker compose up -d
```

The `app` service says `pull_policy: build`, so `up` always builds the image from the code you pulled (answered from the cache when nothing changed) and never pulls `bindex:latest` from a registry. The `migrate` service then applies any new database migrations before the new app starts, and its log (`docker compose logs migrate`) says `applied N migration(s)` or `nothing to apply: the database is up to date`. Take a backup first, because migrations only go forward. In Portainer, "Pull and redeploy" should do the same, but nobody has tried it yet; see [Deploying with Portainer](docs/deployment.md#deploying-with-portainer).

## Security

- One owner account. Passwords are hashed with argon2id; session and API tokens are random and only their hashes are stored.
- Sign in is rate limited (per user name, and per address behind a correctly configured proxy), and the first account needs a setup code from the server log, so nobody else on the network can claim a fresh instance.
- API tokens have scopes (`read`, `write`, `print`, `admin`) and work only for the API and MCP, never the web pages.
- Sign-in can be turned off in Settings > Account: behind Cloudflare Access, where Bindex checks Access's signed token itself (set `BINDEX_ACCESS_TEAM_DOMAIN` and `BINDEX_ACCESS_AUD`), or on a home network where you trust every device, where anything that can reach Bindex gets in. Whoever gets in, or any script that gets in the same way, can use it and the read, write and print parts of the API. Claude (MCP) and the API's settings, printer and token endpoints keep needing a token. See [SECURITY.md](SECURITY.md#when-sign-in-is-off) and [Sign-in off](docs/deployment.md#sign-in-off).
- Bindex speaks plain HTTP. Put HTTPS in front of it before using it beyond a trusted network.
- A production build sends a Content-Security-Policy that limits where a page may load files from, and where it may connect, to the app itself ([SECURITY.md](SECURITY.md#content-security-policy)).
- It sends nothing out unless you ask: photos to the Anthropic API when you set a key (packaging photos when you add an item from them, and a place's photo only when you press Read the photo), and page requests to the store when you add or look up a store link (what you type is matched against a copy of the store's product list, never sent to the store).

The model, and what is not protected against, are in [SECURITY.md](SECURITY.md). Report a vulnerability privately, as described there.

## Development

You need Node.js 26 or newer and npm. Running the app needs a PostgreSQL 14 or newer server; the tests do not.

```sh
npm ci
cp .env.example .env.local     # set DATABASE_URL and MEDIA_DIR=./.data/media
createdb bindex                # or any empty database that DATABASE_URL points at
npm run db:migrate
npm run dev
```

The dev server is on <http://localhost:3000>.

| Script | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build`, `npm run start` | Production build and server. The build needs no database. |
| `npm run check` | Biome, the type check and the unit tests. Must pass before a change is done. |
| `npm run lint`, `npm run format` | Biome check, and format |
| `npm run typecheck` | `next typegen` then `tsc --noEmit` |
| `npm test` | The unit tests (Vitest) |
| `npm run db:migrate` | Apply the migrations to `DATABASE_URL` |
| `npm run db:generate` | Generate a migration from `src/server/db/schema.ts`. See CONTRIBUTING for who may. |
| `npm run build:scripts` | Bundle the migration runner and the admin CLI into `dist/` |
| `npm run e2e` | The end-to-end suite |

**Unit tests** run on an in-memory PostgreSQL (PGlite) by default. With `TEST_DATABASE_URL` set, for example `postgres://bindex@127.0.0.1:5432/bindex_test`, the database tests run on that real server instead. CI runs them both ways; do the same when you change SQL.

**The pixel guard** checks that no picture of a part changes unless `PICTURE_VERSION` is raised with it. It is not an npm script: `sh scripts/check-pictures.sh <base commit>` draws a fixed set of sample pictures (2092, covering all fourteen built-in types) from the base and from your tree and compares the pixels and the stored files; GitHub runs it when the picture engine changes (`.github/workflows/pictures.yml`). See [docs/architecture.md](docs/architecture.md#the-pixel-guard-no-picture-changes-by-accident).

**End-to-end tests** drive the production build in Google Chrome, at phone and desktop sizes, against a real PostgreSQL and a simulated Zebra printer:

```sh
npm run build
E2E_DATABASE_URL=postgres://bindex@127.0.0.1:5432/bindex_e2e npm run e2e
```

The database is wiped on every run, so its name must end in `_e2e`.

GitHub runs the suite in three parts at the same time, each on its own database. To run one part by hand, add `-- --shard=2/3` (or `1/3`, `3/3`) to the command. A part takes whole spec files, and which files go to which part changes as tests are added, so every spec file must pass when it is run alone on an empty database.

The source tree, briefly:

```
src/app/          pages, server actions and route handlers (REST under api/v1, MCP under mcp)
src/components/   UI components; ui/ is the design system
src/server/       services, printing, auth, MCP tools: the only code that touches the database
src/lib/          code shared with the browser: label layout, spec handling, short codes
drizzle/          SQL migrations
scripts/          migration runner, admin CLI, backup script
design/           tokens, screens, label spec and brand files
e2e/ test/        end-to-end suite; shared test helpers
docs/             guides
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending a change and [docs/architecture.md](docs/architecture.md) for how it is put together. The admin command-line tool (reset a password, run the clean-up, load demo data) is in [docs/cli.md](docs/cli.md).

## Status

Bindex is at version 0.1.0 and has been built and tested by its author on a development machine, in Docker and on one real printer. What has and has not been verified or built:

- **The printing has had a first run on a real printer, not the full checklist.** The ZPL is tested against a simulated Zebra printer, and the ZPL for every label kind (the stored format and the recall of it), the test label and the character test (the 35 × 15 mm ones) was rendered with an independent ZPL renderer, with every QR code decoded. On 28 November 2026 a ZD420 (203 dpi, firmware V84.20.22Z) on the network was set up from Settings > Printer: Bindex read its model and status, installed the seven stored formats and read them back, and sent part, tool and place labels as recalls of those formats. Nobody has gone through the checklist in [docs/printing.md](docs/printing.md) step by step yet (the position on the label, whether the QR code needs a vertical nudge, which special characters the font can print), so treat the first labels on your own printer as a test. A ZD420d without the Ethernet or Wi-Fi option has USB only and cannot be reached by Bindex; print from the browser through the computer's Zebra driver instead.
- **Reading packaging photos needs an Anthropic API key and has not been run against the live service.** It is tested with a stand-in, and so is the rule that the name keeps the bag's own words. Matching a product to the store has been run against the live Bambu Lab store with a real bag (AB012) and a sample of other products. Over the checks of 27 November 2026, 117 look-ups of 31 products matched 77 to the right variant and none to a wrong one. The rest asked the owner to choose from a list or found nothing. On 28 November 2026 a second real bag (AA175, M4x10 BHCS Machine Screw) was found by its code, by the code as its Model line prints it, and by its name. The store can change its pages at any time; [CONTRIBUTING.md](CONTRIBUTING.md#the-live-store-test) says how to re-run the check.
- **iPhone Safari has not been tested.** The phone layout and behaviour were checked in desktop Chrome's phone emulation, and Back and the browser's back, and the Take out sheet that asks how many (its phone flow), were also checked in Playwright's WebKit build on macOS (the engine of Safari 27.2) at a phone's size with touch; nothing was checked on an iPhone, in iOS's swipe or in its back-forward cache. The scanner was checked in Chrome with video files played as the camera, at a phone-sized and a desktop-sized window: labels held still, slid across the square, taken in a row, away for 4 or 5 seconds, hidden by glare for up to 2.5 seconds, with a slow, a lost and a refused answer, an open sheet, a hidden tab, and a decoder slowed to a reading about every 0.9 seconds. What is held after coming back to a hidden tab was also run in Chrome with the first pictures after the return blacked out, and in simulations; no end-to-end test covers it. It is untested on a real camera: how still a hand holds a phone, and how small a label can be and still be read from the part of an iPhone's 1080 x 1920 picture that the screen shows (up to 921,600 pixels of it are read), are only measured on synthetic pictures. A reading of that frame takes about 8 ms on an Apple M4 Pro, which is not a phone, twice what the smaller frame used before took; how that feels on an older iPhone is untested. The mapping for the portrait picture a real phone gives is covered by unit tests only.
- **Docker and CI have run.** On 28 November 2026 the image was built and the Compose stack run on Docker Desktop (linux/arm64): the first start and the setup code, sign-in, the admin tool, a photo upload with barcode reading, backups with rotation and a restore by the steps in [docs/deployment.md](docs/deployment.md), printing to a stand-in printer across the network, the REST API and the MCP endpoint. The same day the first push's CI run passed all four jobs: lint, type check, tests and the production build; the end-to-end suite; the Docker image and Compose smoke test (on linux/amd64); and the secret scan. Not tried: a Linux host (what the documents say about who owns the backup files there is reasoned, not observed), the `tunnel` profile, and the `backup` and `tunnel` profiles in Portainer. The Portainer steps in [docs/deployment.md](docs/deployment.md#deploying-with-portainer) rest on Portainer's own form text and on error messages seen when deploying, not on a full run here.
- **Turning sign-in off has not been run through a real Cloudflare tunnel.** The switch, the address list and the home-network kind were run in a production build on a development machine with the end-to-end suite. The check of Cloudflare Access's token (RS256, issuer, audience, times, the team's keys) follows Cloudflare's documentation "Validate JWTs" (updated 17 November 2026) and is tested with keys the tests generate and a stand-in for the key address. It has not been run against a Cloudflare account, a real Access token or a real tunnel, nor on a real iPhone, and it has not been observed which `Host` and `X-Forwarded-Host` values the tunnel sends to Bindex.
- **The pictures of parts are for recognising a part, not for engineering, and were checked in Chrome only.** The dimensions are those of the standards named above, as published tables give them; the thread is drawn coarser at small sizes so that it still reads, and tolerances, run-outs and fillets are left out. The ISO 7380-1 rows for M2 and M2.5 (the standard starts at M3), the M10 heat-set insert, the square nut's height for M2 to M4, the plunger and the self-tapping screw (no standard gives their sizes: the heads, the pitch and the ball of the plunger are guesses) are proportional estimates, marked in the code, and the heat-set insert sizes come from one published table. A self-tapping screw and a metric screw look alike at 40 px at 1x and differ only at larger sizes. The pictures were looked at in desktop Chrome, in light and dark and at phone and desktop widths; Safari, an iPhone and Firefox have not been tried. A very long, thin screw (an M2 x 100, say) is drawn as a hairline whose head and thread cannot be read at small sizes, and an insert written length first (`M3×5.7×4.6`) is read as thread, outside diameter, length. Drawing is done on the server's one thread, so a small server takes longer for each new picture than the few milliseconds to 250 ms measured on a fast laptop.
- **One owner account, no multiple users.**
- **No OAuth,** so Claude on the web and in the phone app cannot connect.

## Licence

[MIT](LICENSE). The bundled fonts, Archivo and Martian Mono, are under the SIL Open Font License; see `src/app/fonts/`. The icons in `design/icons/` come from Lucide and are under the ISC licence, with some derived from Feather under the MIT licence; the notices are in [design/icons/LICENSE-lucide.txt](design/icons/LICENSE-lucide.txt). The scanner's `public/wasm/zxing_reader.wasm` is the reader build of zxing-wasm (MIT, Ze-Zheng Wu) built from zxing-cpp (Apache-2.0); the notices are in [public/wasm/LICENSE](public/wasm/LICENSE).
