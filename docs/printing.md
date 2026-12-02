# Printing labels on a Zebra ZD420d

Bindex prints a 35 x 15 mm label for an item or a place on a Zebra ZD420d (and, if you turn it on, a 50 × 40 mm label too, see [Two label sizes](#two-label-sizes)), over the network, and can print the same label from a browser when no printer is available. This page takes the printer from the box to the first label, explains what Bindex sends, and ends with a checklist for the first time it meets real hardware.

**Status.** The ZPL has been tested against a simulated printer (`test/helpers/fake-zebra.ts`). The ZPL for all three label templates (the stored format and the recall of it), the test label and the character test (the 35 × 15 mm ones) was also rendered with an independent ZPL renderer, and every QR code in the renders decoded. That shows the commands are valid ZPL, that the layout fits the label and that the QR codes carry the right address. It does not show how a real ZD420d behaves: its firmware, its fonts, how it recalls a stored format that holds a QR code, or how the print looks on your label stock. A first run on a real printer has happened, and no more than that: on 28 November 2026 a ZD420 (203 dpi, firmware V84.20.22Z) was set up from Settings > Printer, Bindex read its model and status, installed the seven stored formats and read them back, and sent part, tool and place labels as recalls of those formats. Nobody has gone through the checklist below on it step by step. Several details are still marked unverified in the code. The [hardware validation checklist](#hardware-validation-checklist) is how to close that gap. Until it has been done on your printer, treat the first labels as a test.

**The 50 × 40 mm label has not been printed on a real printer.** The tests and the renders cover it as they cover the small one; [Two label sizes](#two-label-sizes) lists what is still unproven.

**Network option.** A ZD420d without the Ethernet or Wi-Fi option has USB only, and Bindex cannot reach it on port 9100. See [Set up the printer](#set-up-the-printer) for the two ways forward.

- [What a label carries](#what-a-label-carries)
- [Set up the printer](#set-up-the-printer)
- [What Bindex sends](#what-bindex-sends)
- [Stored formats](#stored-formats)
- [Two label sizes](#two-label-sizes)
- [A storage box and its bags](#a-storage-box-and-its-bags)
- [The control panel, button by button](#the-control-panel-button-by-button)
- [Characters and the glyph test](#characters-and-the-glyph-test)
- [Printing from the browser](#printing-from-the-browser)
- [When the printer is off](#when-the-printer-is-off)
- [Troubleshooting](#troubleshooting)
- [Hardware validation checklist](#hardware-validation-checklist)

## What a label carries

Every label is 35 x 15 mm, which is 280 x 120 dots at 8 dots/mm (203 dpi). (The optional 50 × 40 mm label has its own layout: see [Two label sizes](#two-label-sizes).) A 300 dpi printer (12 dots/mm) is supported too; the layout is scaled.

| Part of the label | What it holds |
|---|---|
| QR code, left | The public address of the app followed by `/I/<code>`, in upper case. Scanning it opens the item or the place. |
| Text column, right | Three lines, described below. |
| Mark, bottom right | The Bindex mark, 3 mm square. |

The three text lines, all upper case:

| Label | Line 1 (large) | Line 2 | Line 3 |
|---|---|---|---|
| Part | Spec, for example `M3×5×4`. A part with no spec shows its name here. | Name | Material, then the quantity for a bagged part: `BRASS  20 PCS` |
| Place | Name, for example `BOX 03` | The tail of its path, for example `OFFICE / SHELF A` | What it is: `ORGANISER 6×4` for a box (columns × rows), `GRID 9×6` for a drawer, shelf or other place with a Gridfinity grid (units across × front to back, `GRID 9.5×6` with a half unit), `BIN 1×5 6U` for a bin (its size, then its height when one is recorded), or `CABINET`, `DRAWER`, `SHELF` and so on. A bin's third line holds 13 characters: when `BIN <size> <height>` is longer, `BIN ` is left out, and then the height. The 50 × 40 mm label prints the whole text. A `×` prints as `x` unless the printer is set to print `×`, as every size on a label does |
| Tool | Name, wrapped over two lines at a word boundary | (second half of the name) | The spec, else the brand, else the category (the spec tells two calipers or wrenches apart) |

A storage box's or a bag's 35 x 15 mm label prints its description (the first line of its notes) on the second line and leaves the third empty: `BAG 1` / `USB CABLES`. With no description it prints like any place: its path and `STORAGE BOX` or `BAG`. Every other place's label is unchanged.

**A quantity appears only on a bagged part.** A part kept in a bag is bought and stored as a pack, so the label can honestly say "20 pcs". A part kept loose in a compartment changes quantity every time you take one out, so a number printed on its label would soon be wrong. The label states a quantity only when the item has a bag quantity set (the toggle "In a bag: print quantity on label" on the item and in the add flow). The bag quantity is its own value, not the stock level.

The first line is the only one that changes size. It has three size steps (tiers A, B and C), and Bindex takes the largest that fits. ZPL does not shrink text to fit, so the fitting happens in Bindex. A line that is still too long is cut and ends in `..`. The exception is a part's name that does not fit the second line: when the part has no material and no bag quantity, the name continues on the third line at a word boundary (`M3x8`, `SOCKET HEAD CAP`, `SCREW`), as a tool's name does. A part with no size has its name on the first line only, which holds 13 characters: a longer name is cut with `..` and the preview says so. `BHCS MACHINE SCREW` is 18 characters, so on a new printer it fits the second line and does not continue. A name that fits prints exactly as it always did. The label preview on the item page shows the result and warns when a line was shortened.

The QR code is a version 2 symbol, 25 x 25 modules, at 3 dots per module: 75 dots, 9.4 mm square, with a quiet zone of at least four modules around it. Upper case lets the address use QR's alphanumeric mode, which is what keeps the symbol at version 2. A long address can push it to version 3, which Bindex prints at a smaller module size and warns about. Use a short public address.

**Where each label is printed from.** The item page has a Label card with the preview and Print label. On an organiser box, select a compartment: its card has Print label under each item in it, which opens the same label block in a sheet (titled "Part label" or "Tool label"), so a compartment can be labelled with the part that is in it. The box's own label, the Place label above, is printed with **Print box label** on the box page, and any other place has **Print place label**. On a phone these read Print, at the foot of the page beside Check and Edit. Nothing about the layouts or the stored formats differs between these: only the button you press decides which label is sent.

**The address is printed on the paper.** Labels already stuck on boxes keep the address they were printed with. Settle the public address (Settings > Label settings) before printing in bulk. See [deployment](deployment.md#public-address-and-https).

## Set up the printer

1. **Check the model.** Bindex is written for the ZD420d: direct thermal, so labels need no ribbon. The printer needs a network connection. Depending on the variant that is the optional Ethernet module or built-in Wi-Fi. A ZD420d without that option has USB only, so Bindex cannot reach it on port 9100. You have two ways forward. Either fit Zebra's Ethernet connectivity module (or buy the network variant), or connect the printer by USB to a computer that has Zebra's driver and use [Print in browser](#printing-from-the-browser) at 35 x 15 mm with no scaling (checklist step 22). A print server on the network that forwards raw data to the printer also works.
2. **Load 35 x 15 mm direct thermal labels** and close the cover. The ZD420d has a movable media sensor. Position it under the gap between labels, not under the label itself. Zebra's user guide for the ZD420 explains the sensor and how to load a roll.
3. **Connect it to your network** as Zebra's guide describes, and find its address.
4. **Give it a fixed address.** Bindex stores the printer's address, so the address must not change. Either reserve an address for the printer in your router (a DHCP reservation, the simplest option) or set a static address in the printer's own network settings. Use an address outside your router's DHCP range if you set it in the printer.
5. **Port 9100.** Zebra printers take raw ZPL on TCP port 9100 by default. Nothing needs enabling. Bindex opens a connection to that port for every action and closes it again. The Bindex server must be able to reach the printer, so they must be on the same network or routed to each other. A firewall between them must allow outbound TCP to the printer's port 9100. If Bindex runs in Docker, the printer needs no extra Docker setting: a container reaches other devices on your home network like any program on the computer that runs Docker.
6. **In Bindex,** open Settings > Printer. With no printer set up the page shows the add form: enter a name, the address (an IP address such as `192.0.2.10` or a host name such as `printer.example`, without `http://` and without the port) and the port (9100). Press **Add printer**, then **Test connection**. A successful test says "Connected to ...", shows the printer's model, and sets the resolution (203 or 300 dpi) from what the printer reports.

   **When Bindex runs in Docker,** enter the printer's own address on your home network, the fixed address from step 4 (the one reserved in the router), such as `192.0.2.10`. `127.0.0.1`, `::1`, `localhost`, `0.0.0.0` and `::` (and other spellings of them, such as `127.1`) do not point at the printer there: they mean the Bindex container itself, and nothing in it listens on port 9100. Bindex accepts them, because a print server on the same machine uses them, but when a connection to one fails the message says what the address is. A `.local` name may not resolve inside a container, so use the IP address.
7. **Set the media** (see the next section), press **Print test label**, and look at what comes out.
8. **Set the label address** under Settings > Label settings if you have not, then print a real label from an item page, or from the compartment card of an organiser box.

If you do not have the printer yet, nothing breaks. Bindex works without one: items and places print from the browser (see [below](#printing-from-the-browser)).

## What Bindex sends

Bindex builds ZPL II and writes it to the printer. The printer gives no acknowledgement on port 9100: a clean write means the bytes left the server, not that a label came out. Only your eyes can confirm a print. The send goes in three steps. After it connects, Bindex waits 40 milliseconds before it writes anything; a connection that the other side closes or resets in that time has taken nothing (another device holds the port, or a print server dropped it while busy), and the send fails with "closed the connection before taking the label". Then it writes the job together with its own close, and watches for a tenth of a second for a reset. A close by the printer after the bytes were handed over counts as sent: a printer that closes its end after taking a label must not be reported as a failure, because a retry would print the label twice. The first check is best effort: it sees a close that has arrived by the end of the 40 milliseconds (the write waits one turn of the event loop for a close that is already waiting), and a printer that closes later, or a very busy server, can still slip through. This has been tested against stand-ins, not yet against a real printer.

### Media settings

The Media card holds the label size (35 x 15 mm), the resolution, the tracking mode (gap, black mark or continuous), the darkness (0 to 30) and the speed (1 to 14 inches per second). **Save** stores them in Bindex only. **Apply to printer** sends them to the printer:

```
~SD<darkness>          only when a darkness is set
^XA
^PW280                 print width in dots
^LL120                 label length in dots
^MNY                   tracking: Y for gap, M for black mark, N for continuous
^MTD                   direct thermal
^MMT                   tear-off
^PR<speed>             only when a speed is set
^JUS                   only when "Save in the printer" is ticked
^XZ
```

Apply asks for confirmation, because it changes the printer's own settings for everything it prints afterwards, from Bindex or from anything else. Without `^JUS` the printer forgets the settings when it is switched off. For that reason every label job also states `^PW` and `^LL` itself. Darkness and speed are sent only by Apply, never with a label. A darkness or speed left empty means "the printer's own".

### A label job

A label sent from a stored format (the default) looks like this:

```
^XA
^CI28
^PW280
^LL120
^XFE:BXP1A.ZPL^FS
^FN1^FH^FDMM,A<QR address>^FS
^FN2^FH^FD<line 1>^FS
^FN3^FH^FD<line 2>^FS
^FN4^FH^FD<line 3>^FS
^PQ<copies>
^XZ
```

Without stored formats, or for a label that cannot use one, the whole label is sent in the same job: the QR (`^BQN,2,3`, error correction M, manual alphanumeric mode), each text line (`^A0N` with the height and width of the chosen tier), the mark as a `^GFA` bitmap, then `^PQ`.

`^CI28` selects UTF-8, and `^FH` lets Bindex escape the characters ZPL treats specially (`^`, `~`, `_`) and any non-ASCII byte as `_XX` hex pairs. A field is limited to 200 bytes.

A batch (several labels, or Retry all) goes out as one write. Each label gets a row in the print history holding the exact ZPL that was sent.

## Stored formats

A **stored format** is a label layout saved in the printer's flash memory (drive `E:`, which survives power off) with `^DF`. A print job then only needs to say which format to use (`^XF`) and give the text for its fields (`^FN1` to `^FN4`). The job is a few hundred bytes instead of a few thousand, mostly because the mark bitmap stays in the printer. It also means the layout lives in one place.

Bindex stores seven formats for the 35 x 15 mm label, and three more for the 50 × 40 mm label only when you print one. They are named from the label kind, a layout version digit and the size tier:

| Name | Label | Tier (size of line 1) |
|---|---|---|
| `BXP1A`, `BXP1B`, `BXP1C` | Part | A, B, C |
| `BXL1A`, `BXL1B`, `BXL1C` | Place (L for location) | A, B, C |
| `BXT1A` | Tool | A only |
| `BXW1A`, `BXW1B`, `BXW1C` | The 50 × 40 mm label, for every kind | A, B, C (see [Two label sizes](#two-label-sizes)) |

A format's text includes the printer's offsets, QR nudge and module size, so each printer has its own copy. Bindex keeps a hash of each installed format. When you change a setting that alters a format, the hash no longer matches and the next print reinstalls it. The layout version digit changes only when the layout itself changes in a release, so a new version never recalls an old format by mistake.

You do not have to manage this by hand. With "Use formats stored on the printer" on (the default), a print first checks that the formats it needs are on the printer, reading the printer's directory at most every ten minutes, and installs any that are missing or out of date. If the printer answers but will not list its files, or the install or its check fails (even because the printer refused a new connection for a moment, as one busy writing its flash can), that print falls back to whole labels, so a print is not lost. Only the first connection of a print, the one that reads the directory, decides that the printer cannot be reached: when that one fails, nothing is tried a second time, the print fails once, at once, and the label waits (see [When the printer is off](#when-the-printer-is-off)). A label whose QR address is long enough to need a version 3 symbol is always sent whole, because a stored format fixes the module size.

Bindex only ever deletes files whose names match its own pattern (`BX`, `P`, `L`, `T` or `W`, a digit, `A` to `C`), one `^ID` per file and never a wildcard. A file you put on the printer yourself that happens to start with `BX` is listed and left alone.

## Two label sizes

A 35 x 15 mm label goes on a compartment, a bag or a tool handle. The **50 × 40 mm label** is for a bottle, a cupboard door, a drawer front, a crate or a large tool. It is off until you turn on **Print 50 × 40 mm labels too** in Settings > Label settings. While it is off every job and every command sent to the printer is what it was before, and the popups have one button as before. Only the green notice and the close after printing (see After a label is sent) are new.

**What the 50 × 40 mm label carries.** The top line is always the name of the thing, whole, in the largest letters that hold it; a long name wraps onto the second line. Then:

| Label | What follows the name |
|---|---|
| Part | Its size, then its material, with the quantity (`BRASS  20 PCS`) only for a bagged part. |
| Place | The first line of its notes, then its nearest parents kept whole (a path breaks between places, after a `/`), then what kind of place it is when there is room and the name does not already say it (a drawer named "Drawer 2" needs no "DRAWER" line). |
| Tool | Its spec, then its brand and category when there is room. The serial number is not printed: it is on the tool's own plate and on its page. |

The QR code is 18.75 mm square (version 2, magnification 6: 150 dots at 8 dots/mm), twice the size of the small label's, at the bottom left. The short code is printed in letters beside it (`7K2Q9X`), for typing in when no camera is at hand, and the mark is at the bottom right (4 mm). It never shows a location bar, a location for a part or a tool, or a quantity for a loose part. Scan a 50 × 40 mm label from about a hand-span (20 to 30 cm), twice as far as the small one. The layout is `large` in `design/label-spec.json`; the text is fitted at the printer's glyph ratio, as for the small label.

**What is sent.** The label is 400 × 320 dots at 8 dots/mm (600 × 480 at 12). A 50 × 40 mm job states its own `^PW400` and `^LL320` and `^LH0,0`, and it takes nothing else from the printer's own record except its resolution, its glyph ratio and its ASCII folding: the offsets, the QR nudge and the module size that were tuned on the 35 x 15 mm roll are not applied, because nobody knows yet whether they carry over. The printer's Width and Height fields stay the 35 x 15 mm roll's size, and a roll swap never overwrites them.

```
^XA
^CI28
^PW400
^LL320
^XFE:BXW1B.ZPL^FS
^FN1^FH^FDMM,A<QR address>^FS
^FN2^FH^FD<name>^FS
^FN3^FH^FD<line 2>^FS
... ^FN4, ^FN5 and ^FN6: lines 3 to 5; ^FN7: the short code
^PQ<copies>
^XZ
```

The stored formats are `BXW1A`, `BXW1B` and `BXW1C` (the tier is the size of the name), the same for every kind of label. They are installed only when a 50 × 40 mm label is printed (by the print itself, when stored formats are on), or by Install or verify while the setting is on and the printer's roll is 50 × 40 mm or it already holds one of them. With the setting off, or on a printer whose roll is 35 × 15 mm, Install or verify lists and installs exactly the seven and sends nothing new. **Remove Bindex formats** removes the three as well when the printer lists its files (a printer that will not list them is sent the seven small names only). A QR address that needs version 3 (39 to 61 characters) is printed whole, not recalled, at a smaller module size, as on the small label.

**Which roll is in.** Bindex cannot see the roll in the printer, and does not try to: a reading of the length from the printer cannot be trusted after a roll is swapped. So **you tell Bindex**, and it believes you. Under Settings > Printer, with the setting on, the Media card begins with **Roll in this printer** (35 × 15 mm or 50 × 40 mm). A printer you have not told holds the 35 × 15 mm roll. **A label is only ever sent to a printer whose roll, as you said it, is that label's size.** If the printer holds the other roll the print is refused: *Nothing was sent. ZD420-203dpi has the 35 × 15 mm roll in.* Nothing is recorded and nothing is waiting. With several printers each size goes to the printer whose roll it is, the default printer first, and if none holds it the note says *No printer has the 50 × 40 mm roll in.* and links to Printer settings. This is also true of Retry and Retry all in the Labels tray: a waiting label of one size is sent only to a printer holding its roll, and the tray says how many are still waiting.

**Swapping rolls on one printer.**

1. Load the other roll.
2. Calibrate: hold PAUSE and CANCEL on the printer for 2 seconds, or press **Calibrate** (in the refusal, or under Test in Printer settings). The printer feeds a few labels.
3. Tell Bindex: press **The 50 × 40 mm roll is in** in the refusal, or change **Roll in this printer**. Nothing prints on this press.

The roll line above the print buttons ("ZD420-203dpi has the 35 × 15 mm roll in.") and the refusal's checklist are the only protection if you forget step 3: a label then goes to a roll you swapped without saying so. The popup's two buttons are always in the same order, **Print 35 × 15 mm** then **Print 50 × 40 mm**; only the fill (Index Blue) moves to the size of the roll in the default printer.

**The test label follows the roll.** Print test label and Print character test make the label for the roll you said this printer holds, read when you press: with Print 50 × 40 mm labels too on and this printer set to the 50 × 40 mm roll, a 50 × 40 mm test label, otherwise the 35 × 15 mm one. The Test card says which size before you press ("Workshop Zebra has the 50 × 40 mm roll in, so the test label and the character test print at 50 × 40 mm."), and the result names it ("50 × 40 mm test label sent to 192.0.2.10:9100."). The 50 × 40 mm test label is a part label made by the same job as a real one, so it takes from the printer only what a real label takes: the offsets under Fine tuning do not move it. It has a 1-dot border at the label's edges and a tick every 5 mm (longer at each 10 mm), left out where a tick would enter the QR code's quiet zone, so count only the ticks along the top (9) and down the right edge (7): the left and bottom edges have ticks only where the QR code's margin is not. Then the real QR code for your public address (scan it from a hand-span, 20 to 30 cm), three rulers of letters as long as a real line may be at the printer's glyph ratio, `50 X 40`, the printer's name, `TEST00` and the mark. If a ruler runs past the right edge, raise the text width ratio under Fine tuning; it changes the 35 × 15 mm labels too. Darkness is as under Darkness above: one setting for both rolls. The character test at 50 × 40 mm draws the same symbols larger and says `50 X 40 MM`. Neither sends anything that changes what the printer stores.

**A second printer for the large labels.** Add it through the API (`POST /printers`, see [api.md](api.md#printers)), then open it in Settings > Printer (the switch at the top chooses which printer you are looking at) and set Roll in this printer to 50 × 40 mm. Bindex then sends each size to the printer that holds its roll. There is no "add another printer" shortcut in the popup.

**After a label is sent.** The result is a green notice under the buttons: *Label sent to ZD420-203dpi.* It says "sent", never "printed", because port 9100 does not confirm a print: look at the label. A sentence that states a number of labels counts labels, not print jobs: one press with 2 copies is one job, and the notice says *2 labels sent to ZD420-203dpi.* (a failed one, *2 labels not sent.*); one label reads as above. In a popup the popup then closes after 3 seconds, and the same sentence stays for 5 seconds as a toast. **Keep open**, or a click or a key press anywhere in the popup, stops the close. **After printing** in Settings > Label settings chooses between **Close the popup** (the default) and **Keep it open**. The item page's Label card never closes. A label that failed ("Label not sent.") or was refused is never green and never closes the popup. Print in browser works at both sizes, one size per visit: the browser row of the popup has a button for each, and the print dialog needs the 50 × 40 mm label size, margins none and scale 100 %.

**Turning the setting off.** It clears every printer's roll, so every printer is back on the 35 × 15 mm roll: *Saved. Every printer is set to the 35 × 15 mm roll.* A 50 × 40 mm label that is still waiting in the tray is not sent while the setting is off: the note says how many are waiting and links to them. Cancel them, or turn the setting on again. Before going back to an older version of Bindex, cancel any waiting 50 × 40 mm labels: an older version would print them as 35 × 15 mm labels. An older version leaves the 50 × 40 mm formats (`BXW1A` to `BXW1C`) on the printer. They are harmless. To remove them, press Remove Bindex formats in this version, or send `^XA^IDE:BXW1A.ZPL^FS^XZ` (and B, C) in Advanced.

**Not proven on a real printer.** The 50 × 40 mm label has been tested against the simulated printer and drawn with the same generators as the small one; the layout was checked for fit in every case the tests can reach, and every QR code decodes. **No 50 × 40 mm label has been printed on a real printer.** The simulated printer has no media, so these are unproven. Look at each on the first label:

1. **Does the QR scan from 20 to 30 cm** with your phone? It is 18.75 mm square, which has not been tried with a phone.
2. **Where does x = 0 sit on a 50 mm roll?** Check that `^PW400` with `^LH0,0` puts the text's left margin (2 mm) and the QR's quiet zone (3 mm) on the label and not past its left edge. If not, offsets for the 50 × 40 mm label are the next step (they would be a setting).
3. **Do the bottom of the QR code, the short code and the mark sit inside the label?**
4. **How do the largest letters (`^A0N,72,56`) and the 32-dot lines advance?** The glyph ratio 0.56 was calibrated on small sizes: look for a name that runs into the right edge or a line cut short.
5. **Does the shift that the QR nudge corrects on the small label show at magnification 6?** The 50 × 40 mm label sends no nudge.
6. **What does a 50 × 40 mm job do on a roll with a 15 mm gap pitch?** It could be clipped or spill over. Bindex prevents the send, but cannot prove what the printer would do.
7. **How many labels does a calibration feed on your ZD420?** The refusal says "a few".
8. **Does printing in the browser at 50 × 40 mm** through the printer's driver come out at the right size?

## A storage box and its bags

A storage box is a place that holds bags, and a bag is a place of its own with a label, a photo and a list. (A bag here is a place. It has nothing to do with a bagged part, the item whose label states how many pieces its bag holds.) The box and every bag have a short code and a QR code like any place. The small label of a bag with a description is its name, the QR code and that one line: `BAG 1` / `USB CABLES`. A description with no character the label can print (only emoji or Chinese, say) counts as no description: the label prints the path and the kind word as a bag without one does. The box's label is 50 × 40 mm while large labels are on and 35 × 15 mm otherwise. A bag's label is always 35 × 15 mm.

**One sheet for the box and its bags.** **Print labels** on a storage box's page opens the sheet "Labels for Box 07". It lists the box's own label and the label of every bag in it, in the order of the page, with the exact text each will print and what the print history says of it: *No label yet*, *Sent 30 Nov 2026*, *Printed from the browser 30 Nov 2026*, or, for a label that failed or was not confirmed, *Not sent: waiting in Labels* or *Not confirmed: waiting in Labels*. A row is ticked when it has no label yet. A label that was sent can be ticked to print it again. A label with a job waiting in Labels has no checkbox, even when a newer job of it was sent (a label printed from the bag's own page after a failed press): it is sent from Labels with Retry or Retry all. Labels claims a waiting job before it sends it, so Retry and Retry all never send the same waiting label twice. The sheet cannot stop two devices pressing it at the same moment: each press prints its ticked labels, so a label ticked on both is printed twice. The sheet never changes, cancels or retries a label that is in the queue. A single bag is printed from its own page with **Print bag label**, the same label popup as any place.

Opening the sheet, reloading it or leaving it open sends nothing. Only the print button in its footer does: **Print 5 labels**. One press prints one copy of every ticked label, whatever the "Copies" default of the device is.

**Sizes and rolls.** The rows are in a section for each size, 35 × 15 mm first, and one press makes one write per size. A label is only ever sent to a printer whose roll is its size, exactly as for every other label (see [Two label sizes](#two-label-sizes)), and the sheet asks the printer's roll again when you press, not when it opened:

- **One printer with the 35 × 15 mm roll in (large labels on).** The bags go. The box's label waits in its own section: *This label waits: Workshop Zebra has the 35 × 15 mm roll in.* with the three steps and the two buttons of the roll refusal, and **Print it at 35 × 15 mm instead**. A label that waits is not recorded and not sent, so nothing is left in Labels for it. Swap the roll, calibrate, press **The 50 × 40 mm roll is in**, and press **Print 1 label**. The bags that went are no longer ticked; the sheet reads them as sent.
- **One printer with the 50 × 40 mm roll in.** The box goes and the bags wait, the other way round. There is no "instead": a bag is never printed large from this sheet.
- **Two printers, one for each size.** One press makes two writes, one to each printer, 35 × 15 mm first, and says so in one sentence: *5 labels sent: 4 of 35 × 15 mm to Workshop Zebra, 1 of 50 × 40 mm to Bench Zebra.* Nothing is swapped.
- **Two printers, neither with the roll a size needs.** That size waits with the link to Printer settings, as everywhere else.
- **Large labels off (the default).** The box prints small too: the sheet says *50 × 40 mm labels are turned off in Settings, Labels, so Box 07's label is 35 × 15 mm too.* and links to the switch. All five labels go in one write.

If the roll or the setting changed on another device between opening the sheet and pressing print, the press does not send that size: it says *1 label of 50 × 40 mm not sent: Workshop Zebra has the 35 × 15 mm roll in.* (or *50 × 40 mm labels are turned off*), records nothing for it and still sends the other size. The sheet then loads again and shows what is true now.

**The printer is off, or the connection drops.** The write fails and every label of that write is recorded as failed, as any batch is. The sheet shows the printer's own reason (*Printer at 192.0.2.10:9100 did not answer*), says the unsent labels are waiting and that nothing is sent again by itself, links to the waiting labels in Labels, and, when more than one label was in the write, adds *If some came out before it stopped, cancel those in Labels, then retry the rest.* A connection that drops half way can leave some labels printed, and only you can see the paper. The sheet reloads, the rows read *Not sent: waiting in Labels* and have no checkbox. When the printer is on again, open Labels and press Retry all (or Retry on one label). The sheet never makes a second job for a waiting label.

**The roll runs out half way.** A printer that runs out of labels in the middle of a write has already taken the whole write over the connection, and port 9100 gives no acknowledgement, so Bindex records every label as sent. The sheet says so and closes. You will see fewer labels than the note says and the printer showing that it is out of labels. **This has not been seen on a real printer yet** (step 24 of the [hardware validation checklist](#hardware-validation-checklist) is how to find out on yours). The sentence below says what a printer is expected to do, not what yours does. Load a new roll and watch: the label being printed when the roll ran out may come out half printed or not at all; the printer may need a press of PAUSE or FEED after the new roll before it prints the rest; and count the labels before you press print again, so you do not print the ones that did come out. If the rest never come out, or the printer was switched off meanwhile, those labels are lost: open the sheet, tick the missing rows (a row that was sent has a checkbox) and print again. Every green note of a press of more than one label carries this as a detail line: *If fewer came out, load a new roll: the printer prints the rest. If it was switched off meanwhile, tick the missing ones and print again.* With "After printing" on "Close the popup" (the default) the sheet shows the short note first and the detail line appears when you press **Keep open** or touch the sheet before it closes.

**Limits.** At most 200 ticked labels of one size per press, one copy of each. A label's text is cut to its line as every label's is: a description on the 35 × 15 mm label holds 17 characters on a printer with the glyph ratio 0.60 and 18 at 0.56 (a new printer's default), and a longer one ends in `..`. The label address must be set and a printer must be set up for the sheet to send anything: with no printer the rows show their text and state and have no checkbox, and each label can be printed from the browser from its own page.

## The control panel, button by button

Settings > Printer, from the top. Everything below that talks to the printer needs the printer to be reachable.

| Where | Button | What it does and sends |
|---|---|---|
| Status | Refresh | Asks the printer for its status (`~HS`, then `~HQES`) and says it in words: Ready, or what needs attention (out of labels, head open, paused, too hot, and others). It also refreshes by itself every 10 seconds while the page is open and visible. The label length the printer measured is shown when it reports one. |
| Connection | Save | Stores the name, address and port in Bindex. Sends nothing. |
| Connection | Test connection | Saves any change, then asks the printer who it is (`~HI`). On success it records the model, firmware and memory, and sets the resolution to what the printer reports (203 or 300 dpi). A printer that connects but stays silent, or answers like something other than a Zebra, is reported as such. |
| Media | Save | Stores the label size, tracking, darkness and speed in Bindex. Sends nothing. |
| Media | Apply to printer | Sends the media setup shown [above](#media-settings), after a confirmation. A tick box decides whether to save it in the printer (`^JUS`). |
| Stored formats | Use formats stored on the printer | Switches stored formats on or off for printing. Off means every print sends the whole label. |
| Stored formats | Install or verify | Reads the printer's directory (`^XA^HWE:BX*.ZPL^XZ`), compares it with what Bindex would install, and sends the formats that are missing or out of date. Reports free memory. |
| Stored formats | Remove Bindex formats | Deletes Bindex's formats from the printer (`^ID`, by exact name), after a confirmation. Prints then send whole labels until you install again. |
| Test | Print test label | A calibration label with a 1-dot border at the label edges, a tick every 5 mm along all four edges (longer at each 10 mm), the real QR code for your public address, three sizes of sample text and the printer's name. Use it to set the offsets. Needs the public address to be set. With Print 50 × 40 mm labels too on and this printer set to the 50 × 40 mm roll, it prints the 50 × 40 mm test label instead (see [Two label sizes](#two-label-sizes)). |
| Test | Print character test | The glyph test, see [below](#characters-and-the-glyph-test). At 50 × 40 mm with that roll in. |
| Test | Calibrate | Sends `~JC`: the printer feeds several labels while it measures the label length and re-reads its sensors. Run it after loading a new roll of a different size, or when labels are skipped. After a confirmation. |
| Test | Cancel queued labels | Sends `~JA`. The printer stops after the label it is printing. Labels waiting in Bindex's tray are not affected. |
| Label preview | (none) | The label as the printer would print it, drawn from the same layout. A layout check, not an exact picture of the print. |
| Offsets and fine tuning | Save fine tuning | X and Y offset (0 to 80 dots, sent as `^LH`), a vertical nudge for the QR (-80 to 80 dots), the QR module size (1 to 4 dots), the text width ratio (how wide an average letter is compared with its height, 0.3 to 1.2; the default is 0.56) and the character switch below. Applies to the next label. |
| Advanced | Send | Sends exactly the ZPL you type, up to 5000 characters. A command that makes the printer answer, like `~HS`, shows the reply. Only a signed-in browser session can do this, not an API token. |
| Advanced | Delete printer | Removes the printer from Bindex. Its print history stays. The printer is not touched. |

Bindex supports more than one printer, and one printer is the default: it is the one labels print to. The screen can add the first printer only. A second printer, and the choice of default, are set through the API ([printers](api.md#printers): `POST /printers`, and `isDefault` on `PATCH /printers/{id}`). Once there are two, a switch at the top of the page chooses which one you are looking at.

**Offsets.** If everything on the test label sits too far to one side, change X or Y offset in small steps of a few dots and print the test label again until the border sits inside the label. If only the QR code is off vertically, use the QR nudge. A negative home offset cannot be written in ZPL, so the offsets start at 0 and move the label content right and down. The offsets move only 35 × 15 mm labels: a 50 × 40 mm label and its test label are sent with none of them.

**Darkness.** Too light and the QR code will not scan; too dark and it smears. Raise it in steps of two or three, press Apply to printer, print a label and scan it with your phone from normal distance. Darkness is one setting for both rolls. Apply to printer also sends the 35 × 15 mm width and length; with the 50 × 40 mm roll in, untick Save in the printer, or apply it with the small roll in, so the printer does not keep the small size.

## Characters and the glyph test

Labels use the printer's built-in scalable font (font 0). Which of `× ° Ø µ · é ⌀` it can draw has not been verified on a real ZD420d, so by default Bindex folds label text to plain ASCII: the text is upper case, accents are dropped (`É` becomes `E`) and the multiplication sign becomes a lower-case `x`, so `M3×5×4` prints as `M3x5x4`. This is the safe setting. It always prints something readable.

To check what your printer can do, press **Print character test**. It prints the seven symbols as UTF-8 on the first line, and the folded text underneath for comparison. If every symbol on the first line comes out as itself, open "Offsets and fine tuning" and turn on "This printer prints × ° Ø correctly". The × then prints as a real multiplication sign. If any symbol is missing or wrong, leave it off. The preview in the app always shows the text as it will print.

## Printing from the browser

The label can be printed without a Zebra. On an item or a place, or in the sheet of a compartment's part, **Print in browser** opens a page with the label drawn at its true size: 35 x 15 mm, one label per page. In the print dialog choose the 35 x 15 mm label size (a custom paper size if the list does not offer it), set margins to none and scale to 100 per cent. At 50 × 40 mm (the second size, `&size=50x40` in the address) choose the 50 × 40 mm label size instead; a list of waiting labels is drawn at the size of its first label, and says how many of the other size it left out. This works with any printer that can print a label of that size, and with an ordinary printer on plain paper to cut out.

The print is recorded in the history as a browser print. Because the browser cannot report whether it succeeded, a label that was waiting in the tray when you opened the page can be taken off the list afterwards with one button.

Browser printing is also the fallback when no printer is set up: the Labels page then says "Without one, labels print from the browser".

## When the printer is off

A label that cannot be sent is not lost. It is recorded as **failed**, with a message that names the printer's address ("Printer at 192.0.2.10:9100 did not answer"), and it waits in the **Waiting** tray on the Labels page. The Labels page lists what is waiting and why. When the failure is that the printer could not be reached, the printer's status in the top bar and on the Labels page changes to Not answering at once. After a later send goes through, that status is cleared to Not checked yet, because a clean write does not show what state the printer is in. That holds for every send from Bindex: a label (or a retry), Print test label, Print character test, Apply to printer, Calibrate, Cancel queued labels and Advanced > Send without a reply; the same sends store Not answering when they cannot connect. Test connection, Install or verify and Remove Bindex formats do not change the stored status. The Labels page and Settings > Printer read the printer's real state when they open, and Refresh stores it.

**What a failure can and cannot show.** Behind Docker Desktop's port forwarding (the demo on a Mac), "sent" means that Docker took the bytes. A printer that resets in the middle of a large batch, or stops reading, is not noticed there, and the labels count as sent. The first commit did the same, and this code cannot detect it. Check the paper after a large batch.

**Nothing is retried automatically.** This is deliberate. Port 9100 gives no acknowledgement. If a connection drops half way, Bindex cannot know whether the label came out. An automatic retry could print a second copy, or print hours later when the printer is switched back on, onto a roll nobody expected. Only you can see the paper. So the tray waits for you:

- **Retry** sends that label again, rebuilt from the item's current data. A label that was marked as still being sent when the connection was lost shows **Retry anyway**: check the paper first.
- **Print in browser instead** opens the browser print page for that label.
- **Retry all** sends every waiting label for the printer, oldest first, as one write.
- **Cancel** drops a label from the tray.

Only a failed or waiting label can be retried. A label marked sent cannot: if it did not come out, print it again from the item. Two retries of the same label at once (a double tap, two tabs) send it once. A label that has waited more than 7 days is cancelled by the housekeeping job so the tray does not fill with labels nobody wants.

## Troubleshooting

| What you see | What to check |
|---|---|
| "refused the connection" | Something answers at that address, but nothing listens on that port. The port is wrong (Zebra's raw port is 9100), or the address belongs to another device. With `127.0.0.1`, `::1` or `localhost` it means the address is Bindex's own machine; in Docker that is the container, so enter the printer's own address. |
| "did not answer" or "could not be reached" | A printer that is switched off or asleep does not answer. Otherwise the address is wrong, the printer is on another network, or a firewall is in the way. Ping the printer from the computer that runs Docker (the Bindex image has no ping). If that works, check the address and port in Settings > Printer. If the printer's address changed, give it a fixed address. |
| "could not be found; check the host name" | A host name that the Bindex container cannot resolve. Use the IP address. |
| "closed the connection before taking the label" | Something accepted the connection on that port and closed it again within the first 40 milliseconds, before Bindex had sent anything, so the label was not taken. The address may belong to another device that holds port 9100, or a print server dropped the connection because it was busy. Check the address, then Retry. |
| "accepted the connection but did not say what it is" | Something is listening on that port but is not answering `~HI`. A printer in a fault state (out of labels, head open) can behave this way. Check its lights and cover. |
| "answered, but not like a Zebra printer" | The address is not a Zebra printer. Check the address. |
| Status says "not answering status requests" | The printer connects but is silent on `~HS`. Zebra printers do this when out of labels, with the head open or too hot. Check the printer. |
| Test label prints but is blank or very pale | Direct thermal labels are required (no ribbon). Check the media and raise the darkness. |
| The border of the test label is cut off, or everything is shifted | Adjust the X and Y offsets in small steps. Check that the media sensor sits under the gap. |
| The printer feeds a blank label, or skips labels | Run Calibrate. Check the tracking mode (gap for die-cut labels) and the label size. |
| Text is cut off with `..` | The line is too long for the label. Shorten the name or spec. The preview shows the cut before printing. |
| A symbol prints wrong | Leave "This printer prints × ° Ø correctly" off. |
| The QR code does not scan | Raise the darkness. Check the quiet zone around it. Check the public address on the test label. A very long address makes a smaller, harder to scan code. |
| "Set the public address in Settings before printing labels" | Settings > Label settings. The QR code needs an address to carry. |
| "did not keep BXP1A ...; its flash may be full" | The printer's memory is full. Remove Bindex formats, or free space on the printer, and install again. |
| "Nothing was sent. ZD420-203dpi has the 35 × 15 mm roll in." | The label is for the other roll, and Bindex was told this printer holds the roll it names. Load the right roll, calibrate, and press "The 50 × 40 mm roll is in" (or change Roll in this printer). If you did swap the roll but forgot to say so, say so now. |
| A label is in the Waiting tray | The send failed. Fix the cause, then Retry. |

## Hardware validation checklist

Work through this the first time Bindex meets a real ZD420d. Each step says what a pass looks like. Where a step fails, note it, switch to the safe option in brackets, and open an issue with what you saw. Print on the real label stock. Have a phone ready to scan.

First check that the printer has the Ethernet or Wi-Fi option. A ZD420d with USB only cannot be reached by Bindex: skip to step 22 and print from the browser.

1. **Connect.** Add the printer and press Test connection. Pass: "Connected", the model name is shown, and the resolution reads 203 dpi (8 dots/mm).
2. **Status.** Press Refresh. Pass: "Ready". Open the printer's cover and press Refresh again (or wait 10 seconds). Pass: a message about the head being open, not a stale "Ready". Close it. Pass: "Ready" again. Remove the labels. Pass: a message about labels, either "Out of labels" or "not answering status requests". Note which it is. (This tests the assumption that a silent `~HS` means a fault.)
3. **Media.** Set 35 x 15 mm, gap tracking. Press Apply to printer with the "Save in the printer" box ticked. Pass: no error message. Note whether the printer feeds a label by itself.
4. **Calibrate.** Press Calibrate. Pass: the printer feeds a few labels and stops with a label gap at the tear bar. Press Refresh. Pass: "The printer measures its labels as" about 15 mm.
5. **Test label.** Press Print test label. Pass: the border is complete and sits inside the label on all four edges, the ticks are 5 mm apart (count them across the 35 mm), the QR code is whole, and the sample text is not clipped. If the border is shifted, adjust the offsets and print again until it fits. Record the offsets.
6. **Scan the test label** with the iPhone camera. Pass: the phone offers a link whose address is your public address followed by `/I/TEST00`, with all its characters. (A missing start of the address would show the known problem with a QR field in a stored format.) The link will open a not-found page; that is expected.
7. **Character test.** Press Print character test. Pass or fail per symbol: read the first line and tick each of × ° Ø µ · é ⌀ that printed as itself. If all do, you may turn on the character switch. Record which did not.
8. **Install the stored formats.** Press Install or verify. Pass: "All 7 stored formats are on the printer" with free memory shown. Then switch the printer off and on, and press Install or verify again. Pass: still all 7, nothing reinstalled. (Stored formats on `E:` survive power off.)
9. **A part label from a stored format.** Print a label for a part with a spec, a name and a material, with the bag quantity off. Pass: three text lines in the right places, the mark in the corner, no quantity, and the QR code scans to the item's page on the phone, with the first characters intact.
10. **QR position.** Compare the QR code with the test label and the preview. Pass: the code sits where the preview shows it, with at least a four-module quiet zone to its right. If it is shifted vertically, use the QR nudge. (This tests an unverified quirk: some firmware shifts a QR by the `^BY` height. Bindex sets a barcode height of 1 dot.)
11. **Stored format against whole label.** Switch off "Use formats stored on the printer" and print the same label. Pass: identical to the stored one. Switch it back on.
12. **A bagged part.** Print a part with a bag quantity of 20. Pass: `BRASS  20 PCS` (the part's own material, then the quantity) on the third line, with the quantity whole and not cut off. With a long material, the material is the part that gets shortened.
13. **Size tiers.** Print three parts whose specs are short (`M3`), medium (`M3×5×4`) and long (`M2.5×12×6`). Pass: the first line is larger for shorter text, none runs past the right margin, and none is clipped. If long text runs past the edge, raise the text width ratio a little.
14. **A place and a tool.** Print a box label and a tool label. Pass: the box shows `ORGANISER 6×4` (or its size) and its path, the tool name wraps over two lines.
15. **Several labels.** Print copies of three different labels in one go. Pass: exactly the right number of each, in order, with no extra blank label.
16. **Darkness.** Print the same label at three darkness values. Pass: one setting is dark and sharp and the QR scans from 20 cm in ordinary room light in under a second. Record it as the setting to keep.
17. **iPhone scan.** Stick a label on something and scan it with the iPhone camera app, not Bindex's scanner. Pass: the camera recognises the link, it opens the item (signing in first if needed), despite the address being in upper case on the label.
18. **Printer off.** Switch the printer off and print a label. Pass: a message that names the printer's address, and the label shows in the Waiting tray. Wait a minute, switch the printer on. Pass: nothing prints by itself. Press Retry. Pass: exactly one label prints and it leaves the tray.
19. **Cancel.** Print five labels and press Cancel queued labels straight away. Pass: it stops after the label in progress.
20. **Power cycle.** Switch the printer off and on, then print a label. Pass: same size, position and darkness as before (the saved media settings held), and the stored formats are still there.
21. **Remove formats.** Press Remove Bindex formats, then print a label. Pass: the message lists the removed formats. The next print installs them again, and a label comes out. Other files on the printer, if any, are reported and left alone.
22. **Browser print.** Print a label from the browser to the same printer through its driver. Pass: the same size, with no scaling surprises.

23. **The first 50 × 40 mm label.** Only if you use that size. Turn on Print 50 × 40 mm labels too, load the 50 × 40 mm roll, calibrate, say the roll is in, press Print test label and Print character test, and print a part, a box and a tool label. Work through the eight points under [Not proven on a real printer](#two-label-sizes). Pass: every label is whole inside the label, the QR scans from a hand-span, and the name is the top line. Note offsets that the large label would need.

24. **A roll that runs out in the middle of a batch.** Print a storage box's labels on a roll with fewer labels left than the batch. Load a new roll and note whether the printer then prints the labels it still holds by itself, after a press of PAUSE or FEED, or not at all. Pass: the rest come out. If they do not, the line a storage box's sheet shows after a print ("If fewer came out, load a new roll …", see [A storage box and its bags](#a-storage-box-and-its-bags)) is wrong: open an issue.

Finish by writing down the settings that worked (offsets, nudge, darkness, whether the character switch is on) so you can restore them on a new printer.
