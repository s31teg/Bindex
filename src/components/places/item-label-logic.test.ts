import { describe, expect, it, vi } from "vitest";
import type { ActionOutcome, Note } from "@/components/printing/note";
import {
  asSentence,
  itemLabelTitle,
  loadFailure,
  printLabelName,
  reloadingAfterSave,
  STALE_PREVIEW,
} from "./item-label-logic";

const saved: ActionOutcome<Note> = {
  ok: true,
  data: { tone: "ok", text: "Saved. The label shows 20 pcs." },
};

describe("reloadingAfterSave", () => {
  it("answers as soon as the save has, and loads the label again after it", async () => {
    const order: string[] = [];
    const save = vi.fn(async () => {
      order.push("save");
      return saved;
    });
    let release: (fresh: boolean) => void = () => {};
    const reload = vi.fn(async () => {
      order.push("reload");
      return new Promise<boolean>((resolve) => {
        release = resolve;
      });
    });
    const onReloaded = vi.fn();
    // The reload has not finished, and the answer is already here.
    const result = await reloadingAfterSave(
      save,
      reload,
      onReloaded,
    )({ labelQty: 20 });
    expect(result).toEqual(saved);
    expect(save).toHaveBeenCalledWith({ labelQty: 20 });
    expect(order).toEqual(["save", "reload"]);
    expect(onReloaded).not.toHaveBeenCalled();
    release(true);
    await vi.waitFor(() => expect(onReloaded).toHaveBeenCalledWith(true));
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

  it("keeps the save as it was, and says the preview is out of date, when it cannot reload", async () => {
    for (const reload of [
      async () => false,
      async () => {
        throw new Error("offline");
      },
    ]) {
      const onReloaded = vi.fn();
      const result = await reloadingAfterSave(
        async () => saved,
        reload,
        onReloaded,
      )({});
      expect(result).toEqual(saved);
      await vi.waitFor(() => expect(onReloaded).toHaveBeenCalledWith(false));
    }
    expect(STALE_PREVIEW).toMatch(/preview/);
  });
});

describe("loadFailure", () => {
  it("shows the action's own message", () => {
    expect(
      loadFailure(
        { error: { code: "internal_error", message: "Something went wrong." } },
        "/places/ABC123?cell=B2",
      ),
    ).toEqual({ message: "Something went wrong.", signInHref: null });
  });

  it("gives a link that signs in and comes back to the page, for an unauthorised answer", () => {
    const failure = loadFailure(
      { error: { code: "unauthorised", message: "Sign in to continue" } },
      "/places/ABC123?cell=B2",
    );
    expect(failure.message).toBe("Sign in to continue");
    expect(failure.signInHref).toBe(
      `/login?next=${encodeURIComponent("/places/ABC123?cell=B2")}`,
    );
  });

  it("never sends the person back to /login itself", () => {
    expect(
      loadFailure(
        { error: { code: "unauthorised", message: "Sign in to continue" } },
        "/login?next=%2F",
      ).signInHref,
    ).toBe("/login?next=%2F");
  });
});

describe("asSentence", () => {
  it("adds the full stop an action's message lacks, and keeps one that is there", () => {
    expect(asSentence("Sign in to continue")).toBe("Sign in to continue.");
    expect(asSentence("Something went wrong.")).toBe("Something went wrong.");
    expect(asSentence("Is it there?")).toBe("Is it there?");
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
