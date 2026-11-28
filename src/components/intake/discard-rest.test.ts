import { describe, expect, it } from "vitest";
import { createDiscardRest } from "./discard-rest";

function setup() {
  const log: string[] = [];
  const rest = createDiscardRest({
    reset: () => log.push("reset"),
    leave: () => log.push("leave"),
  });
  return { log, rest };
}

describe("createDiscardRest", () => {
  it("puts the dialog back to rest when the page is hidden", () => {
    const { log, rest } = setup();
    rest.hidden();
    expect(log).toEqual(["reset"]);
  });

  it("sends the owner to /add when a discarded draft is shown again (Back after Discard)", () => {
    const { log, rest } = setup();
    rest.markDiscarded();
    rest.hidden(); // router.push to /add hides the draft page
    rest.shown(); // browser Back
    expect(log).toEqual(["reset", "leave"]);
  });

  it("does nothing when a draft that was not discarded is shown again", () => {
    const { log, rest } = setup();
    rest.hidden();
    rest.shown();
    expect(log).toEqual(["reset"]);
  });

  it("does nothing when the page is first shown", () => {
    const { log, rest } = setup();
    rest.shown();
    expect(log).toEqual([]);
  });
});
