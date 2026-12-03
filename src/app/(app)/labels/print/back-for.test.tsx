import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PageHeader } from "@/components/page-header";
import { allocateCode } from "@/server/services/codes";
import { setupTestDb } from "../../../../../test/helpers/db";
import { makeItem, makeLocation } from "../../../../../test/helpers/factories";
import { backFor } from "./back-for";
import { PrintToolbar } from "./print-toolbar";

// The page header's live parts read the router; a static render has none.
vi.mock("next/navigation", () => ({
  usePathname: () => "/labels/print",
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
vi.mock("../actions", () => ({
  finishJobsAction: async () => ({ ok: true }),
  recordBrowserPrintAction: async () => ({ ok: true }),
}));

const t = setupTestDb();

/** The page draws its header and its toolbar from one `back`: render both as the page does. */
function pageOf(back: { href: string; to: string }) {
  return renderToStaticMarkup(
    <>
      <PageHeader title="Print labels" back={back} />
      <PrintToolbar
        back={back}
        count={1}
        size="35x15"
        labels={[]}
        other={null}
        jobIds={[]}
      />
    </>,
  );
}

/** The two Backs of a page: the header's (by its accessible name) and the toolbar's (by its words). */
function backsOf(html: string) {
  const header = [
    ...html.matchAll(/<a[^>]*aria-label="Back to ([^"]*)"[^>]*>/g),
  ];
  const toolbar = html.match(/<a[^>]*href="([^"]*)"[^>]*>Back to ([^<]*)<\/a>/);
  return {
    headerWords: header.map((m) => m[1]),
    headerHrefs: header.map((m) => m[0].match(/href="([^"]*)"/)?.[1]),
    toolbar: toolbar ? { href: toolbar[1], words: toolbar[2] } : null,
  };
}

function expectAgreement(
  back: { href: string; to: string },
  words: string,
  href: string,
) {
  expect(back).toEqual({ href, to: words });
  const found = backsOf(pageOf(back));
  expect(found.toolbar).toEqual({ href: href.replace(/&/g, "&amp;"), words });
  expect(found.headerWords).toContain(words);
  expect(found.headerHrefs).toContain(href.replace(/&/g, "&amp;"));
}

describe("the print page's Back: the header's and the button's are one answer", () => {
  it("opened from an item", async () => {
    const item = await makeItem(t.db, {
      name: "Heat-set insert",
      spec: "M3×5×4",
    });
    const code = await allocateCode(t.db, { itemId: item.id });
    const back = await backFor(t.db, null, { item: code });
    expectAgreement(back, "Heat-set insert M3×5×4", `/i/${code}`);
  });

  it("opened from a place", async () => {
    const place = await makeLocation(t.db, { name: "Box 05" });
    const code = await allocateCode(t.db, { locationId: place.id });
    const back = await backFor(t.db, null, { place: code });
    expectAgreement(back, "Box 05", `/places/${code}`);
  });

  it("opened from the scanner (from names it, whatever the item is)", async () => {
    const item = await makeItem(t.db, { name: "Hex key" });
    const code = await allocateCode(t.db, { itemId: item.id });
    const back = await backFor(t.db, "/scan?mode=put-away", { item: code });
    expectAgreement(back, "Scan", "/scan?mode=put-away");
  });

  it("opened from Labels (waiting jobs, no item and no place)", async () => {
    const back = await backFor(t.db, null, { jobs: "1,2" });
    expectAgreement(back, "Labels", "/labels");
  });

  it("opened from a place's compartment (from names the place with its cell)", async () => {
    const place = await makeLocation(t.db, { name: "Box 06" });
    const code = await allocateCode(t.db, { locationId: place.id });
    const item = await makeItem(t.db, { name: "Washer" });
    const itemCode = await allocateCode(t.db, { itemId: item.id });
    const back = await backFor(t.db, `/places/${code}?cell=${code}`, {
      item: itemCode,
    });
    expect(back).toEqual({
      href: `/places/${code}?cell=${code}`,
      to: "Box 06",
    });
    expect(backsOf(pageOf(back)).toolbar?.words).toBe("Box 06");
  });
});

describe("the button's words are a name the owner chose", () => {
  it("wrap, so a long name wraps and does not widen the page", () => {
    const html = pageOf({
      href: "/i/K7M2Q9",
      to: "Stainless countersunk machine screw with a very long descriptive name M3×12",
    });
    const button = html.match(
      /<a[^>]*href="\/i\/K7M2Q9"[^>]*>Back to Stainless[^<]*<\/a>/,
    );
    expect(button?.[0]).toContain("whitespace-normal");
    expect(button?.[0]).toContain("break-words");
    expect(button?.[0]).not.toContain("whitespace-nowrap");
  });
});
