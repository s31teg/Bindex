import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/server/actions";
import { editorRows, toggleRow } from "./loose-model";
import { OFFLINE_MESSAGE, type SaveInput, submitList } from "./loose-save";

const ok: ActionResult<unknown> = { ok: true, data: {} };
const rows = toggleRow(
  editorRows(["Power bank", "USB sticks"], {
    names: ["Power bank", "Card reader", "Card wallet"],
  }),
  "usb sticks",
);

describe("Save list", () => {
  it("sends only the ticked rows, in order, with the rev the sheet opened with and the suggestion it was made from", async () => {
    const save = vi.fn(async (_input: SaveInput) => ok);
    const outcome = await submitList(save, {
      placeId: "place-1",
      rows,
      rev: 3,
      reviewed: "2026-11-03T10:20:00.000Z",
    });
    expect(save).toHaveBeenCalledWith({
      placeId: "place-1",
      lines: ["Power bank", "Card reader", "Card wallet"],
      rev: 3,
      reviewed: "2026-11-03T10:20:00.000Z",
    });
    expect(outcome).toEqual({ kind: "saved", empty: false });
  });

  it("leaves `reviewed` out when no suggestion was shown", async () => {
    const save = vi.fn(async (_input: SaveInput) => ok);
    await submitList(save, { placeId: "p", rows, rev: 0, reviewed: null });
    expect(save.mock.calls[0]?.[0]).not.toHaveProperty("reviewed");
  });

  it("saving with nothing ticked is an empty list", async () => {
    let none = rows;
    for (const row of rows) if (row.ticked) none = toggleRow(none, row.key);
    const outcome = await submitList(async () => ok, {
      placeId: "p",
      rows: none,
      rev: 1,
      reviewed: null,
    });
    expect(outcome).toEqual({ kind: "saved", empty: true });
  });

  it("a 409 gives the rev to save again with, and the second save uses it", async () => {
    const calls: number[] = [];
    const save = async (input: SaveInput): Promise<ActionResult<unknown>> => {
      calls.push(input.rev);
      return input.rev === 3
        ? {
            ok: false,
            error: {
              code: "conflict",
              message: "This list was changed on another device a moment ago.",
              details: { reason: "loose-changed", rev: 4, lines: ["Other"] },
            },
          }
        : ok;
    };
    const first = await submitList(save, {
      placeId: "p",
      rows,
      rev: 3,
      reviewed: null,
    });
    expect(first).toEqual({ kind: "conflict", rev: 4 });
    const second = await submitList(save, {
      placeId: "p",
      rows,
      rev: first.kind === "conflict" ? first.rev : 0,
      reviewed: null,
    });
    expect(second.kind).toBe("saved");
    expect(calls).toEqual([3, 4]);
  });

  it("any other refusal is its message; a dropped connection says so", async () => {
    const refused = await submitList(
      async () => ({
        ok: false,
        error: {
          code: "validation_error",
          message: "A list holds at most 50 things.",
        },
      }),
      { placeId: "p", rows, rev: 0, reviewed: null },
    );
    expect(refused).toEqual({
      kind: "failed",
      message: "A list holds at most 50 things.",
    });
    const dropped = await submitList(
      async () => {
        throw new Error("network");
      },
      { placeId: "p", rows, rev: 0, reviewed: null },
    );
    expect(dropped).toEqual({ kind: "failed", message: OFFLINE_MESSAGE });
  });
});
