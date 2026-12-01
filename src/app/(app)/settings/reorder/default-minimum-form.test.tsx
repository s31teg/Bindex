import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MIN_QTY_ERROR,
  DEFAULT_MIN_QTY_HELP,
  type LowPreview,
} from "@/lib/default-minimum";
import { DefaultMinimumForm, DefaultMinimumView } from "./default-minimum-form";

vi.mock("./actions", () => ({
  saveDefaultMinimumAction: async () => ({ ok: false }),
}));

// The sample data: 3 items low by their own minimum, and four parts with no
// minimum of their own at 5, 9, 9 and 10, and one at 12.
const preview: LowPreview = {
  lowByOwnMinimum: 3,
  partsWithNoMinimum: [
    { quantity: 5, count: 1 },
    { quantity: 9, count: 2 },
    { quantity: 10, count: 1 },
    { quantity: 12, count: 1 },
  ],
};

const form = (stored: number | null) =>
  renderToStaticMarkup(
    <DefaultMinimumForm stored={stored} preview={preview} />,
  );

const view = (
  text: string,
  stored: number | null,
  extra: Partial<Parameters<typeof DefaultMinimumView>[0]> = {},
) =>
  renderToStaticMarkup(
    <DefaultMinimumView
      text={text}
      onTextChange={() => {}}
      stored={stored}
      preview={preview}
      onSave={() => {}}
      {...extra}
    />,
  );

const saveButton = (html: string) =>
  html.match(
    /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Sav(?:e|ing…)<\/button>/,
  )?.[0] ?? "";
/** The markup writes an apostrophe as an entity. */
const escaped = (text: string) => text.replaceAll("'", "&#x27;");
/** The preview: the first line of the field's description. "" when there is none (the field shows its error instead). */
const previewLine = (html: string) =>
  html.match(
    /<span class="type-small mb-2 block text-ink">([^<]*)<\/span>/,
  )?.[1] ?? "";
/** The one polite live region, always in the markup: its text, or null when there is none. */
const announcement = (html: string) =>
  html.match(
    /<span class="sr-only" aria-live="polite" data-preview-announcement="true">([^<]*)<\/span>/,
  )?.[1] ?? null;

describe("Reorder settings card, at rest", () => {
  it("unset: the eyebrow, a labelled empty field, its help, the count, and a held Save", () => {
    const html = form(null);
    expect(html).toContain(">Default minimum</h2>");
    const label = html.match(/<label[^>]*for="([^"]+)"[^>]*>/);
    expect(label).not.toBeNull();
    expect(html).toContain(`id="${label?.[1]}"`);
    expect(html).toContain(">Parts are low at or below</label>");
    expect(html).toContain(escaped(DEFAULT_MIN_QTY_HELP));
    expect(html).toMatch(/name="defaultMinQty"[^>]*value=""/);
    expect(previewLine(html)).toBe("3 items low now.");
    const button = saveButton(html);
    expect(button).toContain('aria-disabled="true"');
    expect(button).not.toMatch(/\sdisabled(=|\s|>)/);
    expect(button).toContain(" h-11 ");
    expect(html).not.toContain('role="alert"');
  });

  it("set to 10: the number in the field, and how many are low by the default", () => {
    const html = form(10);
    expect(html).toMatch(/name="defaultMinQty"[^>]*value="10"/);
    expect(previewLine(html)).toBe("7 items low now, 4 by the default.");
    expect(saveButton(html)).toContain('aria-disabled="true"');
  });

  it("the field is numeric, mono and 16 px, with no placeholder, and Return says done", () => {
    const html = form(null);
    const input =
      html.match(/<input\b[^>]*name="defaultMinQty"[^>]*>/)?.[0] ?? "";
    expect(input).toContain('inputMode="numeric"');
    expect(input).toContain('enterKeyHint="done"');
    expect(input).toContain("type-mono-field");
    expect(input).not.toContain("placeholder");
    // A 48 px field; the page's wrapper keeps it to 240 px from 1024 px.
    expect(input).toContain("h-12");
    expect(html).toContain("lg:max-w-60");
  });

  it("says the count right under the field, ahead of the help, as part of the field's own description", () => {
    const html = form(null);
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(html).toContain(`<p id="${describedBy}"`);
    const description = html.slice(html.indexOf(`<p id="${describedBy}"`));
    expect(description.indexOf("3 items low now.")).toBeGreaterThan(-1);
    expect(description.indexOf("3 items low now.")).toBeLessThan(
      description.indexOf("Applies to every part"),
    );
    // The field comes first, so nothing but the field's own description lies between it and the count.
    expect(html.indexOf("<input")).toBeLessThan(
      html.indexOf("3 items low now."),
    );
    expect(html.indexOf("3 items low now.")).toBeLessThan(
      html.indexOf("<button"),
    );
  });

  it("keeps the field to 240 px from 1024 px but lets the preview and the help use the card's width up to a comfortable line (L1)", () => {
    const html = form(10);
    const input =
      html.match(/<input\b[^>]*name="defaultMinQty"[^>]*>/)?.[0] ?? "";
    // The input alone carries the 240 px.
    expect(input).toContain("lg:max-w-60");
    // The wrapper that holds the label, the preview and the help does not.
    const wrapper = html.match(/<div class="([^"]*)"><label/)?.[1] ?? "";
    expect(wrapper).toContain("lg:max-w-prose");
    expect(wrapper).not.toContain("lg:max-w-60");
    expect(wrapper).toContain("w-full");
    // The count and the help are inside that wrapper, in the field's own description, still polite and linked.
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    const help = html.match(
      new RegExp(`<p id="${describedBy}"[^>]*>([\\s\\S]*?)</p>`),
    )?.[1];
    expect(help).not.toContain("aria-live");
    expect(help).toContain("7 items low now, 4 by the default.");
    expect(help).toContain("Applies to every part");
    // Below 1024 px nothing is capped: the phone's field and lines are the card's width.
    expect(wrapper).not.toMatch(/(^|\s)max-w-/);
    expect(input).not.toMatch(/(^|\s)max-w-/);
  });

  it("keeps one polite live region mounted whatever the entry is, so a change of the count is announced", () => {
    for (const [text, stored, said] of [
      ["", null, "3 items low now."],
      ["10", 10, "7 items low now, 4 by the default."],
      ["10", null, "With 10, 7 items would be low, against 3 now."],
      ["0", null, ""],
      ["1,000", 10, ""],
    ] as const) {
      const html = view(text, stored);
      expect(html.split("aria-live")).toHaveLength(2);
      expect(announcement(html), `${text} / ${stored}`).toBe(said);
      // The visible preview is not the live region (said twice otherwise).
      expect(previewLine(html)).toBe(said);
    }
  });

  it("is not a <form>: Return in the field sends nothing", () => {
    expect(form(null)).not.toContain("<form");
  });

  it("Save is the one primary button, not full width", () => {
    const button = saveButton(form(null));
    expect(button).toContain("bg-accent");
    expect(button).not.toContain("w-full");
    expect(button).not.toContain("block");
  });
});

describe("Reorder settings card, as the number is typed", () => {
  it("a new number: what it would do against now, and Save ready", () => {
    const html = view("10", null);
    expect(previewLine(html)).toBe(
      "With 10, 7 items would be low, against 3 now.",
    );
    expect(saveButton(html)).not.toContain('aria-disabled="true"');
  });

  it("emptied while set: with no default, and Save ready", () => {
    const html = view("", 10);
    expect(previewLine(html)).toBe(
      "With no default, 3 items would be low, against 7 now.",
    );
    expect(saveButton(html)).not.toContain('aria-disabled="true"');
  });

  it("not a valid number: the error under the field, an empty preview, Save held", () => {
    for (const text of ["0", "1.5", "10 pcs", "1,000", "1000000001"]) {
      const html = view(text, null);
      expect(html).toContain(DEFAULT_MIN_QTY_ERROR);
      expect(html).toContain('aria-invalid="true"');
      expect(previewLine(html)).toBe("");
      expect(saveButton(html)).toContain('aria-disabled="true"');
    }
  });

  it("the field's error is the only place the error is said, and it replaces the help", () => {
    const html = view("0", null);
    expect(html.split(DEFAULT_MIN_QTY_ERROR)).toHaveLength(2);
    expect(html).not.toContain(escaped(DEFAULT_MIN_QTY_HELP));
  });

  it("the typed number equal to the stored one is at rest and held", () => {
    const html = view("10", 10);
    expect(previewLine(html)).toBe("7 items low now, 4 by the default.");
    expect(saveButton(html)).toContain('aria-disabled="true"');
  });
});

describe("Reorder settings card, saving and the answer", () => {
  it("while saving, Save says so, keeps its place and is not natively disabled", () => {
    const button = saveButton(view("10", null, { busy: true }));
    expect(button).toContain("Saving…");
    expect(button).toContain('aria-disabled="true"');
    expect(button).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("the note after a save, with its link, and a failure in an alert", () => {
    const ok = view("10", 10, {
      note: {
        tone: "ok",
        text: "Saved. Parts with no minimum of their own are low at or below 10.",
        link: { href: "/inventory?filter=low", label: "Show what is low" },
      },
    });
    expect(ok).toContain('role="status"');
    expect(ok).toContain(
      "Saved. Parts with no minimum of their own are low at or below 10.",
    );
    expect(ok).toContain('href="/inventory?filter=low"');
    expect(ok).toContain(">Show what is low</a>");
    const fail = view("10", null, {
      note: {
        tone: "fail",
        text: "Could not reach Bindex. Check your connection, then try again.",
      },
    });
    expect(fail).toContain('role="alert"');
    expect(fail).toContain("Could not reach Bindex.");
  });
});
