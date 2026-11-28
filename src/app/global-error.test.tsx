import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// next/font/local only works inside the Next.js build.
vi.mock("./fonts", () => ({
  archivo: { variable: "font-archivo" },
  martianMono: { variable: "font-martian-mono" },
}));
vi.mock("./globals.css", () => ({}));

const { default: GlobalError } = await import("./global-error");

describe("the global error page", () => {
  const html = renderToStaticMarkup(
    <GlobalError error={{ digest: "1234567" }} retry={() => {}} />,
  );

  it("says what went wrong in words, with the reference and Try again", () => {
    expect(html).toContain("Something went wrong");
    expect(html).toContain("1234567");
    expect(html).toContain("Try again");
  });

  it("points to the app's log, since a bad setting and a database outage look alike from here", () => {
    expect(html).toContain("docker compose logs app");
  });

  it("shows no message or stack", () => {
    const leaky = renderToStaticMarkup(
      <GlobalError
        error={
          {
            message: "connect ECONNREFUSED 127.0.0.1:5432",
            digest: "1",
          } as { digest: string }
        }
        retry={() => {}}
      />,
    );
    expect(leaky).not.toContain("ECONNREFUSED");
  });
});
