import { describe, expect, it, vi } from "vitest";
import type { ActionOutcome, Note } from "@/components/printing/note";
import {
  itemLabelTitle,
  printLabelName,
  reloadingAfterSave,
  STALE_PREVIEW,
} from "./item-label-logic";

const saved: ActionOutcome<Note> = {
  ok: true,
  data: { tone: "ok", text: "Saved. The label shows 20 pcs." },
};

describe("reloadingAfterSave", () => {
  it("loads the label again after a save, and answers only once the new data is in", async () => {
    const order: string[] = [];
    const save = vi.fn(async () => {
      order.push("save");
      return saved;
    });
    const reload = vi.fn(async () => {
      order.push("reload");
      return true;
    });
    const result = await reloadingAfterSave(save, reload)({ labelQty: 20 });
    expect(order).toEqual(["save", "reload"]);
    expect(save).toHaveBeenCalledWith({ labelQty: 20 });
    expect(result).toEqual(saved);
  });

  it("does not reload after a save that failed", async () => {
    const failed: ActionOutcome<Note> = {
      ok: false,
      error: { message: "Enter the number of pieces in the bag" },
    };
    const reload = vi.fn(async () => true);
    expect(await reloadingAfterSave(async () => failed, reload)({})).toBe(
      failed,
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload after a refusal the service reported as a note", async () => {
    const refused: ActionOutcome<Note> = {
      ok: true,
      data: { tone: "fail", text: "Only parts carry a quantity on the label." },
    };
    const reload = vi.fn(async () => true);
    expect(await reloadingAfterSave(async () => refused, reload)({})).toBe(
      refused,
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("keeps the save, and says the preview is out of date, when it cannot reload", async () => {
    for (const reload of [
      async () => false,
      async () => {
        throw new Error("offline");
      },
    ]) {
      const result = await reloadingAfterSave(async () => saved, reload)({});
      expect(result).toEqual({
        ok: true,
        data: {
          tone: "warn",
          text: `Saved. The label shows 20 pcs. ${STALE_PREVIEW}`,
        },
      });
    }
  });
});

describe("the item label sheet's words", () => {
  it("is titled for the kind of item", () => {
    expect(itemLabelTitle("part")).toBe("Part label");
    expect(itemLabelTitle("tool")).toBe("Tool label");
  });

  it("names the button for its item, and keeps 'Print label' in the name", () => {
    expect(printLabelName({ name: "Heat-set insert", spec: "M3×5×4" })).toBe(
      "Print label for Heat-set insert M3×5×4",
    );
    expect(printLabelName({ name: "Flush cutters", spec: null })).toBe(
      "Print label for Flush cutters",
    );
  });
});
