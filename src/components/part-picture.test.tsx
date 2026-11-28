import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PartPicture, partPictureFor } from "./part-picture";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const slot = { width: 40, height: 40 };

describe("PartPicture", () => {
  it("renders a <picture> with a dark source, srcset for 1x, 2x and 3x and an empty alt", () => {
    const html = render(
      <PartPicture
        name="Socket Head Cap Screw"
        spec="M3×8"
        material="Black Oxide"
        kind="part"
        slot={slot}
      />,
    );
    expect(html).toMatch(/^<picture/);
    expect(html).toMatch(
      /<source media="\(prefers-color-scheme: dark\)" srcSet="[^"]*scheme=dark 1x, [^"]*ratio=2[^"]*scheme=dark 2x, [^"]*ratio=3[^"]*scheme=dark 3x"/,
    );
    expect(html).toMatch(/<img src="[^"]*scheme=light"/);
    expect(html).toContain(
      "type=shcs&amp;thread=M3&amp;length=8&amp;material=black&amp;size=40x40",
    );
    expect(html).toContain('alt=""');
    expect(html).toContain('width="40"');
    expect(html).toContain('height="40"');
    expect(html).toContain('loading="lazy"');
  });

  it("takes eager loading when asked, and a shown size smaller than the file's", () => {
    const html = render(
      <PartPicture
        name="Hex Nut"
        spec="M3"
        slot={{ width: 44, height: 24 }}
        shownAs={{ width: 36, height: 20 }}
        loading="eager"
      />,
    );
    expect(html).toContain("size=44x24");
    expect(html).toContain('width="36"');
    expect(html).toContain('height="20"');
    expect(html).toContain('loading="eager"');
  });

  it("renders nothing when Bindex cannot tell what the part is: no stand-in, no space", () => {
    for (const [name, spec] of [
      ["Compression Spring", "8×20"],
      ["Deburring Tool", null],
      ["Kapton Tape", "10mm × 33m"],
      ["Nyloc nut", "M3"],
      ["Spring washer", "M4"],
      ["Hex Nut", "M7"],
      ["Hex Nut", null],
    ] as const) {
      expect(render(<PartPicture name={name} spec={spec} slot={slot} />)).toBe(
        "",
      );
    }
  });

  it("renders nothing for a tool, whatever its name", () => {
    expect(
      render(<PartPicture name="Hex Nut" spec="M3" kind="tool" slot={slot} />),
    ).toBe("");
  });

  it("shows the fallback, and only the fallback, when there is no picture", () => {
    const html = render(
      <PartPicture
        name="Compression Spring"
        slot={slot}
        fallback={<span data-fallback>photo</span>}
      />,
    );
    expect(html).toBe('<span data-fallback="true">photo</span>');
    const drawn = render(
      <PartPicture
        name="Hex Nut"
        spec="M3"
        slot={slot}
        fallback={<span data-fallback>photo</span>}
      />,
    );
    expect(drawn).not.toContain("photo");
  });
});

describe("partPictureFor", () => {
  it("gives the drawing and the addresses, or null", () => {
    const found = partPictureFor({ name: "Flat Washer", spec: "M5" }, slot);
    expect(found?.drawing).toMatchObject({ type: "washer", thread: "M5" });
    expect(found?.set.light.src).toContain("type=washer&thread=M5");
    expect(partPictureFor({ name: "Tape" }, slot)).toBeNull();
  });
});
