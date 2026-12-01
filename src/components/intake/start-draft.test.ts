import { describe, expect, it, vi } from "vitest";
import { createStartGuard, type StartDeps, startDraft } from "./start-draft";

const photo = (name = "bag.jpg") =>
  new File(["x"], name, { type: "image/jpeg" });

function deps(overrides: Partial<StartDeps> = {}) {
  const calls = {
    createDraft: vi.fn(
      async (_input: { locationId?: string; barcode?: string }) => ({
        ok: true as const,
        data: { id: "d1" },
      }),
    ),
    hold: vi.fn(),
    go: vi.fn(),
    busy: vi.fn(),
    error: vi.fn(),
    started: vi.fn(),
  };
  return { calls, deps: { ...calls, ...overrides } as StartDeps };
}

describe("the guard on a Take photo button", () => {
  it("lets one press open a chooser and ignores the next until it closes", () => {
    const guard = createStartGuard();
    expect(guard.pressed()).toBe(true);
    expect(guard.pressed()).toBe(false);
    expect(guard.pressed()).toBe(false);
    guard.chooserClosed();
    expect(guard.pressed()).toBe(true);
  });

  it("does not open a chooser while a draft is starting, and does again once it failed", () => {
    const guard = createStartGuard();
    expect(guard.starts()).toBe(true);
    expect(guard.pressed()).toBe(false);
    guard.failed();
    expect(guard.pressed()).toBe(true);
  });

  it("starts one draft for one set of photos", () => {
    const guard = createStartGuard();
    expect(guard.starts()).toBe(true);
    expect(guard.starts()).toBe(false);
    guard.failed();
    expect(guard.starts()).toBe(true);
  });

  it("is back at rest after reset, whatever it held", () => {
    const guard = createStartGuard();
    guard.pressed();
    guard.starts();
    guard.reset();
    expect(guard.pressed()).toBe(true);
    guard.reset();
    expect(guard.starts()).toBe(true);
  });
});

describe("starting a draft", () => {
  it("makes the draft with the place, holds the photos and moves to it", async () => {
    const guard = createStartGuard();
    const { calls, deps: d } = deps();
    const files = [photo()];
    const made = await startDraft(guard, d, files, {
      id: "p1",
      code: "7K2Q9X",
    });
    expect(made).toBe("started");
    expect(calls.createDraft).toHaveBeenCalledExactlyOnceWith({
      locationId: "p1",
    });
    expect(calls.hold).toHaveBeenCalledWith("d1", files);
    expect(calls.go).toHaveBeenCalledWith("/add/d1?place=7K2Q9X");
    expect(calls.started).toHaveBeenCalledTimes(1);
    expect(calls.busy).toHaveBeenCalledWith(true);
  });

  it("carries the barcode from Put away into the draft and keeps back=scan in its address", async () => {
    const { calls, deps: d } = deps();
    const made = await startDraft(
      createStartGuard(),
      d,
      [photo()],
      { id: "p1", code: "7K2Q9X" },
      { barcode: "5012345678924", back: "scan" },
    );
    expect(made).toBe("started");
    expect(calls.createDraft).toHaveBeenCalledExactlyOnceWith({
      locationId: "p1",
      barcode: "5012345678924",
    });
    expect(calls.go).toHaveBeenCalledWith("/add/d1?place=7K2Q9X&back=scan");
  });

  it("sends no barcode when none was carried", async () => {
    const { calls, deps: d } = deps();
    await startDraft(createStartGuard(), d, [photo()], null, {
      barcode: null,
      back: null,
    });
    expect(calls.createDraft).toHaveBeenCalledExactlyOnceWith({});
    expect(calls.go).toHaveBeenCalledWith("/add/d1");
  });

  it("makes a draft with no place when there is none", async () => {
    const { calls, deps: d } = deps();
    await startDraft(createStartGuard(), d, [photo()]);
    expect(calls.createDraft).toHaveBeenCalledWith({});
    expect(calls.go).toHaveBeenCalledWith("/add/d1");
  });

  it("calls createDraft once when the photos come twice before the first draft is made", async () => {
    const guard = createStartGuard();
    let release!: () => void;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { calls, deps: d } = deps({
      createDraft: vi.fn(async () => {
        await slow;
        return { ok: true as const, data: { id: "d1" } };
      }),
    });
    const first = startDraft(guard, d, [photo("a.jpg")]);
    const second = await startDraft(guard, d, [photo("b.jpg")]);
    expect(second).toBe("ignored");
    release();
    expect(await first).toBe("started");
    expect(d.createDraft).toHaveBeenCalledTimes(1);
    expect(calls.go).toHaveBeenCalledTimes(1);
    expect(calls.hold).toHaveBeenCalledTimes(1);
  });

  it("calls createDraft once for a double press and a double pick", async () => {
    const guard = createStartGuard();
    const { calls, deps: d } = deps();
    // Two presses: one chooser. Then the photo is picked and arrives twice.
    expect([guard.pressed(), guard.pressed()]).toEqual([true, false]);
    const results = await Promise.all([
      startDraft(guard, d, [photo()]),
      startDraft(guard, d, [photo()]),
    ]);
    expect(results.sort()).toEqual(["ignored", "started"]);
    expect(calls.createDraft).toHaveBeenCalledTimes(1);
  });

  it("lets go of the chooser when nothing was picked", async () => {
    const guard = createStartGuard();
    const { calls, deps: d } = deps();
    guard.pressed();
    expect(await startDraft(guard, d, [])).toBe("ignored");
    expect(calls.createDraft).not.toHaveBeenCalled();
    expect(guard.pressed()).toBe(true);
  });

  it("reports a refusal, goes nowhere, and can start again", async () => {
    const guard = createStartGuard();
    const refuse = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { message: "No room." } })
      .mockResolvedValueOnce({ ok: true, data: { id: "d2" } });
    const { calls, deps: d } = deps({ createDraft: refuse });
    expect(await startDraft(guard, d, [photo()])).toBe("refused");
    expect(calls.go).not.toHaveBeenCalled();
    expect(calls.error).toHaveBeenLastCalledWith("No room.");
    expect(calls.busy).toHaveBeenLastCalledWith(false);
    expect(await startDraft(guard, d, [photo()])).toBe("started");
    expect(calls.go).toHaveBeenCalledWith("/add/d2");
    expect(refuse).toHaveBeenCalledTimes(2);
  });

  it("treats a failed call as a refusal, not a stuck button", async () => {
    const guard = createStartGuard();
    const { calls, deps: d } = deps({
      createDraft: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    expect(await startDraft(guard, d, [photo()])).toBe("refused");
    expect(calls.busy).toHaveBeenLastCalledWith(false);
    expect(calls.error).toHaveBeenLastCalledWith(
      "The draft could not be made. Check the connection.",
    );
    expect(guard.starts()).toBe(true);
  });
});
