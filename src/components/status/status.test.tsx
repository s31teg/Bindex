import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotFound from "@/app/not-found";
import { ErrorScreen } from "./error-screen";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("the not-found page", () => {
  const html = render(<NotFound />);
  it("shows the lockup, one sentence and a link to Inventory", () => {
    expect(html).toContain('aria-label="Bindex"');
    expect(html).toContain("<h1");
    expect(html).toContain("Page not found");
    expect(html).toMatch(/<a [^>]*href="\/inventory"[^>]*>Go to Inventory/);
  });
});

describe("ErrorScreen", () => {
  const error = {
    message: "connect ECONNREFUSED 127.0.0.1:5432",
    stack: "Error: at secretFile.ts:12",
    digest: "1234567",
  } as { digest: string };

  it.each([
    [true, "/inventory", "Inventory"],
    [false, "/login", "Sign in"],
  ])("says what went wrong, offers Try again and a way out (framed: %s)", (framed, href, label) => {
    const html = render(
      <ErrorScreen
        error={error}
        retry={() => {}}
        framed={framed}
        home={{ href, label }}
      />,
    );
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
    expect(html).toContain(`href="${href}"`);
    expect(html).toContain(label);
    expect(html).toContain("1234567");
  });

  it("never shows the message or a stack trace", () => {
    const html = render(
      <ErrorScreen
        error={error}
        retry={() => {}}
        framed={false}
        home={{ href: "/login", label: "Sign in" }}
      />,
    );
    expect(html).not.toContain("ECONNREFUSED");
    expect(html).not.toContain("secretFile");
  });
});
