import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oneView, takeItem } from "./take-out-fixtures";
import { ALREADY_BACK, undoFailureText } from "./take-out-model";
import { type UndoCalls, undoTaken } from "./take-out-undo";
import type { ScanItem } from "./types";

const take = {
  itemId: "11111111-1111-4111-8111-111111111111",
  locationId: "22222222-2222-4222-8222-222222222222",
  movementId: 41,
  removed: 3,
};
const NAME = "Heat-set insert M3×5×4";
const after = (quantity: number): ScanItem => takeItem({ quantity });
const alreadyUndone = {
  ok: false as const,
  error: {
    code: "conflict",
    message: "That movement was already undone",
    details: { movementId: 41 },
  },
};

/** A toast that records what is shown; `showing` is what `currentId` answers. */
function fakeToast(showing: { id: number | null } = { id: null }) {
  const shown: { kind?: string; message: string; action?: unknown }[] = [];
  return {
    shown,
    showing,
    api: {
      show: (input: { kind?: string; message: string; action?: unknown }) => {
        shown.push(input);
        return 1;
      },
      currentId: () => showing.id,
    },
  };
}

function calls(over: Partial<UndoCalls> = {}) {
  const undo = vi.fn<UndoCalls["undo"]>(async () => ({
    ok: true,
    data: { item: after(132) },
  }));
  const view = vi.fn<UndoCalls["view"]>(async () => ({
    ok: true,
    data: { view: { ...oneView, item: { ...oneView.item, quantity: 132 } } },
  }));
  return { undo, view, ...over };
}

describe("Undo on the green pop-up", () => {
  it("ok with nothing showing: one green pop-up that names the part and has no Undo", async () => {
    const toast = fakeToast();
    const c = calls();
    await undoTaken(toast.api, take, c);
    expect(c.undo).toHaveBeenCalledWith({
      movementId: 41,
      itemId: take.itemId,
    });
    expect(c.view).not.toHaveBeenCalled();
    expect(toast.shown).toEqual([
      { kind: "done", message: `Put back 3 ${NAME}. 132 left.` },
    ]);
  });

  it("ok with a newer pop-up showing: nothing is shown", async () => {
    const toast = fakeToast({ id: 7 });
    await undoTaken(toast.api, take, calls());
    expect(toast.shown).toEqual([]);
  });

  it("already undone: reads the part once, at the place it came from, and says Put back with that count", async () => {
    const toast = fakeToast();
    const c = calls({ undo: vi.fn(async () => alreadyUndone) });
    await undoTaken(toast.api, take, c);
    expect(c.view).toHaveBeenCalledTimes(1);
    expect(c.view).toHaveBeenCalledWith({
      itemId: take.itemId,
      locationId: take.locationId,
    });
    expect(toast.shown).toEqual([
      { kind: "done", message: `Put back 3 ${NAME}. 132 left.` },
    ]);
  });

  it("already undone, the part cannot be read (refused or thrown): the ink info", async () => {
    for (const view of [
      vi.fn<UndoCalls["view"]>(async () => ({
        ok: false,
        error: { code: "not_found", message: "Item not found" },
      })),
      vi.fn<UndoCalls["view"]>(async () => {
        throw new Error("offline");
      }),
    ]) {
      const toast = fakeToast();
      await undoTaken(
        toast.api,
        take,
        calls({ undo: vi.fn(async () => alreadyUndone), view }),
      );
      expect(toast.shown).toEqual([{ kind: "info", message: ALREADY_BACK }]);
    }
  });

  it("already undone with a newer pop-up showing: nothing is shown", async () => {
    const toast = fakeToast({ id: 9 });
    await undoTaken(
      toast.api,
      take,
      calls({ undo: vi.fn(async () => alreadyUndone) }),
    );
    expect(toast.shown).toEqual([]);
  });

  it("another refusal is an error with the server's words, also over a newer pop-up", async () => {
    for (const id of [null, 7]) {
      const toast = fakeToast({ id });
      await undoTaken(
        toast.api,
        take,
        calls({
          undo: vi.fn(async () => ({
            ok: false as const,
            error: { code: "not_found", message: "Movement not found" },
          })),
        }),
      );
      expect(toast.shown).toEqual([
        { kind: "error", message: "Movement not found" },
      ]);
    }
  });

  it("a conflict about another movement is an error, not 'put back'", async () => {
    const toast = fakeToast();
    const c = calls({
      undo: vi.fn(async () => ({
        ok: false as const,
        error: {
          code: "conflict",
          message: "That movement is itself an undo",
          details: { movementId: 99 },
        },
      })),
    });
    await undoTaken(toast.api, take, c);
    expect(c.view).not.toHaveBeenCalled();
    expect(toast.shown).toEqual([
      { kind: "error", message: "That movement is itself an undo" },
    ]);
  });

  it("an undo that throws is the lost-answer error, also over a newer pop-up", async () => {
    for (const id of [null, 7]) {
      const toast = fakeToast({ id });
      await undoTaken(
        toast.api,
        take,
        calls({
          undo: vi.fn(async () => {
            throw new Error("offline");
          }),
        }),
      );
      expect(toast.shown).toEqual([
        { kind: "error", message: undoFailureText("thrown") },
      ]);
    }
  });

  it("reads whether a newer pop-up shows when the answer is in, not before", async () => {
    const toast = fakeToast();
    const c = calls({
      undo: vi.fn(async () => {
        // The person scanned on and took another part while the undo was on its way.
        toast.showing.id = 7;
        return { ok: true as const, data: { item: after(132) } };
      }),
    });
    await undoTaken(toast.api, take, c);
    expect(toast.shown).toEqual([]);
  });
});

describe("Undo with no answer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("an undo that never answers is the no-answer error after 20 s, also over a newer pop-up", async () => {
    for (const id of [null, 7]) {
      const toast = fakeToast({ id });
      const done = undoTaken(
        toast.api,
        take,
        calls({ undo: vi.fn(() => new Promise<never>(() => {})) }),
      );
      await vi.advanceTimersByTimeAsync(19_999);
      expect(toast.shown).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(toast.shown).toEqual([
        { kind: "error", message: undoFailureText("silent") },
      ]);
    }
  });

  it("the re-read of an already undone part that never answers gives the ink info", async () => {
    const toast = fakeToast();
    const done = undoTaken(
      toast.api,
      take,
      calls({
        undo: vi.fn(async () => alreadyUndone),
        view: vi.fn(() => new Promise<never>(() => {})),
      }),
    );
    await vi.advanceTimersByTimeAsync(20_000);
    await done;
    expect(toast.shown).toEqual([{ kind: "info", message: ALREADY_BACK }]);
  });
});
