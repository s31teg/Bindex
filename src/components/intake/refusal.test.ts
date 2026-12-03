import { describe, expect, it } from "vitest";
import { type BatchOutcome, refusalLink, refusedStart } from "./refusal";

const refused = (over: Partial<BatchOutcome> = {}): BatchOutcome =>
  ({
    name: "pack3.jpg",
    ok: false,
    retryable: false,
    message: "That photo is already attached to a different draft",
    heldBy: "draft-a",
    ...over,
  }) as BatchOutcome;

describe("refusedStart", () => {
  it("drops the draft when its only photo was refused, and names the draft that holds it", () => {
    expect(refusedStart([refused()], 0, "draft-b")).toEqual({
      name: "pack3.jpg",
      message: "That photo is already attached to a different draft",
      draftId: "draft-a",
    });
  });

  it("offers no draft to open when the photo is on an item", () => {
    expect(
      refusedStart(
        [
          refused({
            message: "That photo is already attached to an item",
            heldBy: undefined,
          }),
        ],
        0,
        "draft-b",
      ),
    ).toEqual({
      name: "pack3.jpg",
      message: "That photo is already attached to an item",
    });
  });

  it("keeps a draft that holds a photo, and one that failed for the network", () => {
    expect(refusedStart([refused()], 1, "draft-b")).toBeNull();
    expect(
      refusedStart([refused({ retryable: true })], 0, "draft-b"),
    ).toBeNull();
  });

  it("keeps the draft when any photo of the batch went up", () => {
    expect(
      refusedStart([refused(), { name: "ok.jpg", ok: true }], 0, "draft-b"),
    ).toBeNull();
  });

  it("does not point at the draft being dropped itself", () => {
    expect(
      refusedStart([refused({ heldBy: "draft-b" })], 0, "draft-b"),
    ).toEqual({
      name: "pack3.jpg",
      message: "That photo is already attached to a different draft",
    });
  });

  it("has nothing to say about an empty batch", () => {
    expect(refusedStart([], 0, "draft-b")).toBeNull();
  });
});

describe("a photo that is on an item", () => {
  it("names the item, not the draft that became it", () => {
    expect(
      refusedStart(
        [
          refused({
            message: "That photo is already attached to an item",
            heldBy: "draft-a",
            heldByItem: "item-1",
          }),
        ],
        0,
        "draft-b",
      ),
    ).toEqual({
      name: "pack3.jpg",
      message: "That photo is already attached to an item",
      itemId: "item-1",
    });
  });
});

describe("refusalLink", () => {
  it("opens the item that holds the photo, at its page", () => {
    expect(
      refusalLink({ name: "a.jpg", message: "m", itemId: "item-1" }),
    ).toEqual({ href: "/i/item-1", label: "Open that item" });
  });

  it("names the start page as where the item was reached from", () => {
    expect(
      refusalLink({ name: "a.jpg", message: "m", itemId: "item-1" }, "/add"),
    ).toEqual({ href: "/i/item-1?from=%2Fadd", label: "Open that item" });
    // The start page's own place and the packet's way back are kept; its barcode is not.
    expect(
      refusalLink(
        { name: "a.jpg", message: "m", itemId: "item-1" },
        "/add?place=ABCD234&barcode=5012345678900&back=scan",
      )?.href,
    ).toBe("/i/item-1?from=%2Fadd%3Fplace%3DABCD234%26back%3Dscan");
    expect(
      refusalLink(
        { name: "a.jpg", message: "m", itemId: "item-1" },
        "//evil.example.com",
      )?.href,
    ).toBe("/i/item-1");
  });

  it("opens the draft that holds the photo", () => {
    expect(
      refusalLink({ name: "a.jpg", message: "m", draftId: "draft-a" }),
    ).toEqual({ href: "/add/draft-a", label: "Open that draft" });
  });

  it("prefers the item when both are named, and has no link when neither is", () => {
    expect(
      refusalLink({ name: "a.jpg", message: "m", draftId: "d", itemId: "i" })
        ?.label,
    ).toBe("Open that item");
    expect(refusalLink({ name: "a.jpg", message: "m" })).toBeNull();
  });
});
