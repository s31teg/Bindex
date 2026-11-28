import { describe, expect, it, vi } from "vitest";

// next/font/local only works inside the Next.js build; the metadata does not need it.
vi.mock("./fonts", () => ({
  archivo: { variable: "font-archivo" },
  martianMono: { variable: "font-martian-mono" },
}));
vi.mock("./globals.css", () => ({}));

const { metadata, viewport } = await import("./layout");

describe("root layout metadata", () => {
  it("installs on iOS as a standalone app named Bindex", () => {
    const web = metadata.appleWebApp;
    expect(web && typeof web === "object" && web.capable).toBe(true);
    expect(web && typeof web === "object" && web.title).toBe("Bindex");
  });

  it("uses the default status bar, not black-translucent", () => {
    // black-translucent paints white clock and battery over the light #EDEDED
    // page, and lets scrolled content pass under the inset.
    const web = metadata.appleWebApp;
    expect(web && typeof web === "object" && web.statusBarStyle).toBe(
      "default",
    );
  });

  it("covers the notch and follows the system theme colour", () => {
    expect(viewport.viewportFit).toBe("cover");
    expect(Array.isArray(viewport.themeColor)).toBe(true);
  });
});
