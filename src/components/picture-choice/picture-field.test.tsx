import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { pictureFieldState } from "@/lib/picture-choice/field";
import { PictureField, PictureFieldView } from "./picture-field";

const view = (
  typed: { name: string; spec: string; material: string },
  choice: PictureChoice | null = null,
  extra: { specBefore?: string | null; error?: string } = {},
) => {
  const state = pictureFieldState({ ...typed, kind: "part" }, choice);
  if (!state) throw new Error("a part has a field");
  return renderToStaticMarkup(<PictureFieldView state={state} {...extra} />);
};

const owners = {
  name: "Heat-Insert Nut",
  spec: "M2×4.3.2",
  material: "Brass",
};
const drawn = { name: "Heat-set insert", spec: "M3×5×4", material: "Brass" };
const hexNut: PictureChoice = {
  source: "drawing",
  drawing: {
    type: "nut",
    thread: "M4",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
};

/** The text of the field's buttons (the sheet's own Close button is not the field's), tags removed. */
const buttons = (html: string, only?: RegExp) =>
  [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)]
    .filter(
      (m) =>
        (m[1] ?? "").includes("data-picture-action") &&
        (only ? only.test(m[1] ?? "") : true),
    )
    .map((m) => (m[2] ?? "").replace(/<[^>]*>/g, ""));
/** The two buttons of the state: Choose picture, and Show no picture or Let Bindex decide. */
const stateButtons = (html: string) =>
  buttons(html, /data-picture-action="(choose|show-none|let-bindex-decide)"/);
const text = (html: string) =>
  html.replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");

describe("the Picture field's markup", () => {
  it("is a group named Picture, with a 64 px box that keeps its room", () => {
    const html = view(drawn);
    const group = /role="group" aria-labelledby="([^"]+)"/.exec(html);
    expect(group).not.toBeNull();
    expect(html).toContain(
      `<span id="${group?.[1]}" class="type-small-strong text-ink">Picture</span>`,
    );
    expect(html).toContain("size-16 flex-none");
  });

  it("draws the picture in the box when Bindex draws one, and the quiet frame when it does not", () => {
    const withPicture = view(drawn);
    expect(withPicture).toContain("data-part-picture");
    expect(withPicture).toContain("type=insert");
    expect(withPicture).toContain("thread=M3");
    expect(withPicture).toContain("size-16 flex-none");
    const without = view(owners);
    expect(without).not.toContain("data-part-picture");
    // The box is there all the same.
    expect(without).toContain("size-16 flex-none");
  });

  /** What is inside the 64 px box: the box ends where the status begins. */
  const boxOf = (html: string) =>
    /data-picture-box="">(.*?)<\/div><div aria-live="polite"/.exec(html)?.[1] ??
    null;

  it("holds the item page's quiet frame in the 64 px box when nothing is drawn: aria-hidden, the package icon, no image, still 64 px", () => {
    const states: [string, string][] = [
      ["nothing typed", view({ name: "", spec: "", material: "" })],
      ["a spec Bindex cannot read", view(owners)],
      ["no picture chosen", view(drawn, { source: "none" })],
    ];
    for (const [when, html] of states) {
      const box = boxOf(html);
      expect(box, when).not.toBeNull();
      // The box is still the 64 px one, and is the frame's only parent.
      expect(html, when).toContain(
        '<div class="size-16 flex-none" data-picture-box="">',
      );
      // The frame: PhotoFrame's classes (1 px line, small radius, surface2,
      // muted), filling the box with the border inside it, so it measures 64 px.
      expect(box, when).toMatch(
        /^<span aria-hidden="true" class="[^"]*\bbox-border\b[^"]*\bsize-full\b[^"]*"/,
      );
      for (const name of [
        "rounded-md",
        "border",
        "border-line",
        "bg-surface-2",
        "text-muted",
      ]) {
        expect(box, when).toMatch(
          new RegExp(`class="[^"]*(?<![-\\w])${name}(?![-\\w])`),
        );
      }
      // The package icon, decorative, and nothing else: no image, no text, no role.
      expect(box, when).toContain("lucide-package");
      expect(box, when).toContain('aria-hidden="true"');
      expect(box, when).not.toContain("<img");
      expect(box, when).not.toContain("<picture");
      expect(box, when).not.toContain("data-part-picture");
      expect(box, when).not.toContain("role=");
      expect(box, when).not.toContain("aria-label");
      expect(box?.replace(/<[^>]*>/g, ""), when).toBe("");
    }
  });

  it("holds the picture and no frame in the box when something is drawn", () => {
    for (const html of [view(drawn), view(owners, hexNut)]) {
      const box = boxOf(html);
      expect(box).toContain("data-part-picture");
      expect(box).not.toContain("lucide-package");
      expect(box).not.toContain("bg-surface-2");
      expect(box).not.toContain("border-line");
    }
  });

  it("says what is drawn, in a polite live region that can take focus", () => {
    const html = view(drawn);
    expect(html).toContain('aria-live="polite" tabindex="-1"');
    expect(text(html)).toContain(
      "Drawn as: heat-set insert, M3, 5\u00a0mm across, 4\u00a0mm long, brass.",
    );
    expect(text(html)).toContain(
      "Bindex decides it from the name, spec and material.",
    );
  });

  it("says why nothing is drawn, and offers both readings of the owner's own spec, as 44 px buttons in a group named Did you mean", () => {
    const html = view(owners);
    expect(text(html)).toContain("No picture.");
    expect(text(html)).toContain(
      "Bindex cannot read this spec as the size of a heat-set insert. It reads sizes like M3×5×4 (thread × outside diameter × length) or M3.",
    );
    const group =
      /<div role="group" aria-labelledby="([^"]+)"[^>]*><span id="\1"[^>]*>Did you mean:<\/span>(.*?)<\/div>/.exec(
        html,
      );
    expect(group).not.toBeNull();
    expect(buttons(group?.[2] ?? "")).toEqual(["M2×4×3.2", "M2×4.3×2"]);
    const suggestion =
      /<button[^>]*data-picture-action="suggestion"[^>]*>/.exec(html)?.[0];
    expect(suggestion).toContain('data-size="md"');
    expect(suggestion).toContain("h-11");
    // Each spec is set in the field's monospaced role.
    expect(html).toContain('<span class="type-mono-field">M2×4×3.2</span>');
  });

  it("offers one button for one reading, and none when nothing can be read", () => {
    expect(
      buttons(
        view({ name: "Heat-Insert Nut", spec: "M3 5 4", material: "Brass" }),
      ),
    ).toEqual(["M3×5×4", "Choose picture", "Show no picture"]);
    expect(
      view({ name: "Coupling nut", spec: "M4", material: "Steel" }),
    ).not.toContain("Did you mean:");
  });

  it("says what Spec was, with Undo, only after a tap", () => {
    const html = view(drawn, null, { specBefore: "M2×4.3.2" });
    expect(text(html)).toContain("Spec was M2×4.3.2.");
    const undo =
      /<button[^>]*data-picture-action="undo"[^>]*>Undo<\/button>/.exec(
        html,
      )?.[0];
    expect(undo).toContain('data-size="md"');
    expect(undo).toContain("h-11");
    expect(view(drawn)).not.toContain("Spec was");
    expect(view(drawn)).not.toContain("Undo");
  });

  it("always has the same two buttons for a part nothing is chosen for: Choose picture and Show no picture", () => {
    for (const typed of [
      { name: "", spec: "", material: "" },
      drawn,
      owners,
      { name: "Coupling nut", spec: "M4", material: "Steel" },
    ]) {
      expect(stateButtons(view(typed))).toEqual([
        "Choose picture",
        "Show no picture",
      ]);
    }
  });

  it("has Choose picture and Let Bindex decide while a choice stands", () => {
    expect(stateButtons(view(owners, hexNut))).toEqual([
      "Choose picture",
      "Let Bindex decide",
    ]);
    expect(stateButtons(view(owners, { source: "none" }))).toEqual([
      "Choose picture",
      "Let Bindex decide",
    ]);
  });

  it("says Chosen for a chosen drawing, and draws it", () => {
    const html = view(
      { name: "Coupling nut", spec: "M4", material: "Steel" },
      hexNut,
    );
    expect(text(html)).toContain("Chosen: hex nut, M4, steel.");
    expect(text(html)).toContain(
      "Your choice. It stays when the name or spec changes.",
    );
    expect(html).toContain("type=nut");
    expect(html).toContain("thread=M4");
  });

  it("says No picture: your choice for a chosen none, with what Bindex would draw", () => {
    const html = view(
      { name: "Socket cap screw", spec: "M3×23", material: "Steel" },
      { source: "none" },
    );
    expect(text(html)).toContain("No picture: your choice.");
    expect(text(html)).toContain(
      "Bindex would draw a socket head cap screw, M3, 23\u00a0mm long, steel.",
    );
    expect(html).not.toContain("data-part-picture");
    expect(text(view(owners, { source: "none" }))).toContain(
      "Bindex would not draw one either.",
    );
  });

  it("opens the sheet from Choose picture, which is marked as opening a dialog", () => {
    const choose = /<button[^>]*data-picture-action="choose"[^>]*>/.exec(
      view(drawn),
    )?.[0];
    expect(choose).toContain('aria-haspopup="dialog"');
    expect(choose).toContain('type="button"');
  });

  it("shows the server's refusal as an alert, with the icon", () => {
    const html = view(drawn, null, {
      error: "That picture cannot be drawn. Choose it again.",
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain("That picture cannot be drawn. Choose it again.");
    expect(view(drawn)).not.toContain('role="alert"');
  });

  it("gives no control an accessible name that says Name, Spec or Material (Spec and Name keep one field each)", () => {
    for (const html of [
      view(owners, null, { specBefore: "M2×4.3.2" }),
      view(drawn),
      view(owners, hexNut),
    ]) {
      expect(html).not.toMatch(/aria-label="[^"]*(Name|Spec|Material)/i);
      for (const name of buttons(html)) {
        expect(name).not.toMatch(/\b(Name|Spec|Material)\b/);
      }
    }
  });
});

describe("PictureField on the server", () => {
  const render = (
    typed: { name: string; spec: string; material: string },
    kind: "part" | "tool" = "part",
    choice: PictureChoice | null = null,
  ) =>
    renderToStaticMarkup(
      <PictureField
        typed={typed}
        kind={kind}
        choice={choice}
        flushKey={0}
        onChoose={() => {}}
        onUseSpec={() => {}}
      />,
    );

  it("shows the state of the values the page opens with, with no script (no gate)", () => {
    const html = render(owners);
    expect(text(html)).toContain("No picture.");
    expect(buttons(html)).toEqual([
      "M2×4×3.2",
      "M2×4.3×2",
      "Choose picture",
      "Show no picture",
    ]);
    expect(render(drawn)).toContain(
      "Drawn as: heat-set insert, M3, 5\u00a0mm across, 4\u00a0mm long, brass.",
    );
  });

  it("reads an edit form's stored choice", () => {
    expect(
      text(
        render(
          { name: "Coupling nut", spec: "M4", material: "Steel" },
          "part",
          hexNut,
        ),
      ),
    ).toContain("Chosen: hex nut, M4, steel.");
  });

  it("with nothing typed says No picture yet, and is there all the same", () => {
    const html = render({ name: "", spec: "", material: "" });
    expect(text(html)).toContain("No picture yet.");
    expect(text(html)).toContain(
      "Type the name and spec, and the picture Bindex draws shows here.",
    );
  });

  it("renders nothing for a tool", () => {
    expect(render(drawn, "tool")).toBe("");
    expect(render(drawn, "tool", hexNut)).toBe("");
  });

  it("keeps its Choose picture sheet closed", () => {
    const html = render(drawn);
    expect(html).toContain("<dialog");
    expect(html).not.toContain("data-picture-row");
  });
});
