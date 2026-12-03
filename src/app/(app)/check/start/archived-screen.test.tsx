import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { archivedWords } from "@/lib/archived-words";
import { ArchivedStartScreen } from "./archived-screen";

describe("ArchivedStartScreen", () => {
  const html = renderToStaticMarkup(
    <ArchivedStartScreen
      archived={{ name: "Spare box", href: "/places/4BQRA3" }}
    />,
  );

  it("says the place is archived, with the shared sentence", () => {
    expect(html).toContain("Could not start the check");
    expect(html).toContain(archivedWords("Spare box", "count"));
    expect(html).toContain(
      "Spare box is archived, so its stock cannot be checked. Unarchive it first.",
    );
  });

  it("offers the place and the way back to the stock checks", () => {
    expect(html).toContain("Open Spare box");
    expect(html).toContain('href="/places/4BQRA3"');
    expect(html).toContain("Back to stock checks");
    expect(html).toContain('aria-label="Back to Stock checks"');
  });

  it("has no button that starts anything", () => {
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Start the check");
  });
});
