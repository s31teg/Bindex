import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NEW_TAB_WORDS } from "@/components/ui/pressable";
import { LoosePhotoSheet } from "./loose-photo-sheet";

const PHOTO = {
  url: "/media/22222222-2222-4222-8222-222222222222/full.jpg",
  addedOn: "3 Nov 2026",
};

const render = (editable = true) =>
  renderToStaticMarkup(
    <LoosePhotoSheet
      open
      onClose={() => {}}
      placeName="Bin 4"
      photo={PHOTO}
      editable={editable}
      onRetake={() => {}}
      onRemove={async () => true}
    />,
  );

/** The sheet's own dialog, without the Dialog that confirms a removal. */
const sheet = (markup: string) =>
  markup.split('<dialog data-modal="dialog"')[0] ?? "";

describe("M25, the photo sheet", () => {
  const html = render();

  it("is titled 'Photo of Bin 4' and says who can see it", () => {
    expect(html).toMatch(/<h2[^>]*>Photo of Bin 4<\/h2>/);
    expect(html).toContain(
      "Added 3 Nov 2026. Only people signed in to Bindex, or holding an API token, can see it.",
    );
  });

  it("shows the whole picture with its alt text, and never the list", () => {
    expect(html).toContain(`src="${PHOTO.url}"`);
    expect(html).toContain('alt="Photo of Bin 4, added 3 Nov 2026"');
    expect(html).toContain("object-contain");
    expect(html).toContain("max-h-[70dvh]");
  });

  it("'Open full size' links to the photo in a new tab", () => {
    expect(html).toMatch(
      new RegExp(
        `<a [^>]*href="${PHOTO.url}"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>.*Open full size<span class="sr-only"> \\(opens in a new tab\\)</span></a>`,
        "s",
      ),
    );
  });

  it("'Open full size' says to a screen reader that it opens a new tab, in the words every such link uses", () => {
    expect(html).toContain(
      `Open full size<span class="sr-only">${NEW_TAB_WORDS}</span>`,
    );
  });

  it("has Remove photo (danger-ghost) and Retake photo (secondary) in the footer, both 52 px", () => {
    const footer = sheet(html).split('data-modal-footer=""')[1] ?? "";
    expect(footer).toMatch(
      /data-size="lg"[^>]*text-danger-text[^>]*>.*Remove photo<\/button><button[^>]*data-size="lg"[^>]*border-wall[^>]*>.*Retake photo<\/button>/,
    );
  });

  it("Remove photo asks first: the Dialog says the photo is deleted and the list stays", () => {
    expect(html).toContain("Remove the photo of Bin 4?");
    expect(html).toContain(
      "The photo is deleted from this server. The list stays.",
    );
    expect(html).toMatch(/data-modal="dialog"/);
    // Cancel (secondary) and Remove photo (danger), both 44 px.
    expect(html).toMatch(
      /data-size="md"[^>]*>Cancel<\/button>.*bg-danger-fill[^>]*>Remove photo<\/button>/,
    );
  });

  it("holds the file input of Retake photo inside the sheet, asking for the camera", () => {
    expect(html).toMatch(/<input[^>]*type="file"[^>]*capture="environment"/);
  });

  it("an archived place's sheet has no footer", () => {
    const archived = render(false);
    expect(archived).not.toContain("data-modal-footer");
    expect(archived).not.toContain("Remove the photo of Bin 4?");
    expect(archived).not.toContain("Retake photo");
    expect(archived).toContain("Open full size");
  });
});
