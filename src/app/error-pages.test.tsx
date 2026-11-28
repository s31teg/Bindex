import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// next/font/local only works inside the Next.js build.
vi.mock("./fonts", () => ({
  archivo: { variable: "font-archivo" },
  martianMono: { variable: "font-martian-mono" },
}));
vi.mock("./globals.css", () => ({}));

const pages = {
  "(app)": (await import("./(app)/error")).default,
  "(auth)": (await import("./(auth)/error")).default,
  i: (await import("./i/error")).default,
  global: (await import("./global-error")).default,
} as const;

describe.each(Object.entries(pages))("the error page of %s", (_name, Page) => {
  const render = (error: object) =>
    renderToStaticMarkup(
      <Page error={error as { digest?: string }} retry={() => {}} />,
    );

  it("says Bindex was updated, with Reload, for an unrecognised server action", () => {
    const html = render(
      new UnrecognizedActionError('Server Action "x" was not found'),
    );
    expect(html).toContain("Bindex was updated");
    expect(html).toContain("Reload");
    expect(html).not.toContain("Something went wrong");
    expect(html).not.toContain("was not found");
  });

  it("still says something went wrong, with Try again, for any other error", () => {
    const html = render({ digest: "99887" });
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
    expect(html).toContain("99887");
    expect(html).not.toContain("Bindex was updated");
  });
});
