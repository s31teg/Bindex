import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodesList } from "./codes-list";
import { DraftList, photoCountText } from "./draft-list";
import { PhotoStrip, type UploadItem, uploadLabel } from "./photo-strip";
import { ReadingStatus, type ReadingView } from "./reading-status";
import type { PhotoSnapshot } from "./snapshot";
import { StoreFindField, VariantChoiceList } from "./store-find-field";
import { SupplierCard, supplierHeading, supplierLine } from "./supplier-card";

const noop = () => {};
const photo = (id: string): PhotoSnapshot => ({
  id,
  url: `/media/${id}/full.jpg`,
  thumbUrl: `/media/${id}/thumb.webp`,
  decoded: [],
});

describe("PhotoStrip", () => {
  const render = (photos: PhotoSnapshot[], uploads: UploadItem[] = []) =>
    renderToStaticMarkup(
      <PhotoStrip
        photos={photos}
        uploads={uploads}
        onRemove={noop}
        onRetry={noop}
        onDismiss={noop}
        onAdd={noop}
      />,
    );

  it("shows each photo with a named Remove and an Add photo tile", () => {
    const html = render([photo("a"), photo("b")]);
    expect(html).toContain('src="/media/a/thumb.webp"');
    expect(html).toContain('aria-label="Remove photo 1"');
    expect(html).toContain('aria-label="Remove photo 2"');
    expect(html).toContain("Add photo");
  });

  it("removes a photo with a corner badge whose 44 px target stays inside the thumbnail", () => {
    const html = render([photo("a")]);
    const button =
      /<button[^>]*aria-label="Remove photo 1"[^>]*>(.*?)<\/button>/.exec(html);
    expect(button).not.toBeNull();
    const [tag, inner] = [button?.[0] ?? "", button?.[1] ?? ""];
    // The target: 44 px, at the thumbnail's corner, with no offset outside it.
    expect(tag).toMatch(/\bsize-11\b/);
    expect(tag).toMatch(/\btop-0\b/);
    expect(tag).toMatch(/\bright-0\b/);
    expect(tag).not.toMatch(/-top-|-right-|-mt-|-mr-/);
    // The badge: a 28 px round scrim, 4 px in from the corner, with a light cross.
    expect(inner).toMatch(/\bsize-7\b/);
    expect(inner).toMatch(/\brounded-full\b/);
    expect(inner).toMatch(/\bbg-scrim\b/);
    // The cross is the one light token on the scrim, with no per-theme workaround.
    expect(inner).toMatch(/\btext-on-scrim\b/);
    expect(inner).not.toMatch(/dark:|text-on-inverse|text-inverse/);
    expect(inner).toMatch(/\btop-1\b/);
    expect(inner).toMatch(/\bright-1\b/);
    // No white bordered square, and no room kept for a target that sticks out.
    expect(html).not.toMatch(/border-wall bg-surface/);
    expect(html).not.toMatch(/\bpt-3 pr-3\b/);
  });

  it("shows progress in words and as a progressbar while uploading", () => {
    const html = render(
      [],
      [{ key: "u1", name: "bag.jpg", status: "uploading", progress: 0.42 }],
    );
    expect(html).toContain("42%");
    expect(html).toContain('aria-valuenow="42"');
  });

  it("says what a failed upload needs", () => {
    const html = render(
      [],
      [
        {
          key: "u1",
          name: "bag.jpg",
          status: "failed",
          progress: 0,
          message: "The connection dropped.",
        },
      ],
    );
    expect(html).toContain("bag.jpg was not uploaded.");
    expect(html).toContain("The connection dropped.");
    expect(html).toContain("Try again");
    expect(html).toContain('role="alert"');
  });

  it("shows the server's message and only Remove from list for a photo it refused", () => {
    const html = render(
      [],
      [
        {
          key: "u1",
          name: "bag.jpg",
          status: "failed",
          progress: 0,
          retryable: false,
          message: "That photo is already attached to an item",
        },
      ],
    );
    expect(html).toContain("bag.jpg was not uploaded.");
    expect(html).toContain("That photo is already attached to an item");
    expect(html).not.toContain("Try again");
    expect(html).not.toContain("Check the connection");
    expect(html).toContain("Remove from list");
  });

  it("words every state of an upload", () => {
    const base = { key: "k", name: "n", progress: 0.5 };
    expect(uploadLabel({ ...base, status: "reducing" })).toBe("Preparing");
    expect(uploadLabel({ ...base, status: "retrying" })).toBe("Retrying");
    expect(uploadLabel({ ...base, status: "failed" })).toBe("Failed");
  });
});

describe("ReadingStatus", () => {
  const render = (view: ReadingView) =>
    renderToStaticMarkup(
      <ReadingStatus view={view} onReadAgain={noop} onTypeIn={noop} />,
    );

  it("shows the wait only while a reading runs", () => {
    expect(render({ state: "running", lookingUp: false })).toContain(
      "Reading the packaging…",
    );
    expect(render({ state: "running", lookingUp: true })).toContain(
      "Looking up the product…",
    );
    for (const view of [
      { state: "off" },
      { state: "waiting" },
      { state: "done", fromPhoto: true },
      { state: "error", message: "x" },
    ] as const) {
      expect(render(view)).not.toContain("animate-spin");
    }
  });

  it("says once, quietly, that the fields can be typed in when vision is off", () => {
    const html = render({ state: "off" });
    expect(html).toContain(
      "Photos are not read on this server. Type the details in.",
    );
    expect(html).not.toContain("<button");
    // And says where the line printed on the packaging goes, by the name of the link.
    expect(html).toContain("under");
    expect(html).toContain("Supplier");
    expect(html).toContain("Add link");
    expect(html).toContain("line printed on the packaging");
    expect(html).toContain("Find");
  });

  it("a failure says what happened and offers both ways on", () => {
    const html = render({ state: "error", message: "The reading timed out." });
    expect(html).toContain("The reading timed out.");
    expect(html).toContain("Read again");
    expect(html).toContain("Type it in");
  });

  it("asks to check a reading, and says nothing for a lookup alone", () => {
    expect(render({ state: "done", fromPhoto: true })).toContain(
      "Read from your photo. Check before saving.",
    );
    expect(render({ state: "done", fromPhoto: false })).toBe("");
  });
});

describe("CodesList", () => {
  it("lists codes in words and renders nothing without any", () => {
    expect(renderToStaticMarkup(<CodesList codes={[]} />)).toBe("");
    const html = renderToStaticMarkup(
      <CodesList
        codes={[
          { format: "QRCode", text: "https://bindex.example.com/p" },
          { format: "EAN_13", text: "4006381333931" },
        ]}
      />,
    );
    expect(html).toContain("Found a QR code:");
    expect(html).toContain("Found a barcode (EAN-13):");
    expect(html).toContain("4006381333931");
  });
});

describe("SupplierCard", () => {
  const render = (props: Partial<Parameters<typeof SupplierCard>[0]> = {}) =>
    renderToStaticMarkup(
      <SupplierCard
        supplier={null}
        store={null}
        onLookUp={async () => ({})}
        onChoose={async () => ({})}
        onRemove={async () => {}}
        {...props}
      />,
    );

  it("shows the matched product with Change link", () => {
    const html = render({
      supplier: {
        supplier: "Bambu Lab",
        productName: "Round Threaded Brass Heat-Insert Nut",
        productCode: "AB012",
        variantId: "2",
        url: "https://store.example.com/p?id=2",
        packQty: 20,
      },
    });
    expect(html).toContain("Matched on Bambu Lab");
    expect(html).toContain("Round Threaded Brass Heat-Insert Nut");
    expect(html).toContain("AB012 · Pack of 20");
    expect(html).toContain("Change link");
  });

  it("opens the matched product's page in a new tab, under the code line, at 44 px", () => {
    const html = render({
      supplier: {
        supplier: "Bambu Lab",
        productName: "Round Threaded Brass Heat-Insert Nut",
        productCode: "AB012",
        variantId: "2",
        url: "https://store.example.com/p?id=2",
        packQty: 20,
      },
    });
    const link = /<a [^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? "";
    expect(link).toContain('href="https://store.example.com/p?id=2"');
    expect(link).toContain('target="_blank"');
    expect(link).toMatch(/rel="[^"]*noopener/);
    expect(link).toContain("Open store page");
    expect(link).toMatch(/\bmin-h-11\b/);
    expect(link).toMatch(/\btext-accent\b/);
    expect(html.indexOf("AB012 · Pack of 20")).toBeLessThan(
      html.indexOf("Open store page"),
    );
  });

  it("opens another shop's address too, and offers nothing to open without one", () => {
    const other = render({
      supplier: {
        supplier: "shop.example.net",
        productName: null,
        productCode: null,
        variantId: null,
        url: "https://shop.example.net/item/insert",
        packQty: null,
      },
    });
    expect(other).toContain('href="https://shop.example.net/item/insert"');
    expect(other).toContain("Open store page");
    const nameOnly = render({
      supplier: {
        supplier: null,
        productName: "Brass nut",
        productCode: null,
        variantId: null,
        url: null,
        packQty: null,
      },
    });
    expect(nameOnly).not.toContain("Open store page");
    expect(render()).not.toContain("Open store page");
  });

  it("offers Add link when nothing is linked, and says a failed store lookup was not the owner's fault", () => {
    expect(render()).toContain("Add link");
    const html = render({ store: { status: "error", message: "offline" } });
    expect(html).toContain("The store could not be reached");
    expect(html).toContain("Add link");
  });

  it("words its empty states for the one field: a code, a name or a link", () => {
    expect(render()).toContain(
      "No product linked. Type the code or name, or paste a product link, to add one.",
    );
    expect(render({ store: { status: "none" } })).toContain(
      "No product matched. Type the code or name, or paste a product link, to add one.",
    );
    expect(render({ store: { status: "error", message: "x" } })).toContain(
      "Type the code or name, or paste a product link, or leave this empty.",
    );
    expect(render()).not.toContain("Paste a product link to add one");
  });

  it("lists the variants the reading could not choose between", () => {
    const html = render({
      store: {
        status: "choose",
        pages: 1,
        options: [
          {
            productName: "Nut",
            name: "M2 nut - AB009",
            variantId: "1",
            url: "u1",
            productCode: "AB009",
            packQty: 20,
            imageUrl: null,
          },
          {
            productName: "Nut",
            name: "M3 nut - AB012",
            variantId: "2",
            url: "u2",
            productCode: "AB012",
            packQty: 20,
            imageUrl: null,
          },
        ],
      },
    });
    expect(html).toContain("The page lists several variants. Choose yours.");
    expect(html).not.toContain("These store products fit");
    expect(html).toContain("M2 nut - AB009");
    expect(html).toContain("M3 nut - AB012");
  });

  it("says the store products fit when the variants come from several pages", () => {
    const option = (n: number) => ({
      productName: `Nut ${n}`,
      name: `Variant ${n}`,
      variantId: String(n),
      url: `u${n}`,
      productCode: `AB00${n}`,
      packQty: 20,
      imageUrl: null,
    });
    const html = render({
      store: {
        status: "choose",
        pages: 3,
        options: [option(3), option(1), option(2)],
      },
    });
    expect(html).toContain("These store products fit. Choose yours.");
    expect(html).not.toContain("The page lists several variants");
    // The service's order stays.
    expect(html.indexOf("Variant 3")).toBeLessThan(html.indexOf("Variant 1"));
    expect(html.indexOf("Variant 1")).toBeLessThan(html.indexOf("Variant 2"));
  });

  it("words the heading and the line from what is known", () => {
    expect(supplierHeading(null)).toBe("Supplier");
    expect(supplierLine({ productCode: null, packQty: null })).toBeNull();
    expect(supplierLine({ productCode: null, packQty: 10 })).toBe("Pack of 10");
  });
});

describe("StoreFindField", () => {
  const field = (props: Partial<Parameters<typeof StoreFindField>[0]> = {}) =>
    renderToStaticMarkup(
      <StoreFindField
        value=""
        onChange={noop}
        onFind={noop}
        busy={false}
        message={null}
        {...props}
      />,
    );

  it("has one labelled field, its help and a Find button", () => {
    const html = field({ value: "AB012" });
    expect(html).toContain("Product link, code or name");
    expect(html).toContain(
      "Type the code printed on the bag (for example AB012), or paste the product page.",
    );
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Find<\/button>/);
    expect(html).toContain('value="AB012"');
    expect(html).toContain('enterKeyHint="go"');
    // Not a URL-only field: a code or a name is typed here.
    expect(html).not.toContain('type="url"');
  });

  it("cannot press Find with nothing typed", () => {
    expect(field({ value: "  " })).toMatch(/<button[^>]*disabled=""[^>]*>Find/);
    expect(field({ value: "AB012" })).not.toMatch(
      /<button[^>]*disabled=""[^>]*>Find/,
    );
  });

  it("shows it is busy, and cannot be pressed twice, while it looks", () => {
    const html = field({ value: "AB012", busy: true });
    expect(html).toContain("Finding…");
    // aria-disabled, not native: a keyboard user who pressed Find keeps focus,
    // and the press is ignored while it looks (see Button).
    expect(html).toMatch(
      /<button[^>]*aria-disabled="true"[^>]*aria-busy="true"/,
    );
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
    // The typed text stays, and stays focusable.
    expect(html).toContain('value="AB012"');
    expect(html).toContain('readOnly=""');
  });

  it("keeps a status region on the page and fills it with the sentence and an icon", () => {
    expect(field()).toMatch(/<output class="block"><\/output>/);
    const html = field({
      value: "AB012",
      message: {
        tone: "info",
        text: "No store product looks like that. Try the name as printed on the bag, or paste the product link.",
      },
    });
    expect(html).toMatch(
      /<output[^>]*>.*<svg.*No store product looks like that/,
    );
    expect(html).toContain('value="AB012"');
    // A problem is bold with a warning icon, not red alone.
    const error = field({ message: { tone: "error", text: "Went wrong." } });
    expect(error).toContain("font-semibold");
    expect(error).toContain("<svg");
  });

  it("puts extra buttons beside Find", () => {
    expect(field({ actions: <button type="button">Cancel</button> })).toContain(
      ">Cancel<",
    );
  });
});

describe("VariantChoiceList", () => {
  it("lists each variant as a button with its code and pack", () => {
    const html = renderToStaticMarkup(
      <VariantChoiceList
        options={[
          {
            productName: "Nut",
            name: "M3 nut - AB012",
            variantId: "2",
            url: "u2",
            productCode: "AB012",
            packQty: 20,
            imageUrl: null,
          },
        ]}
        onChoose={noop}
        pending={false}
      />,
    );
    expect(html).toContain("M3 nut - AB012");
    expect(html).toContain("AB012 · Pack of 20");
  });
});

describe("DraftList", () => {
  it("renders nothing without drafts", () => {
    expect(renderToStaticMarkup(<DraftList drafts={[]} />)).toBe("");
  });

  it("links each draft with its photo count", () => {
    const html = renderToStaticMarkup(
      <DraftList
        drafts={[
          {
            id: "d1",
            name: "Heat-set insert",
            photoCount: 2,
            thumbUrl: "/media/p/thumb.webp",
            updatedAt: "2026-11-27T14:02:00Z",
            when: "today 14:02",
          },
          {
            id: "d2",
            name: null,
            photoCount: 0,
            thumbUrl: null,
            updatedAt: "2026-11-26T14:02:00Z",
            when: "yesterday 14:02",
          },
        ]}
      />,
    );
    expect(html).toContain('href="/add/d1"');
    expect(html).toContain("Heat-set insert");
    expect(html).toContain("2 photos");
    expect(html).toContain("Untitled draft");
    expect(html).toContain("No photos");
  });

  it("the first render says what the server wrote, not what this machine's clock and zone make of the time", () => {
    // The server's text is "today 09:15" although the machine would write "today 14:02" (in UTC) from this time.
    const html = renderToStaticMarkup(
      <DraftList
        drafts={[
          {
            id: "d1",
            name: "Heat-set insert",
            photoCount: 2,
            thumbUrl: null,
            updatedAt: "2026-11-27T14:02:00Z",
            when: "today 09:15",
          },
        ]}
      />,
    );
    expect(html).toContain("today 09:15");
    expect(html).not.toContain("14:02");
    expect(html).not.toContain("suppressHydrationWarning");
  });

  it("counts photos", () => {
    expect(photoCountText(1)).toBe("1 photo");
  });
});
