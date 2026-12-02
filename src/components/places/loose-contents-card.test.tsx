import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RetryableError } from "@/components/intake/retry";
import { ToastProvider } from "@/components/ui";
import { LooseContentsCard, withLineAt } from "./loose-contents-card";
import {
  createLooseController,
  type LooseController,
} from "./loose-controller";
import type { LooseCardData, VisionState } from "./loose-model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/B4K9QX",
}));
vi.mock("@/app/(app)/places/loose-actions", () => ({
  saveLooseListAction: async () => ({ ok: false }),
  removeLooseLineAction: async () => ({ ok: false }),
  dismissSuggestionAction: async () => ({ ok: false }),
  removePlacePhotoAction: async () => ({ ok: false }),
}));

const PLACE = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "B4K9QX",
  name: "Bin 4",
};
const PHOTO_ID = "22222222-2222-4222-8222-222222222222";

const empty: LooseCardData = {
  locationId: PLACE.id,
  lines: [],
  rev: 0,
  linesUpdatedAt: null,
  linesUpdatedOn: null,
  photo: null,
  suggestion: null,
  reading: null,
  editable: true,
};
const photo = (addedAt = "2026-11-03T10:05:00.000Z") => ({
  id: PHOTO_ID,
  url: `/media/${PHOTO_ID}/full.jpg`,
  thumbUrl: `/media/${PHOTO_ID}/thumb.webp`,
  width: 1200,
  height: 900,
  addedAt,
  addedOn: "3 Nov 2026",
});
const LINES = [
  "Power bank",
  "USB sticks",
  "SD cards",
  "Card reader",
  "Hand cream",
];
const withPhoto: LooseCardData = { ...empty, photo: photo() };
const withList: LooseCardData = {
  ...empty,
  lines: LINES,
  rev: 3,
  linesUpdatedAt: "2026-11-03T10:12:00.000Z",
  linesUpdatedOn: "3 Nov 2026",
};
const both: LooseCardData = { ...withList, photo: photo() };
const suggested = (names: string[], note: "too_dark" | null = null) => ({
  names,
  note,
  photoId: PHOTO_ID,
  at: "2026-11-03T10:20:00.000Z",
  on: "3 Nov 2026",
});

function render(
  contents: LooseCardData,
  vision: VisionState = "on",
  extra: Partial<React.ComponentProps<typeof LooseContentsCard>> = {},
) {
  return renderToStaticMarkup(
    <ToastProvider>
      <LooseContentsCard
        place={PLACE}
        contents={contents}
        vision={vision}
        variant="page"
        {...extra}
      />
    </ToastProvider>,
  );
}

/** A controller in a state only the browser reaches: uploading, an upload or a reading that failed. */
function controllerIn(
  how:
    | "uploading"
    | "upload-failed"
    | "duplicate"
    | "refused"
    | "reading"
    | "read-failed"
    | "credit"
    | "elsewhere",
): Promise<LooseController> {
  const never = () => new Promise<never>(() => {});
  const failure = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status });
  const controller = createLooseController({
    placeId: PLACE.id,
    placeRef: "B4K9QX",
    placeName: PLACE.name,
    reduce: async (file) => file,
    upload: async () => {
      if (how === "uploading") return never();
      if (how === "upload-failed") throw new RetryableError("down", true);
      if (how === "duplicate") {
        throw new RetryableError("same", false, { locationId: "other" });
      }
      if (how === "refused") {
        throw new RetryableError(
          "HEIC/HEIF photos are not supported. Fix: iPhone: Settings > Camera.",
          false,
        );
      }
      return {};
    },
    fetch: (async () => {
      if (how === "reading") return never();
      if (how === "elsewhere") {
        return failure(409, {
          error: { message: "x", details: { reason: "reading" } },
        })();
      }
      if (how === "credit") {
        return failure(503, {
          error: {
            message:
              'Anthropic refused the request. It said: "Your credit balance is too low to access the Anthropic API." Press Read again, or type the list.',
            details: { reason: "api", credit: true },
          },
        })();
      }
      return failure(503, {
        error: {
          message:
            "Reading the photo took too long. Try again, or type the list.",
          details: { reason: "timeout" },
        },
      })();
    }) as unknown as typeof fetch,
    makePreview: async () => "data:image/jpeg;base64,PICTURE",
    onUploaded: () => {},
    onRead: () => {},
    onCredit: () => {},
    onLost: () => {},
  });
  const file = new File(["x"], "bin.jpg");
  const started =
    how === "uploading" ||
    how === "upload-failed" ||
    how === "duplicate" ||
    how === "refused"
      ? controller.upload(file, false)
      : controller.read();
  if (how === "uploading" || how === "reading") {
    // Let the small picture of the file be made.
    return new Promise((resolve) => setTimeout(() => resolve(controller), 0));
  }
  return started.then(() => controller);
}

/** The card itself: the sheets are closed dialogs whose content is in the markup too. */
const outsideDialogs = (html: string) =>
  html.replace(/<dialog[\s\S]*?<\/dialog>/g, "");
const buttonNames = (html: string) =>
  [
    ...outsideDialogs(html).matchAll(
      /<(?:button|a)\b[^>]*data-size="md"[^>]*>(.*?)<\/(?:button|a)>/g,
    ),
  ].map((m) => (m[1] ?? "").replace(/<[^>]+>/g, ""));
const primaries = (html: string) =>
  (outsideDialogs(html).match(/border-accent bg-accent text-on-accent/g) ?? [])
    .length;

afterEach(() => vi.unstubAllGlobals());

describe("1 · nothing yet", () => {
  const html = render(empty);
  it("is a card headed Loose contents with its sentence, Take photo, Type a list and Choose a photo instead", () => {
    expect(html).toMatch(/<h2[^>]*>Loose contents<\/h2>/);
    expect(html).toContain('id="loose"');
    expect(html).toContain(
      "Things kept here without counting: a photo, a short list of names, or both. Inventory search finds them.",
    );
    expect(buttonNames(html)).toEqual(["Take photo", "Type a list"]);
    expect(html).toContain("Choose a photo instead");
    expect(primaries(html)).toBe(0);
  });
  it("says Claude can suggest the list only when photos are read", () => {
    expect(html).toContain(
      "With a photo, Claude can suggest the list when you ask.",
    );
    expect(render(empty, "off")).not.toContain("Claude can suggest");
    expect(render(empty, "no-credit")).not.toContain("Claude can suggest");
  });
  it("has a camera input and a plain one, both hidden", () => {
    expect(html).toMatch(
      /<input[^>]*accept="image\/\*"[^>]*capture="environment"/,
    );
    expect(outsideDialogs(html).match(/type="file"/g)).toHaveLength(2);
  });
  it("has no Read button anywhere", () => {
    expect(html).not.toContain("Read the photo");
  });
});

describe("4 · photo only, a key", () => {
  const html = render(withPhoto);
  it("shows the photo in a button, its date and the sentence beside Read", () => {
    expect(html).toContain('aria-label="Open the photo of Bin 4"');
    expect(html).toContain("object-contain");
    expect(html).toContain("Photo from 3 Nov 2026");
    expect(html).toContain(
      "Read the photo sends it to Anthropic, and Claude suggests names for what it shows. Nothing is saved until you press Save list.",
    );
  });
  it("has Read the photo as the one primary, Type a list, and Retake photo as a link", () => {
    expect(buttonNames(html)).toEqual(["Read the photo", "Type a list"]);
    expect(primaries(html)).toBe(1);
    expect(html).toContain("Retake photo");
    expect(html).not.toContain("Choose a photo instead");
  });
});

describe("5 · photo only, no key", () => {
  const html = render(withPhoto, "off");
  it("says photos are not read here, has no Read button and Type a list is the primary", () => {
    expect(html).toContain(
      "Photos are not read on this server. Type what is in it.",
    );
    expect(html).not.toContain("Read the photo");
    expect(html).not.toContain("Anthropic");
    expect(buttonNames(html)).toEqual(["Type a list"]);
    expect(primaries(html)).toBe(1);
  });
});

describe("6 · photo only, no credit", () => {
  const html = render(withPhoto, "no-credit");
  it("leads with the no-credit line and Type a list, keeps Read as a secondary with its sentence", () => {
    expect(html).toContain(
      "The last reading found no credit on the Anthropic account",
    );
    expect(buttonNames(html)).toEqual(["Type a list", "Read the photo"]);
    expect(primaries(html)).toBe(1);
    expect(html).toContain("Read the photo sends it to Anthropic");
    expect(html.indexOf("found no credit")).toBeLessThan(
      html.indexOf("Read the photo sends it"),
    );
  });
});

describe("2 and 3 · uploading and upload failed", () => {
  it("shows the chosen picture at 60 % opacity with a status, and every button disabled", async () => {
    const html = render(withPhoto, "on", {
      controller: await controllerIn("uploading"),
    });
    expect(html).toContain('src="data:image/jpeg;base64,PICTURE"');
    expect(html).toContain("opacity-60");
    expect(html).toMatch(/<output[^>]*>.*Uploading the photo…/);
    const tags = [
      ...outsideDialogs(html).matchAll(/<button\b[^>]*data-size="md"[^>]*>/g),
    ].map((m) => m[0]);
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toMatch(/\sdisabled(=""|\s|>)/);
  });
  it("a network failure is an alert with Try again and Cancel", async () => {
    const html = render(empty, "on", {
      controller: await controllerIn("upload-failed"),
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain(
      "The photo was not uploaded. Check the connection, then press Try again.",
    );
    expect(buttonNames(html)).toEqual(["Try again", "Cancel"]);
  });
  it("a picture that is another place's photo says so, with Cancel only", async () => {
    const html = render(empty, "on", {
      controller: await controllerIn("duplicate"),
    });
    expect(html).toContain(
      "That picture is already the photo of another place. Take a new photo for Bin 4.",
    );
    expect(buttonNames(html)).toEqual(["Cancel"]);
  });
  it("any other refusal gives the server's words", async () => {
    const html = render(empty, "on", {
      controller: await controllerIn("refused"),
    });
    expect(html).toContain(
      "The photo was not uploaded. HEIC/HEIF photos are not supported.",
    );
    expect(buttonNames(html)).toEqual(["Cancel"]);
  });
});

describe("7 · reading", () => {
  it("says it is reading and that the suggestion waits, with the pressed button busy and Type a list still there", async () => {
    const html = render(withPhoto, "on", {
      controller: await controllerIn("reading"),
    });
    expect(html).toMatch(/<output[^>]*>.*Reading the photo…/);
    expect(html).toContain(
      "Sent to Anthropic. It can take up to a minute. You can leave this page: the suggestion waits here.",
    );
    expect(html).toMatch(/aria-busy="true"[^>]*>(<svg.*?<\/svg>)?Reading…/);
    expect(html).toContain("Type a list");
  });
  it("shows the same on load when the server holds a claim", () => {
    const html = render({
      ...withPhoto,
      reading: { startedAt: "2026-11-03T10:19:00.000Z" },
    });
    expect(html).toContain("Reading the photo…");
    expect(html).not.toContain("Read the photo sends");
  });
  it("a 409 says another device is reading and offers Check again", async () => {
    const html = render(withPhoto, "on", {
      controller: await controllerIn("elsewhere"),
    });
    expect(html).toContain(
      "This photo is already being read on another device or tab. The suggestion appears here when it is ready.",
    );
    expect(buttonNames(html)).toContain("Check again");
  });
  it("the 409 sentence is a status (an output), so a screen reader hears it", async () => {
    const html = render(withPhoto, "on", {
      controller: await controllerIn("elsewhere"),
    });
    expect(html).toMatch(
      /<output[^>]*>(?:(?!<\/output>)[\s\S])*This photo is already being read on another device or tab/,
    );
  });
});

describe("8 · suggestion waiting", () => {
  it("says how many things and when, that nothing is saved, with Review the suggestion and Dismiss", () => {
    const html = render({
      ...withPhoto,
      suggestion: suggested(["a", "b", "c", "d", "e", "f"]),
    });
    expect(html).toContain(
      "Claude suggested 6 things from this photo on 3 Nov 2026. Nothing is saved yet.",
    );
    expect(buttonNames(html)).toEqual(["Review the suggestion", "Dismiss"]);
    expect(primaries(html)).toBe(1);
  });
  it("adds the note's sentence", () => {
    const html = render({
      ...withPhoto,
      suggestion: suggested(["a"], "too_dark"),
    });
    expect(html).toContain("The photo looks too dark to see everything.");
  });
  it("with no names says so and leads with Type a list", () => {
    const html = render({ ...withPhoto, suggestion: suggested([]) });
    expect(html).toContain("Claude could not name anything in this photo.");
    expect(html).toContain("Retake it, or type the list.");
    expect(buttonNames(html)).toEqual(["Type a list", "Dismiss"]);
  });
});

describe("9 · reading failed", () => {
  it("is an alert with the reader's sentence, Read again and Type a list (the primary)", async () => {
    const html = render(withPhoto, "on", {
      controller: await controllerIn("read-failed"),
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain(
      "Reading the photo took too long. Try again, or type the list.",
    );
    expect(buttonNames(html)).toEqual(["Read again", "Type a list"]);
    expect(primaries(html)).toBe(1);
    // The button sends the photo out: the sentence says so beside it.
    expect(html).toContain("Read the photo sends it to Anthropic");
  });
  it("after a credit failure keeps the alert with the sentence that says to press Read again", async () => {
    const html = render(withPhoto, "on", {
      controller: await controllerIn("credit"),
    });
    expect(html).toContain(
      "Your credit balance is too low to access the Anthropic API.",
    );
    expect(html).toContain("Press Read again, or type the list.");
  });
});

describe("10 · list only", () => {
  const html = render(withList);
  it("is a list named for the place, rows that open a sheet, and Not counted with the date", () => {
    expect(html).toContain('aria-label="Loose contents of Bin 4"');
    for (const line of LINES) expect(html).toContain(line);
    expect(html.match(/data-loose-row="/g)).toHaveLength(5);
    expect(
      html.match(/aria-haspopup="dialog"/g)?.length,
    ).toBeGreaterThanOrEqual(5);
    expect(html).toContain("Not counted · updated 3 Nov 2026");
  });
  it("offers Edit list, Take photo and Choose a photo instead", () => {
    expect(buttonNames(html)).toEqual(["Edit list", "Take photo"]);
    expect(html).toContain("Choose a photo instead");
    expect(primaries(html)).toBe(0);
  });
  it("holds all but 8 behind 'Show all 14'", () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => `Thing ${i + 1}`);
    const long = render({ ...withList, lines: fourteen });
    expect(long.match(/data-loose-row="/g)).toHaveLength(8);
    expect(long).toContain("Show all 14");
    expect(long).not.toContain("Thing 9");
  });
  it("draws no quantity, stock glyph or chip beside a name", () => {
    expect(html).not.toMatch(
      /data-stock|LOW|OUT|aria-label="Low|aria-label="Out/,
    );
  });
});

describe("11 · photo and list", () => {
  it("shows both, and 'This photo is newer than the list.' makes Read the primary", () => {
    const newer = render({ ...both, photo: photo("2026-11-04T09:00:00.000Z") });
    expect(newer).toContain("This photo is newer than the list.");
    expect(buttonNames(newer)).toEqual(["Edit list", "Read the photo"]);
    expect(primaries(newer)).toBe(1);
    const same = render(both);
    expect(same).not.toContain("This photo is newer than the list.");
    expect(primaries(same)).toBe(0);
    expect(same).toContain("Retake photo");
  });
  it("with no key: no Read button and no sentence about Anthropic", () => {
    const html = render(both, "off");
    expect(html).not.toContain("Read the photo");
    expect(html).not.toContain("Anthropic");
    expect(buttonNames(html)).toEqual(["Edit list"]);
  });
  it("with no credit: the line of state 6 above the sentence, Read secondary", () => {
    const html = render(both, "no-credit");
    expect(html).toContain("found no credit");
    expect(buttonNames(html)).toEqual(["Edit list", "Read the photo"]);
    expect(primaries(html)).toBe(0);
  });
});

describe("12 · archived", () => {
  const html = render({ ...both, editable: false });
  it("shows the photo and the list as plain text, and says to unarchive", () => {
    expect(html).toContain('aria-label="Open the photo of Bin 4"');
    expect(html).toContain("Power bank");
    expect(html).toContain("Unarchive Bin 4 to change its photo or list.");
  });
  it("names the archived place above it, not the place itself", () => {
    const inside = render({ ...both, editable: false, archivedName: "Crate" });
    expect(inside).toContain("Unarchive Crate to change its photo or list.");
    expect(inside).not.toContain("Unarchive Bin 4");
  });
  it("carries no sheet that adds: not the line sheet with its Make it an item address, which no row can open here", () => {
    expect(html).not.toContain("Make it an item");
    expect(html).not.toContain("/inventory/new");
    expect(render({ ...both, editable: true })).toContain("Make it an item");
  });
  it("has no button of the card and no row that opens a sheet", () => {
    expect(buttonNames(html)).toEqual([]);
    expect(html).not.toContain("Take photo");
    expect(html).not.toContain("Edit list");
    expect(html).not.toContain("Retake photo");
    // The list rows are plain text.
    expect(html.match(/data-loose-row="/g)).toHaveLength(5);
    expect(html).not.toMatch(/<button[^>]*data-loose-row/);
  });
});

describe("found lines", () => {
  const html = render(both, "on", { find: "power bank" });
  it("marks the found line as the found thing, with the 8 px square and 'Found: ' for a screen reader", () => {
    expect(html).toContain('aria-current="true"');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toContain("bg-accent-quiet");
    expect(html).toContain("data-row-marker");
    expect(html).toContain('<span class="sr-only">Found: </span>Power bank');
  });
  it("marks nothing without a search", () => {
    const plain = render(both);
    expect(plain).not.toContain("aria-current");
    expect(plain).not.toContain("Found: ");
  });
  it("finds 'powerbank' in 'Power bank'", () => {
    expect(render(both, "on", { find: "powerbank" })).toContain(
      'aria-current="true"',
    );
  });
});

describe("the drawer's own card", () => {
  it("takes its own eyebrow", () => {
    expect(
      render(empty, "on", { eyebrow: "Loose contents of Drawer 2" }),
    ).toMatch(/<h2[^>]*>Loose contents of Drawer 2<\/h2>/);
  });
});

describe("a card that leads its page, and a quiet one (a bag's page, a storage box's page)", () => {
  it("lead: an empty card has Take photo as its one primary", () => {
    const html = render(empty, "on", { lead: true });
    expect(buttonNames(html)).toEqual(["Take photo", "Type a list"]);
    expect(primaries(html)).toBe(1);
    expect(html).toMatch(
      /border-accent bg-accent text-on-accent[^>]*>(?:<[^>]+>)*[^<]*(?:<[^>]+>)*Take photo/,
    );
  });

  it("lead does not change a card that holds something", () => {
    expect(primaries(render(withPhoto, "on", { lead: true }))).toBe(
      primaries(render(withPhoto)),
    );
  });

  it("quiet: every button is secondary, whatever the state, and it wins over lead", () => {
    expect(primaries(render(empty, "on", { quiet: true }))).toBe(0);
    expect(primaries(render(empty, "on", { quiet: true, lead: true }))).toBe(0);
    expect(primaries(render(withPhoto, "on", { quiet: true }))).toBe(0);
    expect(primaries(render(withPhoto, "off", { quiet: true }))).toBe(0);
  });

  it("without either, an empty card has no primary, as before", () => {
    expect(primaries(render(empty))).toBe(0);
  });
});

describe("the bin-card variant", () => {
  const bin = (contents: LooseCardData, vision: VisionState = "on") =>
    render(contents, vision, { variant: "bin-card" });

  it("begins with the caps label and, with nothing, offers Take photo and Type a list that name the bin", () => {
    const html = bin(empty);
    expect(html).toMatch(/<h3[^>]*>Loose contents<\/h3>/);
    expect(html).not.toContain('id="loose"');
    expect(html).toContain('aria-label="Take photo of Bin 4"');
    expect(html).toContain('aria-label="Type a list for Bin 4"');
    expect(html).not.toContain("Choose a photo instead");
    expect(html).not.toContain("Things kept here without counting");
    expect(primaries(html)).toBe(0);
  });

  it("with something: a 96 px photo in a button, up to three names, 'and 2 more' and 'Not counted'", () => {
    const html = bin(both);
    expect(html).toContain('aria-label="Open the photo of Bin 4"');
    expect(html).toContain("size-24");
    expect(html).toContain(`/media/${PHOTO_ID}/thumb.webp`);
    expect(html).toContain("Power bank");
    expect(html).toContain("USB sticks");
    expect(html).toContain("SD cards");
    expect(html).not.toContain("Card reader");
    expect(html).toContain("and 2 more");
    expect(html).toContain(">Not counted<");
    expect(html).toContain('aria-label="Edit list of Bin 4"');
    expect(html).toContain('aria-label="Retake photo of Bin 4"');
  });

  it("with no photo shows the lines alone", () => {
    const html = bin(withList);
    expect(html).not.toContain("size-24");
    expect(html).toContain("Power bank");
    expect(html).toContain('aria-label="Edit list of Bin 4"');
  });

  it("every button is secondary and carries the bin in its name, in every reading state", async () => {
    const states: [string, string][] = [
      [bin(withPhoto), "Read the photo of Bin 4"],
      [bin(withPhoto, "no-credit"), "Read the photo of Bin 4"],
      [
        bin({ ...withPhoto, suggestion: suggested(["a"]) }),
        "Review the suggestion for Bin 4",
      ],
      [
        bin({ ...both, photo: photo("2026-11-04T09:00:00.000Z") }),
        "Read the photo of Bin 4",
      ],
      [
        render(withPhoto, "on", {
          variant: "bin-card",
          controller: await controllerIn("read-failed"),
        }),
        "Read again for Bin 4",
      ],
    ];
    for (const [html, name] of states) {
      expect(html).toContain(`aria-label="${name}"`);
      expect(primaries(html), name).toBe(0);
    }
  });

  it("keeps the sentence beside Read every time the button shows", () => {
    expect(bin(withPhoto)).toContain("Read the photo sends it to Anthropic");
    expect(bin(both)).toContain("Read the photo sends it to Anthropic");
    expect(bin(withPhoto, "off")).not.toContain("Anthropic");
  });
});

describe("nothing here reads a photo by itself", () => {
  it("rendering every state, with a fetch in place, makes no request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const contents of [
      empty,
      withPhoto,
      withList,
      both,
      { ...both, editable: false },
    ]) {
      for (const vision of ["on", "off", "no-credit"] as const) {
        render(contents, vision);
        render(contents, vision, { variant: "bin-card" });
      }
    }
    render({
      ...withPhoto,
      reading: { startedAt: "2026-11-03T10:19:00.000Z" },
    });
    render({ ...withPhoto, suggestion: suggested(["a"]) });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("withLineAt (Undo of a removed line)", () => {
  it("puts the line back at its old index, clamped to the list", () => {
    expect(withLineAt(["a", "c"], 1, "b")).toEqual(["a", "b", "c"]);
    expect(withLineAt(["a"], 9, "z")).toEqual(["a", "z"]);
    expect(withLineAt(["a"], -1, "z")).toEqual(["z", "a"]);
  });
});
