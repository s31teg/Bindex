import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabelBlockNotice } from "./label-block-notice";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("LabelBlockNotice", () => {
  it("says where to set the label address when none is set", () => {
    const html = render(<LabelBlockNotice block={{ status: "no-address" }} />);
    expect(html).toContain("Labels cannot be printed yet.");
    expect(html).toMatch(
      /href="\/settings\/labels"[^>]*>Set the label address</,
    );
    expect(html).toContain("min-h-11");
  });

  it("lists why a label cannot be made, and links to the address", () => {
    const html = render(
      <LabelBlockNotice
        block={{ status: "unmakeable", warnings: ["The address is too long."] }}
      />,
    );
    expect(html).toContain("This label cannot be printed yet.");
    expect(html).toContain("<li");
    expect(html).toContain("The address is too long.");
    expect(html).toContain("Change the label address");
  });

  it("shows a refusal's message as it is", () => {
    const html = render(
      <LabelBlockNotice block={{ status: "error", message: "Not today." }} />,
    );
    expect(html).toContain("Not today.");
  });
});

describe("LabelBlockNotice from", () => {
  it("puts the page it is drawn on on both links to Label settings", () => {
    const none = render(
      <LabelBlockNotice
        block={{ status: "no-address" }}
        from="/places/B01X7Q"
      />,
    );
    expect(none).toContain('href="/settings/labels?from=%2Fplaces%2FB01X7Q"');
    const unmakeable = render(
      <LabelBlockNotice
        block={{ status: "unmakeable", warnings: ["Too long."] }}
        from="/scan"
      />,
    );
    expect(unmakeable).toContain('href="/settings/labels?from=%2Fscan"');
  });

  it("leaves the link as it was without one, or with one that is refused", () => {
    expect(
      render(<LabelBlockNotice block={{ status: "no-address" }} />),
    ).toContain('href="/settings/labels"');
    expect(
      render(
        <LabelBlockNotice
          block={{ status: "no-address" }}
          from="https://evil.example.com"
        />,
      ),
    ).toContain('href="/settings/labels"');
  });
});
