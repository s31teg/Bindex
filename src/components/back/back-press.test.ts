import { beforeEach, describe, expect, it } from "vitest";
import {
  type BackEnvironment,
  canGoBackTo,
  goBack,
  leaveDeleted,
  onBackNavigate,
  resetBackPressForTests,
  SWALLOW_MS,
} from "./back-press";

const ORIGIN = "https://bindex.example.com";

/** A browser: a tab's entries, a clock, the one capture listener the press installs. */
function fakeBrowser(
  paths: string[] | null,
  options: { traverse?: "ok" | "refused" | "aborted" | "absent" } = {},
) {
  const traverse = options.traverse ?? "absent";
  const log = {
    gone: [] as number[],
    traversed: [] as string[],
    clicksSwallowed: 0,
    entryChange: [] as Array<() => void>,
    afterPopstate: [] as Array<() => void>,
    captureInstalled: 0,
  };
  let clock = 1000;
  let capture:
    | ((event: {
        preventDefault(): void;
        stopPropagation(): void;
        detail?: number;
        pointerType?: string;
      }) => void)
    | null = null;
  const navigation = paths && {
    currentEntry: { index: paths.length - 1 },
    entries: () =>
      paths.map((path, index) => ({
        url: `${ORIGIN}${path}`,
        key: `key-${index}`,
      })),
    addEventListener: (_type: string, listener: () => void) => {
      log.entryChange.push(listener);
    },
    ...(traverse === "absent"
      ? {}
      : {
          traverseTo: (key: string) => {
            log.traversed.push(key);
            return {
              committed:
                traverse === "refused"
                  ? Promise.reject(
                      Object.assign(new Error("gone"), {
                        name: "InvalidStateError",
                      }),
                    )
                  : traverse === "aborted"
                    ? Promise.reject(
                        Object.assign(new Error("superseded"), {
                          name: "AbortError",
                        }),
                      )
                    : Promise.resolve(),
              finished: Promise.resolve(),
            };
          },
        }),
  };
  const env: BackEnvironment = {
    now: () => clock,
    navigation: () => navigation ?? undefined,
    origin: () => ORIGIN,
    go: (delta) => log.gone.push(delta),
    onClickCapture: (listener) => {
      log.captureInstalled += 1;
      capture = listener;
    },
    afterPopstate: (listener) => {
      log.afterPopstate.push(listener);
      // The cancel: the listener is taken away, as removeEventListener does.
      return () => {
        const at = log.afterPopstate.indexOf(listener);
        if (at !== -1) log.afterPopstate.splice(at, 1);
      };
    },
  };
  return {
    env,
    log,
    at(ms: number) {
      clock = ms;
    },
    /**
     * A click on the page: true when the capture listener swallowed it. A
     * pointer's click (a finger, a mouse) by default; `{ detail: 0,
     * pointerType: "" }` is a key's.
     */
    click(kind: { detail?: number; pointerType?: string } = {}) {
      let swallowed = false;
      capture?.({
        preventDefault: () => {
          swallowed = true;
        },
        stopPropagation: () => {},
        detail: 1,
        pointerType: "mouse",
        ...kind,
      });
      return swallowed;
    },
  };
}

function press(handler: ReturnType<typeof onBackNavigate>) {
  let prevented = false;
  handler({
    preventDefault: () => {
      prevented = true;
    },
  });
  return prevented;
}

beforeEach(() => resetBackPressForTests());

describe("onBackNavigate", () => {
  it("goes back when the previous entry is the page it names, and cancels the link", () => {
    const b = fakeBrowser(["/inventory?q=m3", "/i/A?from=%2Finventory"]);
    expect(press(onBackNavigate("/inventory?q=m3", b.env))).toBe(true);
    expect(b.log.gone).toEqual([-1]);
  });

  it("goes back by as many entries as backDistance says", () => {
    const b = fakeBrowser(["/places/G", "/inventory/new", "/i/N"]);
    expect(press(onBackNavigate("/places/G", b.env))).toBe(true);
    expect(b.log.gone).toEqual([-2]);
  });

  it("lets the link navigate when the previous entry is another page", () => {
    const b = fakeBrowser(["/more", "/i/A"]);
    expect(press(onBackNavigate("/inventory", b.env))).toBe(false);
    expect(b.log.gone).toEqual([]);
  });

  it("lets the link navigate without the Navigation API", () => {
    const b = fakeBrowser(null);
    expect(press(onBackNavigate("/inventory", b.env))).toBe(false);
    expect(b.log.gone).toEqual([]);
  });

  it("ignores a second press within a second, until the first landed", () => {
    const b = fakeBrowser(["/inventory", "/i/A"]);
    const back = onBackNavigate("/inventory", b.env);
    expect(press(back)).toBe(true);
    b.at(1150);
    expect(press(back)).toBe(true);
    expect(b.log.gone).toEqual([-1]);
    // The page landed: the next press is a press again.
    for (const listener of b.log.entryChange) listener();
    b.at(1200);
    expect(press(back)).toBe(true);
    expect(b.log.gone).toEqual([-1, -1]);
  });

  it("swallows clicks for half a second after a press that went back, then lets them through", () => {
    const b = fakeBrowser(["/inventory", "/i/A"]);
    const back = onBackNavigate("/inventory", b.env);
    press(back);
    b.at(1000 + SWALLOW_MS - 1);
    expect(b.click()).toBe(true);
    b.at(1000 + SWALLOW_MS);
    expect(b.click()).toBe(false);
  });

  it("swallows nothing after a press that only follows its link", () => {
    const b = fakeBrowser(["/more", "/i/A"]);
    const back = onBackNavigate("/inventory", b.env);
    expect(press(back)).toBe(false);
    b.at(1100);
    expect(b.click()).toBe(false);
    // The same without the Navigation API.
    resetBackPressForTests();
    const bare = fakeBrowser(null);
    expect(press(onBackNavigate("/inventory", bare.env))).toBe(false);
    bare.at(1100);
    expect(bare.click()).toBe(false);
  });

  it("still holds a second press off when the first only followed its link", () => {
    const b = fakeBrowser(["/more", "/i/A"]);
    const back = onBackNavigate("/inventory", b.env);
    expect(press(back)).toBe(false);
    b.at(1100);
    expect(press(back)).toBe(true);
  });

  it("installs the click listener once per document", () => {
    const b = fakeBrowser(["/inventory", "/i/A"]);
    press(onBackNavigate("/inventory", b.env));
    b.at(5000);
    press(onBackNavigate("/inventory", b.env));
    expect(b.log.captureInstalled).toBe(1);
  });

  it("swallows a touch's and a pen's click, not a key's (Enter, Space, a form's Enter, a reader's Enter, a script's click)", () => {
    const b = fakeBrowser(["/inventory", "/i/A"]);
    press(onBackNavigate("/inventory", b.env));
    b.at(1100);
    expect(b.click({ detail: 1, pointerType: "touch" })).toBe(true);
    expect(b.click({ detail: 1, pointerType: "pen" })).toBe(true);
    expect(b.click({ detail: 1, pointerType: "mouse" })).toBe(true);
    // An engine that fills only one sign is still caught.
    expect(b.click({ detail: 2, pointerType: "" })).toBe(true);
    expect(b.click({ detail: 0, pointerType: "touch" })).toBe(true);
    // Enter or Space on a focused control: a click with no pointer.
    expect(b.click({ detail: 0, pointerType: "" })).toBe(false);
    // The click a browser makes on a form's submit button when Enter is pressed in a field.
    expect(b.click({ detail: 0, pointerType: "" })).toBe(false);
    // A synthetic click (a script's): neither sign.
    expect(b.click({ detail: 0, pointerType: undefined })).toBe(false);
    // Nothing was prevented for the keys, so after half a second the pointer is free too.
    b.at(1000 + SWALLOW_MS);
    expect(b.click()).toBe(false);
  });
});

describe("going back to the exact entry", () => {
  it("traverses to the entry by its key, not by counting steps", () => {
    const b = fakeBrowser(["/places/G", "/inventory/new", "/i/N"], {
      traverse: "ok",
    });
    expect(press(onBackNavigate("/places/G", b.env))).toBe(true);
    expect(b.log.traversed).toEqual(["key-0"]);
    expect(b.log.gone).toEqual([]);
  });

  it("goes by history.go where the browser has no traverseTo", () => {
    const b = fakeBrowser(["/places/G", "/inventory/new", "/i/N"], {
      traverse: "absent",
    });
    expect(press(onBackNavigate("/places/G", b.env))).toBe(true);
    expect(b.log.traversed).toEqual([]);
    expect(b.log.gone).toEqual([-2]);
  });

  it("counts steps when the traversal is refused (the entry went away)", async () => {
    const b = fakeBrowser(["/inventory", "/i/A"], { traverse: "refused" });
    expect(press(onBackNavigate("/inventory", b.env))).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(b.log.traversed).toEqual(["key-0"]);
    expect(b.log.gone).toEqual([-1]);
  });

  it("leaves a traversal that a newer navigation superseded alone (no second history.go)", async () => {
    const b = fakeBrowser(["/inventory", "/i/A"], { traverse: "aborted" });
    expect(press(onBackNavigate("/inventory", b.env))).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(b.log.traversed).toEqual(["key-0"]);
    expect(b.log.gone).toEqual([]);
  });

  it("goBack: true after going back (with the swallow), false when there is nothing to go back to", () => {
    const b = fakeBrowser(["/inventory", "/i/A"], { traverse: "ok" });
    expect(goBack("/inventory", b.env)).toBe(true);
    expect(b.click()).toBe(true);
    resetBackPressForTests();
    const other = fakeBrowser(["/more", "/i/A"], { traverse: "ok" });
    expect(goBack("/inventory", other.env)).toBe(false);
    expect(other.log.traversed).toEqual([]);
    const bare = fakeBrowser(null);
    expect(goBack("/inventory", bare.env)).toBe(false);
  });
});

describe("what a traversal leaves behind (review of the first build)", () => {
  /** Lets the traversal's promises settle. */
  const settle = async () => {
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  };

  it("a press waits for no popstate: nothing is left listening after it", () => {
    const b = fakeBrowser(["/inventory", "/i/A"], { traverse: "ok" });
    expect(press(onBackNavigate("/inventory", b.env))).toBe(true);
    expect(b.log.afterPopstate).toEqual([]);
  });

  it("keeps the waiting listener when the entry went away and history.go takes over: that traversal ends in a popstate", async () => {
    const b = fakeBrowser(["/inventory?q=m3&item=7K2Q9X", "/i/7K2Q9X"], {
      traverse: "refused",
    });
    const replaced: string[] = [];
    leaveDeleted(
      "/inventory?q=m3&item=7K2Q9X",
      {
        panel: { code: "7K2Q9X", id: "11111111-1111-4111-8111-111111111111" },
        replace: (to) => replaced.push(to),
      },
      b.env,
    );
    await settle();
    expect(b.log.gone).toEqual([-1]);
    expect(b.log.afterPopstate).toHaveLength(1);
    for (const afterPopstate of [...b.log.afterPopstate]) afterPopstate();
    expect(replaced).toEqual(["/inventory?q=m3"]);
  });

  it("a Delete that walks back over the panel's entries does not replace anything later when its traversal was superseded", async () => {
    const b = fakeBrowser(["/inventory?q=m3&item=7K2Q9X", "/i/7K2Q9X"], {
      traverse: "aborted",
    });
    const replaced: string[] = [];
    leaveDeleted(
      "/inventory?q=m3&item=7K2Q9X",
      {
        panel: { code: "7K2Q9X", id: "11111111-1111-4111-8111-111111111111" },
        replace: (to) => replaced.push(to),
      },
      b.env,
    );
    expect(b.log.afterPopstate).toHaveLength(1);
    await settle();
    // A popstate minutes later (the browser's back) finds no listener to run.
    expect(b.log.afterPopstate).toEqual([]);
    for (const afterPopstate of [...b.log.afterPopstate]) afterPopstate();
    expect(replaced).toEqual([]);
  });
});

describe("canGoBackTo (what Save asks before it posts `after=back`)", () => {
  it("is true when the tab's history holds the page, and moves nothing", () => {
    const b = fakeBrowser(["/i/A?from=%2Finventory", "/i/A/edit"], {
      traverse: "ok",
    });
    expect(canGoBackTo("/i/A?from=%2Finventory", b.env)).toBe(true);
    expect(b.log.traversed).toEqual([]);
    expect(b.log.gone).toEqual([]);
    expect(b.click()).toBe(false);
  });

  it("is false for another page before it, a cold open and a browser without the Navigation API", () => {
    expect(canGoBackTo("/i/A", fakeBrowser(["/more", "/i/A/edit"]).env)).toBe(
      false,
    );
    expect(canGoBackTo("/i/A", fakeBrowser(["/i/A/edit"]).env)).toBe(false);
    expect(canGoBackTo("/i/A", fakeBrowser(null).env)).toBe(false);
  });
});

describe("leaveDeleted (the end of a Delete)", () => {
  const item = { code: "7K2Q9X", id: "11111111-1111-4111-8111-111111111111" };

  function leave(
    paths: string[] | null,
    href: string,
    panel?: { code: string | null; id: string },
    traverse: "ok" | "absent" = "ok",
  ) {
    const b = fakeBrowser(paths, { traverse });
    const replaced: string[] = [];
    leaveDeleted(
      href,
      { ...(panel ? { panel } : {}), replace: (to) => replaced.push(to) },
      b.env,
    );
    return { b, replaced };
  }

  it("goes back to the page Back names when it is the entry before: the deleted page is only ahead, nothing is replaced", () => {
    const { b, replaced } = leave(
      ["/more", "/inventory?q=m3&filter=parts", "/i/7K2Q9X?from=x"],
      "/inventory?q=m3&filter=parts",
    );
    expect(b.log.traversed).toEqual(["key-1"]);
    expect(replaced).toEqual([]);
  });

  it("goes back past a form's page a Save left behind, as Back does", () => {
    const { b, replaced } = leave(
      ["/places/BOX123?cell=A1", "/i/7K2Q9X/edit", "/i/7K2Q9X"],
      "/places/BOX123?cell=A1",
    );
    expect(b.log.traversed).toEqual(["key-0"]);
    expect(replaced).toEqual([]);
  });

  it("replaces the item's page with Back's target when there is nothing to go back to (opened cold, a label's code, a second tab)", () => {
    const cold = leave(["/i/7K2Q9X"], "/inventory");
    expect(cold.b.log.traversed).toEqual([]);
    expect(cold.b.log.gone).toEqual([]);
    expect(cold.replaced).toEqual(["/inventory"]);
    const elsewhere = leave(["/more", "/i/7K2Q9X"], "/inventory");
    expect(elsewhere.replaced).toEqual(["/inventory"]);
    expect(leave(null, "/inventory").replaced).toEqual(["/inventory"]);
  });

  it("swallows a pointer's click for half a second after it went back, and not after it replaced", () => {
    const went = leave(["/inventory", "/i/7K2Q9X"], "/inventory");
    expect(went.b.click()).toBe(true);
    resetBackPressForTests();
    const replaced = leave(["/i/7K2Q9X"], "/inventory");
    expect(replaced.b.click()).toBe(false);
  });

  it("the docked panel: goes back over the entries that showed this item's panel, to the list as it stood before the panel opened", () => {
    const { b, replaced } = leave(
      [
        "/more",
        "/inventory?q=m3",
        "/inventory?q=m3&item=7K2Q9X",
        "/i/7K2Q9X?from=%2Finventory%3Fq%3Dm3%26item%3D7K2Q9X",
      ],
      "/inventory?q=m3&item=7K2Q9X",
      item,
    );
    expect(b.log.traversed).toEqual(["key-1"]);
    expect(replaced).toEqual([]);
  });

  it("the docked panel after Load more: walks over both panel entries", () => {
    const { b, replaced } = leave(
      [
        "/inventory",
        "/inventory?item=7K2Q9X",
        "/inventory?pages=2&item=7K2Q9X",
        "/i/7K2Q9X",
      ],
      "/inventory?pages=2&item=7K2Q9X",
      item,
    );
    // Both panel entries are walked over: the list the panel opened over is the entry that is landed on.
    expect(b.log.traversed).toEqual(["key-0"]);
    expect(replaced).toEqual([]);
  });

  it("the docked panel opened cold: goes back to the first panel entry and replaces it with the closed list, so none shows a deleted item", async () => {
    const { b, replaced } = leave(
      ["/inventory?q=m3&item=7K2Q9X", "/i/7K2Q9X"],
      "/inventory?q=m3&item=7K2Q9X",
      item,
    );
    expect(b.log.traversed).toEqual(["key-0"]);
    // Not before Next has been told of the entry it landed on (the traversal settles before the popstate).
    await Promise.resolve();
    await Promise.resolve();
    expect(replaced).toEqual([]);
    for (const afterPopstate of b.log.afterPopstate) afterPopstate();
    expect(replaced).toEqual(["/inventory?q=m3"]);
  });

  it("the docked panel with another item's panel before it is not walked over: replaces with the closed list", () => {
    const { b, replaced } = leave(
      ["/inventory?item=OTHER1", "/i/7K2Q9X"],
      "/inventory?item=7K2Q9X",
      item,
    );
    expect(b.log.traversed).toEqual([]);
    expect(replaced).toEqual(["/inventory"]);
  });

  it("counts steps with history.go where there is no traverseTo", () => {
    const { b } = leave(
      ["/inventory", "/inventory?item=7K2Q9X", "/i/7K2Q9X"],
      "/inventory?item=7K2Q9X",
      item,
      "absent",
    );
    expect(b.log.gone).toEqual([-2]);
  });
});
