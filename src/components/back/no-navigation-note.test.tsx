import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NO_NAVIGATION_WORDS } from "@/lib/navigation/back";
import { NoNavigationLine, NoNavigationNote } from "./no-navigation-note";

describe("NoNavigationNote", () => {
  it("draws nothing on the server and in the first paint, whatever the browser", () => {
    expect(renderToStaticMarkup(<NoNavigationNote />)).toBe("");
  });

  it("the line is one muted small line: no alert, no button, no link", () => {
    const html = renderToStaticMarkup(<NoNavigationLine />);
    expect(html).toMatch(/^<p /);
    expect(html).toContain("type-small");
    expect(html).toContain("text-muted");
    expect(html).not.toContain("role=");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });

  it("says what the owner asked it to say", () => {
    expect(NO_NAVIGATION_WORDS).toBe(
      "This browser cannot tell Bindex where you came from, so Back opens the page above instead. On an iPhone, iOS 26.2 or later fixes this.",
    );
    expect(renderToStaticMarkup(<NoNavigationLine />)).toContain(
      NO_NAVIGATION_WORDS,
    );
  });
});
