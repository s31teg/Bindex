import { describe, expect, it } from "vitest";
import {
  CHECK_INTERVAL_MS,
  createNoticeMachine,
  SIGNED_OUT_REPEAT_MS,
  shownNotice,
  UNKNOWN_CHECK_INTERVAL_MS,
  UPDATED_REPEAT_MS,
} from "./notice-machine";

function setup() {
  let time = 1_000_000;
  const machine = createNoticeMachine(() => time);
  return {
    machine,
    advance(ms: number) {
      time += ms;
    },
  };
}

describe("the notice machine: updated", () => {
  it("shows nothing at first", () => {
    expect(setup().machine.notice).toBeNull();
  });

  it("shows at once when an action is refused as not found", () => {
    const { machine } = setup();
    machine.actionNotFound();
    expect(machine.notice).toBe("updated");
  });

  it("closes with Not now, and returns only when another action is refused, at most every 30 seconds", () => {
    const { machine, advance } = setup();
    machine.actionNotFound();
    machine.dismiss();
    expect(machine.notice).toBeNull();
    // Too soon.
    advance(UPDATED_REPEAT_MS - 1);
    machine.actionNotFound();
    expect(machine.notice).toBeNull();
    // Due.
    advance(1);
    machine.actionNotFound();
    expect(machine.notice).toBe("updated");
  });

  it("does not come back from a check after Not now", () => {
    const { machine, advance } = setup();
    machine.actionNotFound();
    machine.dismiss();
    advance(10 * UPDATED_REPEAT_MS);
    machine.checked("updated");
    expect(machine.notice).toBeNull();
  });

  it("shows from a check that says updated, until Not now", () => {
    const { machine } = setup();
    machine.checked("updated");
    expect(machine.notice).toBe("updated");
    machine.dismiss();
    expect(machine.notice).toBeNull();
  });

  it("ignores unknown", () => {
    const { machine } = setup();
    machine.checked("unknown");
    expect(machine.notice).toBeNull();
    machine.actionNotFound();
    machine.checked("unknown");
    expect(machine.notice).toBe("updated");
  });

  it("keeps showing while an action is refused again", () => {
    const { machine } = setup();
    machine.actionNotFound();
    machine.actionNotFound();
    expect(machine.notice).toBe("updated");
    machine.dismiss();
    expect(machine.notice).toBeNull();
  });
});

describe("the notice machine: signed out", () => {
  it("shows from a check that says signed-out", () => {
    const { machine } = setup();
    machine.checked("signed-out");
    expect(machine.notice).toBe("signed-out");
  });

  it("comes back on a later check that still says signed-out, at most every 60 seconds", () => {
    const { machine, advance } = setup();
    machine.checked("signed-out");
    machine.dismiss();
    advance(SIGNED_OUT_REPEAT_MS - 1);
    machine.checked("signed-out");
    expect(machine.notice).toBeNull();
    advance(1);
    machine.checked("signed-out");
    expect(machine.notice).toBe("signed-out");
  });

  it("does not come back from a refused action", () => {
    const { machine, advance } = setup();
    machine.checked("signed-out");
    machine.dismiss();
    advance(SIGNED_OUT_REPEAT_MS * 2);
    machine.actionNotFound();
    // An unknown action is a different notice.
    expect(machine.notice).toBe("updated");
  });

  it("is cleared by a check that says current", () => {
    const { machine } = setup();
    machine.checked("signed-out");
    machine.checked("current");
    expect(machine.notice).toBeNull();
  });

  it("forgets Not now once current: a new sign-out shows at once", () => {
    const { machine } = setup();
    machine.checked("signed-out");
    machine.dismiss();
    machine.checked("current");
    machine.checked("signed-out");
    expect(machine.notice).toBe("signed-out");
  });

  it("does not clear an updated notice on current", () => {
    const { machine } = setup();
    machine.actionNotFound();
    machine.checked("current");
    expect(machine.notice).toBe("updated");
  });
});

describe("the notice machine: when a check may run", () => {
  it("allows the first, then none within 15 seconds of one that got an answer, whatever the trigger", () => {
    const { machine, advance } = setup();
    expect(machine.want("visible")).toBe(true);
    machine.checked("current");
    advance(CHECK_INTERVAL_MS - 1);
    for (const trigger of [
      "visible",
      "pageshow",
      "online",
      "failed",
    ] as const) {
      expect(machine.want(trigger)).toBe(false);
    }
    advance(1);
    expect(machine.want("online")).toBe(true);
    machine.checked("updated");
    advance(CHECK_INTERVAL_MS - 1);
    expect(machine.want("failed")).toBe(false);
  });

  it("keeps the 15 seconds after every answer but unknown", () => {
    for (const answer of ["current", "updated", "signed-out"] as const) {
      const { machine, advance } = setup();
      expect(machine.want("visible")).toBe(true);
      machine.checked(answer);
      advance(UNKNOWN_CHECK_INTERVAL_MS);
      expect(machine.want("visible"), answer).toBe(false);
      advance(CHECK_INTERVAL_MS - UNKNOWN_CHECK_INTERVAL_MS);
      expect(machine.want("visible"), answer).toBe(true);
    }
  });

  it("allows the next check 3 seconds after one that could not tell", () => {
    const { machine, advance } = setup();
    expect(UNKNOWN_CHECK_INTERVAL_MS).toBe(3_000);
    expect(machine.want("visible")).toBe(true);
    machine.checked("unknown");
    advance(UNKNOWN_CHECK_INTERVAL_MS - 1);
    expect(machine.want("visible")).toBe(false);
    advance(1);
    expect(machine.want("visible")).toBe(true);
  });

  it("measures the 3 seconds from the start of a slow check that could not tell", () => {
    const { machine, advance } = setup();
    expect(machine.want("visible")).toBe(true);
    advance(10_000);
    machine.checked("unknown");
    expect(machine.want("visible")).toBe(true);
  });

  it("goes back to 15 seconds once a check gets an answer after an unknown one", () => {
    const { machine, advance } = setup();
    machine.want("visible");
    machine.checked("unknown");
    advance(UNKNOWN_CHECK_INTERVAL_MS);
    expect(machine.want("visible")).toBe(true);
    machine.checked("current");
    advance(UNKNOWN_CHECK_INTERVAL_MS);
    expect(machine.want("visible")).toBe(false);
  });

  it("starts at most one check every 3 seconds in a burst of failed requests", () => {
    const { machine, advance } = setup();
    let started = 0;
    // 30 seconds of failed requests, one every 100 ms; each check answers
    // "unknown" at once.
    for (let step = 0; step < 300; step += 1) {
      if (machine.want("failed")) {
        started += 1;
        machine.checked("unknown");
      }
      advance(100);
    }
    expect(started).toBe(10);
  });

  it("runs one check at a time, however long it takes", () => {
    const { machine, advance } = setup();
    expect(machine.want("visible")).toBe(true);
    advance(60_000);
    expect(machine.want("failed")).toBe(false);
    expect(machine.want("visible")).toBe(false);
    machine.checked("unknown");
    expect(machine.want("visible")).toBe(true);
  });

  it("does not count a refused request as a check", () => {
    const { machine, advance } = setup();
    expect(machine.want("visible")).toBe(true);
    expect(machine.want("visible")).toBe(false);
    machine.checked("current");
    advance(CHECK_INTERVAL_MS);
    expect(machine.want("pageshow")).toBe(true);
  });
});

describe("shownNotice: the update screen and the dialog do not say it twice", () => {
  it("leaves the updated dialog out while an update screen is on the page", () => {
    expect(shownNotice("updated", true)).toBeNull();
    expect(shownNotice("updated", false)).toBe("updated");
  });

  it("never leaves out the signed-out dialog, and shows nothing for nothing", () => {
    expect(shownNotice("signed-out", true)).toBe("signed-out");
    expect(shownNotice("signed-out", false)).toBe("signed-out");
    expect(shownNotice(null, true)).toBeNull();
    expect(shownNotice(null, false)).toBeNull();
  });
});
