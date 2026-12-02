import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import {
  anyPartPicture,
  DrawingPicture,
  hasPartPicture,
  PartPicture,
  PictureRoom,
  partPictureFor,
} from "./part-picture";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const slot = { width: 40, height: 40 };

describe("PartPicture", () => {
  it("renders a <picture> with a dark source, srcset for 1x, 2x and 3x and an empty alt", () => {
    const html = render(
      <PartPicture
        pictureChoice={null}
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
        pictureChoice={null}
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
      ["Wing nut", "M3"],
      ["Spring washer", "M4"],
      ["Hex Nut", "M7"],
      ["Hex Nut", null],
    ] as const) {
      expect(
        render(
          <PartPicture
            pictureChoice={null}
            name={name}
            spec={spec}
            slot={slot}
          />,
        ),
      ).toBe("");
    }
  });

  it("renders nothing for a tool, whatever its name", () => {
    expect(
      render(
        <PartPicture
          pictureChoice={null}
          name="Hex Nut"
          spec="M3"
          kind="tool"
          slot={slot}
        />,
      ),
    ).toBe("");
  });

  it("shows the fallback, and only the fallback, when there is no picture", () => {
    const html = render(
      <PartPicture
        pictureChoice={null}
        name="Compression Spring"
        slot={slot}
        fallback={<span data-fallback>photo</span>}
      />,
    );
    expect(html).toBe('<span data-fallback="true">photo</span>');
    const drawn = render(
      <PartPicture
        pictureChoice={null}
        name="Hex Nut"
        spec="M3"
        slot={slot}
        fallback={<span data-fallback>photo</span>}
      />,
    );
    expect(drawn).not.toContain("photo");
  });
});

describe("PartPicture, the newer types", () => {
  it("renders a picture for Round Magnet 10×3 Neodymium N52, with no thread in its address", () => {
    const html = render(
      <PartPicture
        pictureChoice={null}
        name="Round Magnet"
        spec="10×3 mm"
        material="Neodymium N52"
        kind="part"
        slot={slot}
      />,
    );
    expect(html).toMatch(/^<picture/);
    expect(html).toContain(
      "type=magnet&amp;length=3&amp;od=10&amp;material=steel",
    );
    expect(html).not.toContain("thread=");
    expect(html).toContain('alt=""');
  });

  it("renders a picture for a dowel pin, a smooth plunger, a square nut and a washer with its own size", () => {
    for (const [name, spec, material, want] of [
      [
        "D3 Dowel Pin",
        "3×16 mm",
        "Stainless Steel",
        "type=dowel&amp;length=16&amp;od=3",
      ],
      [
        "Smooth Ball Spring Plunger",
        "3×4 mm",
        null,
        "type=plunger&amp;length=4&amp;od=3",
      ],
      ["Square Nut", "M3", "Carbon Steel", "type=squarenut&amp;thread=M3"],
      [
        "Flat Washer",
        "M3×6×0.5",
        "Carbon Steel",
        "type=washerdim&amp;thread=M3&amp;length=0.5&amp;od=6",
      ],
      [
        "BHCS Self Tapping Screw",
        "BT3×8",
        "Black",
        "type=btbhcs&amp;length=8&amp;od=3&amp;material=black",
      ],
    ] as const) {
      const html = render(
        <PartPicture
          pictureChoice={null}
          name={name}
          spec={spec}
          material={material}
          slot={slot}
        />,
      );
      expect(html, name).toContain(want);
    }
  });

  it("draws Self Tapping Screw BT3×8 as a button head and Self Locking Nut M3 as a nylon-insert nut", () => {
    expect(
      render(
        <PartPicture
          pictureChoice={null}
          name="Self Tapping Screw"
          spec="BT3×8"
          slot={slot}
        />,
      ),
    ).toContain("type=btbhcs&amp;length=8&amp;od=3&amp;material=steel");
    expect(
      render(
        <PartPicture
          pictureChoice={null}
          name="Self Locking Nut"
          spec="M3"
          material="Carbon Steel"
          slot={slot}
        />,
      ),
    ).toContain("type=nylocnut&amp;thread=M3&amp;material=steel");
  });

  it("renders nothing for a self-tapping screw whose name speaks of a cap but not which head, or for a self-locking nut that says it is all metal", () => {
    expect(
      render(
        <PartPicture
          pictureChoice={null}
          name="Cap Self Tapping Screw"
          spec="BT3×8"
          slot={slot}
        />,
      ),
    ).toBe("");
    expect(
      render(
        <PartPicture
          pictureChoice={null}
          name="Metal Self Locking Nut"
          spec="M3"
          slot={slot}
        />,
      ),
    ).toBe("");
  });
});

describe("partPictureFor", () => {
  it("gives the drawing and the addresses, or null", () => {
    const found = partPictureFor(
      { name: "Flat Washer", spec: "M5", pictureChoice: null },
      slot,
    );
    expect(found?.drawing).toMatchObject({ type: "washer", thread: "M5" });
    expect(found?.set.light.src).toContain("type=washer&thread=M5");
    expect(
      partPictureFor({ name: "Tape", pictureChoice: null }, slot),
    ).toBeNull();
  });
});

const drawnPart = {
  name: "Heat-set insert",
  spec: "M3×5×4",
  material: "Brass",
  kind: "part" as const,
  pictureChoice: null,
};
const plainPart = {
  name: "Compression spring",
  spec: "8×20",
  material: null,
  kind: "part" as const,
  pictureChoice: null,
};
const toolPart = { ...drawnPart, kind: "tool" as const };

describe("anyPartPicture", () => {
  it("is true when one part of the list has a picture", () => {
    expect(anyPartPicture([plainPart, drawnPart, plainPart])).toBe(true);
    expect(anyPartPicture([drawnPart])).toBe(true);
  });

  it("is false for a list with none, an empty one, and for tools", () => {
    expect(anyPartPicture([plainPart, plainPart])).toBe(false);
    expect(anyPartPicture([])).toBe(false);
    expect(anyPartPicture([toolPart, plainPart])).toBe(false);
  });

  it("takes any iterable", () => {
    expect(anyPartPicture(new Set([plainPart, drawnPart]))).toBe(true);
  });
});

describe("PictureRoom", () => {
  it("is a 40 px empty space a screen reader does not hear", () => {
    const html = renderToStaticMarkup(<PictureRoom />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("data-picture-space");
    expect(html).toContain("size-10");
    expect(html).toContain("flex-none");
    expect(html).not.toContain("<picture");
  });

  it("takes classes on top, such as hiding under 360 px", () => {
    expect(
      renderToStaticMarkup(<PictureRoom className="max-[359px]:hidden" />),
    ).toContain("max-[359px]:hidden");
  });
});

const chosenNut: PictureChoice = {
  source: "drawing",
  drawing: {
    type: "nut",
    thread: "M4",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
};
const chosenNone: PictureChoice = { source: "none" };

describe("a chosen picture (amendment 48)", () => {
  it("draws the chosen drawing for a name Bindex does not read, at that drawing's address", () => {
    const html = render(
      <PartPicture
        name="Coupling nut"
        spec="M4"
        kind="part"
        pictureChoice={chosenNut}
        slot={slot}
      />,
    );
    expect(html).toMatch(/^<picture/);
    expect(html).toContain("type=nut&amp;thread=M4");
    expect(html).toContain('alt=""');
    // Nothing marks it as chosen.
    expect(html).not.toMatch(/chosen/i);
  });

  it("looks like Bindex's own picture of the same drawing", () => {
    const own = render(
      <PartPicture
        name="Hex nut"
        spec="M4"
        kind="part"
        pictureChoice={null}
        slot={slot}
      />,
    );
    const chosen = render(
      <PartPicture
        name="Coupling nut"
        spec="M4"
        kind="part"
        pictureChoice={chosenNut}
        slot={slot}
      />,
    );
    expect(chosen).toBe(own);
  });

  it("renders the fallback for a chosen none, even on a part Bindex would draw", () => {
    const html = render(
      <PartPicture
        name="Hex Nut"
        spec="M3"
        kind="part"
        pictureChoice={chosenNone}
        slot={slot}
        fallback={<span data-fallback>photo</span>}
      />,
    );
    expect(html).toBe('<span data-fallback="true">photo</span>');
    expect(
      render(
        <PartPicture
          name="Hex Nut"
          spec="M3"
          kind="part"
          pictureChoice={chosenNone}
          slot={slot}
        />,
      ),
    ).toBe("");
  });

  it("renders nothing for a tool with a chosen drawing", () => {
    expect(
      render(
        <PartPicture
          name="Hex Nut"
          spec="M4"
          kind="tool"
          pictureChoice={chosenNut}
          slot={slot}
        />,
      ),
    ).toBe("");
  });

  it("partPictureFor and hasPartPicture follow the choice", () => {
    const coupling = {
      name: "Coupling nut",
      spec: "M4",
      kind: "part" as const,
    };
    expect(
      partPictureFor({ ...coupling, pictureChoice: null }, slot),
    ).toBeNull();
    expect(
      partPictureFor({ ...coupling, pictureChoice: chosenNut }, slot)?.set.light
        .src,
    ).toContain("type=nut&thread=M4");
    expect(hasPartPicture({ ...coupling, pictureChoice: chosenNut })).toBe(
      true,
    );
    expect(hasPartPicture({ ...coupling, pictureChoice: chosenNone })).toBe(
      false,
    );
    expect(
      hasPartPicture({
        name: "Hex nut",
        spec: "M3",
        kind: "part",
        pictureChoice: chosenNone,
      }),
    ).toBe(false);
  });
});

describe("anyPartPicture with a choice", () => {
  const coupling = {
    name: "Coupling nut",
    spec: "M4",
    material: null,
    kind: "part" as const,
  };
  const hexNut = {
    name: "Hex nut",
    spec: "M3",
    material: null,
    kind: "part" as const,
  };

  it("is true for a list whose only picture is a chosen one", () => {
    expect(
      anyPartPicture([
        { ...coupling, pictureChoice: chosenNut },
        { ...plainPart, pictureChoice: null },
      ]),
    ).toBe(true);
  });

  it("is false for a list whose only drawable part chose none", () => {
    expect(
      anyPartPicture([
        { ...hexNut, pictureChoice: chosenNone },
        { ...plainPart, pictureChoice: null },
      ]),
    ).toBe(false);
  });
});

describe("DrawingPicture", () => {
  it("renders the drawing it is given and decides nothing", () => {
    const html = render(
      <DrawingPicture
        drawing={{
          type: "nut",
          thread: "M5",
          length: null,
          outerDiameter: null,
          material: "black",
        }}
        slot={slot}
      />,
    );
    expect(html).toMatch(/^<picture/);
    expect(html).toContain("type=nut&amp;thread=M5&amp;material=black");
    expect(html).toContain('alt=""');
  });

  it("takes a shown size and loading, as PartPicture does", () => {
    const html = render(
      <DrawingPicture
        drawing={
          chosenNut.source === "drawing" ? chosenNut.drawing : (null as never)
        }
        slot={{ width: 120, height: 120 }}
        shownAs={{ width: 100, height: 100 }}
        loading="eager"
      />,
    );
    expect(html).toContain('width="100"');
    expect(html).toContain('loading="eager"');
  });
});
