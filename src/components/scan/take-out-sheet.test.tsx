import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isAriaDisabled, isDisabled } from "@/components/ui/test-utils";
import {
  archivedItemView,
  archivedPlaceView,
  b2EmptiedView,
  fromB2,
  fromBag2,
  noneView,
  noPlaceView,
  oneView,
  takeView,
  toolView,
  twoView,
} from "./take-out-fixtures";
import {
  openTake,
  stepTake,
  type TakeEvent,
  type TakeState,
} from "./take-out-model";
import { TakeOutFrame, type TakeOutFrameProps } from "./take-out-sheet";

vi.mock("@/app/(app)/scan/actions", () => ({
  takeOutStock: async () => ({ ok: false }),
  takeOutViewAction: async () => ({ ok: false }),
  undoFromScan: async () => ({ ok: false }),
}));

const noop = () => {};

function frame(
  state: TakeState,
  over: Partial<TakeOutFrameProps> = {},
): string {
  return renderToStaticMarkup(
    <TakeOutFrame
      open
      onClose={noop}
      state={state}
      onAmount={noop}
      onOverMax={noop}
      onPlace={noop}
      onPress={noop}
      {...over}
    />,
  );
}

const run = (state: TakeState, ...events: TakeEvent[]) =>
  events.reduce(stepTake, state);
const amount = (value: number): TakeEvent => ({ type: "amount", value });
const typedOut: TakeEvent = { type: "over", value: true };
const press: TakeEvent = { type: "press" };

/** The text of the markup: tags dropped, white space folded. */
const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const tag = (html: string, pattern: RegExp) => html.match(pattern)?.[0] ?? "";
const footer = (html: string) =>
  html.match(/data-modal-footer=""[^>]*>([\s\S]*)<\/div><\/dialog>/)?.[1] ?? "";
const confirm = (html: string) =>
  tag(html, /<button[^>]*data-take="confirm"[^>]*>[^<]*/);
const status = (html: string) =>
  tag(html, /<div data-take="status"[^>]*>[\s\S]*?<\/div>/);
const minus = (html: string) =>
  tag(html, /<button[^>]*aria-label="One fewer"[^>]*>/);
const plus = (html: string) =>
  tag(html, /<button[^>]*aria-label="One more"[^>]*>/);
const input = (html: string) => tag(html, /<input[^>]*role="spinbutton"[^>]*>/);
const primaries = (html: string) =>
  html.match(/<(?:button|a)[^>]*border-accent bg-accent[^>]*>/g) ?? [];

describe("the Take out sheet, opened", () => {
  const html = frame(openTake(oneView));

  it("is a sheet named Take out, with the part as a link to its page", () => {
    expect(html).toContain('data-modal="sheet"');
    expect(html).toMatch(/<h2[^>]*>Take out<\/h2>/);
    expect(html).toContain('aria-label="Open Heat-set insert M3×5×4"');
    expect(html).toContain('href="/i/7K2Q9X"');
  });

  it("says where it comes from, in one sentence for a screen reader and drawn in large type", () => {
    expect(html).toContain(">Comes from</p>");
    expect(html).not.toContain("Goes in");
    expect(html).toContain(
      "Comes from Box 01, B2. Office / Shelf A / Box 01 / B2.",
    );
    expect(html).toContain('aria-label="Show on the map: Box 01 / B2"');
  });

  it("says how many are at that place, with the part's own stock state", () => {
    expect(words(html)).toContain("132 in B2 now");
    expect(html).toContain('aria-label="In stock"');
  });

  it("draws no chips for one place", () => {
    expect(html).not.toContain('data-take="chips"');
    expect(html).not.toContain("Where it comes from");
    expect(html).not.toContain("Another place");
  });

  it("draws the stepper at 1 with a minimum of 1 and the count there as its maximum", () => {
    expect(html).toContain("How many to take out");
    const field = input(html);
    expect(field).toContain('aria-valuemin="1"');
    expect(field).toContain('aria-valuemax="132"');
    expect(field).toContain('aria-valuenow="1"');
    expect(field).toContain('value="1"');
    expect(html).toMatch(/<label for="[^"]+">How many to take out<\/label>/);
    expect(field).not.toContain("aria-invalid");
  });

  it("makes minus unavailable at 1 and plus unavailable at what is there, never disabled", () => {
    expect(isAriaDisabled(minus(html))).toBe(true);
    expect(isDisabled(minus(html))).toBe(false);
    expect(isAriaDisabled(plus(html))).toBe(false);
    const top = frame(run(openTake(oneView), amount(132)));
    expect(isAriaDisabled(plus(top))).toBe(true);
    expect(isDisabled(plus(top))).toBe(false);
    expect(isAriaDisabled(minus(top))).toBe(false);
    expect(confirm(top)).toContain("Take out 132");
  });

  it("has exactly one primary, in the footer: Take out 1, large, available", () => {
    expect(primaries(html)).toHaveLength(1);
    const button = confirm(html);
    expect(button).toContain('data-size="lg"');
    expect(button).toContain("Take out 1");
    expect(isAriaDisabled(button)).toBe(false);
    expect(footer(html)).toContain('data-take="confirm"');
  });

  it("has an empty status line that takes no room", () => {
    const line = status(html);
    expect(line).toContain('role="status"');
    expect(line).toContain('aria-atomic="true"');
    expect(line).toContain('tabindex="-1"');
    expect(line).not.toContain("mb-2");
    expect(line).not.toContain("min-h-11");
    expect(line).toMatch(/><\/div>$/);
  });

  it("takes the number the person set into the primary's words", () => {
    expect(confirm(frame(run(openTake(oneView), amount(3))))).toContain(
      "Take out 3",
    );
  });
});

describe("the places", () => {
  const html = frame(openTake(twoView));

  it("offers every place that holds some, as a group named Where it comes from", () => {
    const chips = tag(html, /<div data-take="chips"[\s\S]*?<\/fieldset>/);
    expect(chips).toContain("<legend");
    expect(chips).toContain("Where it comes from");
    expect(chips).toContain('aria-label="Box 01 / B2, 132"');
    expect(chips).toContain('aria-label="Box 07 / Bag 2, 40"');
    expect(chips).not.toContain("Another place");
  });

  it("marks the chosen one pressed and ink-filled, never blue", () => {
    const chosen = tag(
      html,
      /<button[^>]*aria-label="Box 01 \/ B2, 132"[^>]*>/,
    );
    const other = tag(
      html,
      /<button[^>]*aria-label="Box 07 \/ Bag 2, 40"[^>]*>/,
    );
    expect(chosen).toContain('aria-pressed="true"');
    expect(chosen).toContain("bg-inverse");
    expect(chosen).not.toContain("bg-accent");
    expect(other).toContain('aria-pressed="false"');
  });

  it("follows the chosen place: its count, its words, its limit", () => {
    const bag = frame(
      run(openTake(twoView), {
        type: "place",
        locationId: fromBag2().locationId,
      }),
    );
    expect(words(bag)).toContain("40 in Bag 2 now");
    expect(bag).toContain("Comes from Box 07, Bag 2.");
    expect(input(bag)).toContain('aria-valuemax="40"');
    expect(
      tag(bag, /<button[^>]*aria-label="Box 07 \/ Bag 2, 40"[^>]*>/),
    ).toContain('aria-pressed="true"');
  });

  it("draws the stepper anew for another count: a change of place or of the count there changes its limit", () => {
    expect(input(frame(openTake(takeView([fromB2(132)]))))).toContain(
      'aria-valuemax="132"',
    );
    expect(input(frame(openTake(takeView([fromB2(200)]))))).toContain(
      'aria-valuemax="200"',
    );
  });

  it("draws the chips locked as they were: buttons with a pressed state that do nothing, and the stepper disabled", () => {
    const taking = frame(run(openTake(twoView), amount(3), press));
    expect(taking).toContain('data-take="chips"');
    expect(taking).toContain('aria-current="true"');
    expect(taking).not.toContain('aria-pressed="');
    expect(isDisabled(minus(taking))).toBe(true);
    expect(isDisabled(plus(taking))).toBe(true);
    expect(isDisabled(input(taking))).toBe(true);
    // and the same while an answer is unknown
    const lost = frame(
      run(openTake(twoView), amount(3), press, {
        type: "unknown",
        text: "No answer.",
      }),
    );
    expect(lost).toContain('aria-current="true"');
    expect(isDisabled(input(lost))).toBe(true);
  });
});

describe("a press that is on its way", () => {
  const taking = frame(run(openTake(oneView), amount(3), press));

  it("says Taking out…, busy and unavailable but not disabled, so focus stays", () => {
    const button = confirm(taking);
    expect(button).toContain("Taking out…");
    expect(isAriaDisabled(button)).toBe(true);
    expect(isDisabled(button)).toBe(false);
  });
});

describe("a number out of range", () => {
  const html = frame(run(openTake(oneView), typedOut));

  it("says so in words and leaves the primary unavailable, not disabled", () => {
    expect(html).toContain('role="alert"');
    expect(html).toContain("Enter an amount from 1 to 132.");
    // The field's own invalid mark is the stepper's state, set by typing: it is proved in the browser.
    const button = confirm(html);
    expect(button).toContain(">Take out");
    expect(button).not.toContain("Take out 1");
    expect(isAriaDisabled(button)).toBe(true);
    expect(isDisabled(button)).toBe(false);
  });

  it("with one there, says the only number", () => {
    const one = frame(run(openTake(takeView([fromB2(1)])), typedOut));
    expect(one).toContain("Only 1 is in B2: enter 1.");
  });

  it("is not said for a number that is in range", () => {
    expect(frame(openTake(oneView))).not.toContain("Enter an amount from");
  });
});

describe("an answer the sheet shows in its status line", () => {
  const refused = run(openTake(oneView), amount(3), press, {
    type: "refused",
    message: "Only 2 in Office / Shelf A / Box 01 / B2",
  });
  const html = frame(refused);

  it("is an ink alert, never green: no green fill, no Check", () => {
    const line = status(html);
    expect(line).toContain('role="alert"');
    expect(line).toContain("Only 2 in Office / Shelf A / Box 01 / B2");
    expect(line).toContain("font-semibold");
    expect(line).toContain("mb-2");
    expect(html).not.toContain("bg-ok-fill");
    expect(html).not.toContain("lucide-check");
  });

  it("an answer that is not known locks the number and says why, and the primary sends the same number again", () => {
    const lost = frame(
      run(openTake(oneView), amount(3), press, {
        type: "unknown",
        text: "No answer from Bindex.",
      }),
    );
    expect(lost).toContain(
      "Kept as it was until Bindex answers, so it is not taken twice.",
    );
    expect(isDisabled(input(lost))).toBe(true);
    expect(status(lost)).toContain('role="alert"');
    expect(confirm(lost)).toContain("Take out 3");
    expect(isAriaDisabled(confirm(lost))).toBe(false);
  });
});

describe("a sheet that cannot act", () => {
  const states: [string, TakeState, string][] = [
    [
      "none there",
      openTake(noneView),
      "There are none in Box 01 / B2 to take out.",
    ],
    [
      "an archived part",
      openTake(archivedItemView),
      "Heat-set insert M3×5×4 is archived. Restore it from its page to take stock out.",
    ],
    [
      "an archived place",
      openTake(takeView([fromB2(5, { archived: true })])),
      "Box 01 / B2 is archived or inside an archived place, so nothing can be taken out of it.",
    ],
    [
      "no place yet",
      openTake(noPlaceView),
      "Wing nut M6 has no place yet, so there is nothing to take out.",
    ],
  ];

  for (const [name, state, sentence] of states) {
    it(`${name}: no stepper, the reason beside the button from the start, the button kept but unavailable`, () => {
      const html = frame(state);
      expect(html).not.toContain('role="spinbutton"');
      expect(html).not.toContain("How many to take out");
      const line = status(html);
      expect(line).toContain('role="status"');
      expect(line).toContain(sentence);
      expect(line).not.toContain("font-semibold");
      expect(line).toContain("mb-2");
      const button = confirm(html);
      expect(button).toContain(">Take out");
      expect(button).not.toMatch(/Take out \d/);
      expect(isAriaDisabled(button)).toBe(true);
      expect(isDisabled(button)).toBe(false);
      expect(primaries(html)).toHaveLength(1);
    });
  }

  it("a press makes the reason the alert", () => {
    const html = frame(run(openTake(noneView), press));
    expect(status(html)).toContain('role="alert"');
    expect(status(html)).toContain(
      "There are none in Box 01 / B2 to take out.",
    );
  });

  it("an archived part draws no chips even with two places", () => {
    const html = frame(
      openTake(takeView([fromB2(), fromBag2()], { item: { archived: true } })),
    );
    expect(html).not.toContain('data-take="chips"');
  });

  it("no place yet says No place yet, draws no quantity line and no link", () => {
    const html = frame(openTake(noPlaceView));
    expect(html).toContain("No place yet");
    expect(html).toContain(">Comes from</p>");
    expect(html).not.toContain(" now");
    expect(html).not.toContain("Show on the map");
  });

  it("none here any more with some elsewhere: the chosen chip shows 0, the sentence names the other place, and the part is still in stock", () => {
    const html = frame(openTake(b2EmptiedView));
    expect(html).toContain('aria-label="Box 01 / B2, 0"');
    expect(html).toContain('aria-label="Box 07 / Bag 2, 40"');
    expect(
      tag(html, /<button[^>]*aria-label="Box 01 \/ B2, 0"[^>]*>/),
    ).toContain('aria-pressed="true"');
    expect(status(html)).toContain(
      "There are none in Box 01 / B2 to take out. Choose Box 07 / Bag 2 above: it has 40.",
    );
    expect(words(html)).toContain("0 in B2 now");
    expect(html).toContain('aria-label="In stock"');
    // No OUT chip: the part is in stock somewhere.
    expect(html).not.toContain('aria-label="Out"');
    expect(html).not.toMatch(/>Out</);
  });

  it("a part that is out everywhere does show the out chip", () => {
    const html = frame(openTake(noneView));
    expect(words(html)).toContain("0 in B2 now");
    expect(words(html)).toContain("Out");
  });

  it("the archived fullest place points to the place that holds some", () => {
    const html = frame(openTake(archivedPlaceView));
    expect(status(html)).toContain(
      "so nothing can be taken out of it. Choose Box 07 / Bag 2 above: it has 40.",
    );
    expect(html).toContain('data-take="chips"');
  });
});

describe("a tool with one there", () => {
  const html = frame(openTake(toolView));

  it("has both buttons unavailable, a limit of 1, and Take out 1 available", () => {
    expect(isAriaDisabled(minus(html))).toBe(true);
    expect(isAriaDisabled(plus(html))).toBe(true);
    expect(input(html)).toContain('aria-valuemax="1"');
    expect(confirm(html)).toContain("Take out 1");
    expect(isAriaDisabled(confirm(html))).toBe(false);
    expect(html).toContain('aria-label="Open Deburring tool"');
  });
});

describe("a reader's scan while the sheet is open", () => {
  const scan: TakeEvent = { type: "notice", text: "5012345678900" };
  const sentence = "Scanned 5012345678900. Take out or close this one first.";

  it("on an empty line is the line, in ink", () => {
    const line = status(frame(run(openTake(oneView), scan)));
    expect(line).toContain('role="status"');
    expect(line).toContain(sentence);
    expect(line).not.toContain("font-semibold");
  });

  it("after a blocked reason is said after it, in the same ink region", () => {
    const line = status(frame(run(openTake(noneView), scan)));
    expect(line).toContain('role="status"');
    expect(line).toContain(
      `There are none in Box 01 / B2 to take out. ${sentence}`,
    );
  });

  it("after an alert keeps the alert and its words, and says the scan after them", () => {
    const line = status(
      frame(
        run(
          openTake(oneView),
          amount(3),
          press,
          {
            type: "unknown",
            text: "No answer from Bindex.",
          },
          scan,
        ),
      ),
    );
    expect(line).toContain('role="alert"');
    expect(line).toContain(`No answer from Bindex. ${sentence}`);
  });
});

describe("what the sheet never draws", () => {
  const every: TakeState[] = [
    openTake(oneView),
    openTake(twoView),
    openTake(noneView),
    run(openTake(oneView), amount(3), press),
    run(openTake(oneView), typedOut),
    openTake(b2EmptiedView),
  ];

  it("has no green in its status line or anywhere, and no Check or Undo: a success closes the sheet", () => {
    for (const state of every) {
      const html = frame(state);
      expect(html).not.toContain("bg-ok-fill");
      expect(html).not.toContain("on-ok-fill");
      expect(html).not.toContain("lucide-check");
      expect(html).not.toContain("Undo");
      expect(html).not.toContain("Done");
    }
  });

  it("has exactly one primary in every state", () => {
    for (const state of every) expect(primaries(frame(state))).toHaveLength(1);
  });

  it("has one live region for its status, always there", () => {
    for (const state of every) {
      expect(frame(state).match(/data-take="status"/g)).toHaveLength(1);
    }
  });
});
