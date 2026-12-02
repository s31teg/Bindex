import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlaceActionsProvider } from "./add-here";
import { addHereBlock } from "./add-here-model";
import { CheckAction } from "./check-action";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D",
}));

const HREF = "/check/start?place=BQQW6D";
const outsideDialogs = (html: string) =>
  html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
const render = (block: Parameters<typeof CheckAction>[0]["blocked"]) =>
  renderToStaticMarkup(
    <PlaceActionsProvider>
      <CheckAction href={block ? null : HREF} blocked={block} />
    </PlaceActionsProvider>,
  );
const own = addHereBlock({ name: "Crate", own: true, code: "BQQW6D" });
const above = addHereBlock({ name: "Crate", own: false, code: "CRATE7" });

describe("the row's Check", () => {
  it("is a link to the start of a stock check, named in full, with the short word and the icon", () => {
    const html = render(null);
    expect(html).toContain(`href="${HREF}"`);
    expect(html).toContain('aria-label="Start stock check"');
    expect(html).toContain("<span");
    expect(html).toContain(">Check</span>");
    expect(html).toContain(">Start stock check</span>");
    expect(html).toContain("lucide-clipboard-check");
    expect(html).not.toContain("<dialog");
  });

  it("on an archived place is a button with the same name and no check address anywhere in the first HTML (D24)", () => {
    const html = render(own);
    expect(html).not.toContain("/check/start");
    expect(outsideDialogs(html)).not.toContain("<a ");
    expect(outsideDialogs(html)).toMatch(
      /<button[^>]*aria-label="Start stock check"[^>]*aria-haspopup="dialog"/,
    );
    expect(html).toContain(">Check</span>");
  });

  it("opens the app's small warning dialog: the sentence, Close and Show Unarchive", () => {
    const html = render(own);
    expect(html).toContain("<dialog");
    expect(html).toContain(
      "Crate is archived, so its stock cannot be checked. Unarchive it first.",
    );
    const footer = html.slice(html.indexOf("data-modal-footer"));
    expect(footer).toMatch(
      />Close<\/button><button[^>]*>Show Unarchive<\/button>/,
    );
  });

  it("inside an archived place offers Open <name> as a link to that place, in place of Show Unarchive (D24a)", () => {
    const html = render(above);
    expect(html).toContain(
      "Crate is archived, so its stock cannot be checked. Unarchive it first.",
    );
    expect(html).toMatch(/<a[^>]*href="\/places\/CRATE7"[^>]*>Open Crate<\/a>/);
    expect(html).not.toContain("Show Unarchive");
    expect(html).not.toContain("/check/start");
  });
});
