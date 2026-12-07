import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const received: Record<string, unknown>[] = [];

vi.mock("./_tree", () => ({
  TreeWithActions: (props: Record<string, unknown>) => {
    received.push(props);
    return <p>tree</p>;
  },
  TreeSkeleton: () => <p>skeleton</p>,
  TreeColumn: () => <p>column</p>,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/places",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  useSelectedLayoutSegment: () => null,
}));

describe("/places overview (D16)", () => {
  it("marks its shell, asks for columns and drops the old empty state", async () => {
    const Page = (await import("./page")).default;
    const html = renderToStaticMarkup(<Page />);
    expect(html).toContain("data-places-overview");
    expect(html.indexOf("<p>tree</p>")).toBeGreaterThan(
      html.indexOf("data-places-overview"),
    );
    expect(received.at(-1)).toMatchObject({ columns: true });
    expect(html).toContain(">Places</h1>");
    expect(html).not.toContain("Choose a place");
  });

  it("lets the layout hide its tree column when the page carries the mark", async () => {
    const Layout = (await import("./layout")).default;
    const html = renderToStaticMarkup(
      <Layout>
        <p>child</p>
      </Layout>,
    );
    expect(html).toMatch(/<div class="group\/places lg:flex"/);
    const aside = /<aside[^>]*aria-label="Place tree"[^>]*>/
      .exec(html)?.[0]
      .replaceAll("&#x27;", "'");
    expect(aside).toContain(
      "lg:group-[:has([data-places-overview]):not(:has([style*='display:_none']_[data-places-overview]))]/places:hidden",
    );
    expect(aside).toMatch(/class="[^"]*\bhidden\b/);
    expect(aside).toContain("lg:block");
  });
});
