import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RemovalWarningDialog } from "./removal-warning";

const render = (archiveInstead: boolean, failure = false) =>
  renderToStaticMarkup(
    <RemovalWarningDialog
      warning={{
        title: "Box 02 cannot be deleted",
        text: "1 place in it has stock history (Box 02 / A1). Archive it instead.",
        archiveInstead,
      }}
      open={false}
      onClose={() => {}}
      onArchiveInstead={() => {}}
      archiving={false}
      failure={
        failure
          ? {
              message: 'Cannot archive "Box 02": it changed.',
              fields: {},
            }
          : null
      }
    />,
  );

const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) =>
    (m[1] ?? "").replace(/<[^>]+>/g, "").trim(),
  );

describe("RemovalWarningDialog", () => {
  it("is a dialog with the title and the text, labelled and described by them", () => {
    const html = render(false);
    expect(html).toMatch(/<h2[^>]*>Box 02 cannot be deleted<\/h2>/);
    expect(html).toContain(
      "1 place in it has stock history (Box 02 / A1). Archive it instead.",
    );
    expect(html).toContain('data-modal="dialog"');
    expect(html).toMatch(/aria-describedby="[^"]+"/);
  });

  it("has one button, Close, when archiving would not work", () => {
    expect(buttons(render(false))).toEqual(["Close"]);
  });

  it("has Close and then Archive instead, the primary, when archiving would work", () => {
    const html = render(true);
    expect(buttons(html)).toEqual(["Close", "Archive instead"]);
    const archive = /<button[^>]*>[\s\S]*?Archive instead<\/button>/.exec(
      html,
    )?.[0];
    expect(archive).toContain("bg-accent");
    expect(archive).toContain("lucide-archive");
    const close = /<button[^>]*>Close<\/button>/.exec(html)?.[0];
    expect(close).toContain("bg-surface");
  });

  it("shows the service's refusal of the archive in its own words", () => {
    expect(render(true, true)).toContain(
      "Cannot archive &quot;Box 02&quot;: it changed.",
    );
  });

  it("asks nothing and offers no delete", () => {
    const html = render(true);
    expect(html).not.toContain("Cancel");
    expect(html).not.toContain("lucide-trash");
  });
});
