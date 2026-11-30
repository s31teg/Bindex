import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { type EditorSession, LooseEditor } from "./loose-editor";

vi.mock("@/app/(app)/places/loose-actions", () => ({
  saveLooseListAction: async () => ({ ok: false }),
}));

const REVIEWED = "2026-11-03T10:20:00.000Z";

const reading: EditorSession = {
  id: 1,
  mode: "review",
  lines: [],
  rev: 0,
  suggestion: {
    names: [
      "Power bank",
      "USB sticks",
      "SD card",
      "Card reader",
      "Card wallet",
      "Hand cream",
    ],
    note: null,
  },
  reviewed: REVIEWED,
};

function render(session: EditorSession) {
  return renderToStaticMarkup(
    <ToastProvider>
      <LooseEditor
        open
        session={session}
        placeId="p1"
        placeName="Bin 4"
        onClose={() => {}}
        onSaved={() => {}}
      />
    </ToastProvider>,
  );
}

const checkboxes = (html: string) => [
  ...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g),
];

describe("the Add a thing field", () => {
  it("has no length limit, so a long pasted list is never cut: the sheet says what did not fit", () => {
    const html = render({ ...reading, mode: "type", suggestion: null });
    const field = /<input[^>]*type="text"[^>]*>/.exec(html)?.[0] ?? "";
    expect(field).toContain('enterKeyHint="done"');
    expect(field).not.toMatch(/maxlength/i);
  });
});

describe("M24 with a suggestion", () => {
  const html = render(reading);

  it("is the sheet 'What is in Bin 4' with the suggestion's description", () => {
    expect(html).toContain("What is in Bin 4");
    expect(html).toContain(
      "Claude suggested 6 things from the photo. Untick anything wrong or private: only ticked things are saved.",
    );
  });

  it("has a fieldset with the legend 'On the list' and one ticked checkbox per suggested name", () => {
    expect(html).toMatch(
      /<fieldset[^>]*>.*?<legend[^>]*>On the list<\/legend>/,
    );
    const boxes = checkboxes(html);
    expect(boxes).toHaveLength(6);
    for (const box of boxes) expect(box[0]).toContain('checked=""');
  });

  it("captions every row New, inside its label, so a screen reader hears name and caption", () => {
    for (const name of reading.suggestion?.names ?? []) {
      expect(html).toMatch(
        new RegExp(
          `<label[^>]*>.*?${name}</span><span[^>]*>New</span></span></label>`,
          "s",
        ),
      );
    }
  });

  it("has the 'Add a thing' field, its help and the Add button", () => {
    expect(html).toContain("Add a thing");
    expect(html).toContain(
      "Commas or new lines add several. No counts needed: type “USB sticks ×6” if you want a number.",
    );
    expect(html).toMatch(/enterkeyhint="done"/i);
    expect(html).toContain('autoCapitalize="sentences"');
    expect(html).toContain(">Add<");
  });

  it("has Cancel and Save list in the footer, both 52 px, Save list the primary", () => {
    expect(html).toMatch(
      /data-modal-footer="".*data-size="lg"[^>]*>Cancel<\/button>.*data-size="lg"[^>]*>Save list<\/button>/,
    );
    expect(html.match(/border-accent bg-accent text-on-accent/g)).toHaveLength(
      1,
    );
  });

  it("shows the note's sentence when the reading had one", () => {
    const dark = render({
      ...reading,
      suggestion: { names: ["Power bank"], note: "too_dark" },
    });
    expect(dark).toContain("The photo looks too dark to see everything.");
  });
});

describe("M24 without a suggestion", () => {
  it("'Type a list' with nothing on it: no rows, 'Nothing on the list yet.' and 'Save empty list'", () => {
    const html = render({
      id: 2,
      mode: "type",
      lines: [],
      rev: 0,
      suggestion: null,
      reviewed: null,
    });
    expect(html).toContain("Ticked things are on the list after Save list.");
    expect(checkboxes(html)).toHaveLength(0);
    expect(html).toContain("Nothing on the list yet.");
    expect(html).toContain("Save empty list");
  });

  it("'Edit list': the saved lines, all ticked, with no caption", () => {
    const html = render({
      id: 3,
      mode: "edit",
      lines: ["Power bank", "USB sticks"],
      rev: 3,
      suggestion: null,
      reviewed: null,
    });
    expect(checkboxes(html)).toHaveLength(2);
    expect(html).not.toContain(">New<");
    expect(html).not.toContain("Not seen in the photo");
    expect(html).toContain(">Save list<");
  });

  it("with a suggestion, a saved line it did not name is 'Not seen in the photo'", () => {
    const html = render({
      ...reading,
      lines: ["Hand cream", "Cables"],
      rev: 2,
    });
    expect(html).toMatch(/Cables<\/span><span[^>]*>Not seen in the photo</);
    expect(html.match(/Hand cream/g)).toHaveLength(1);
  });

  it("with more than 50 ticked, Save list is disabled and says how many to untick", () => {
    const html = render({
      id: 4,
      mode: "edit",
      lines: Array.from({ length: 65 }, (_, i) => `Thing ${i + 1}`),
      rev: 1,
      suggestion: null,
      reviewed: null,
    });
    expect(html).toContain(
      "Untick 15 to save: a list holds at most 50 things.",
    );
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save list<\/button>/);
  });
});
