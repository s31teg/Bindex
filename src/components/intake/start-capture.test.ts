import { describe, expect, it, vi } from "vitest";

// The component is a client island; only its wording is tested here.
vi.mock("@/app/(app)/add/actions", () => ({ createDraft: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({ default: () => null }));

import { refusalText } from "./start-capture";

describe("refusalText", () => {
  it("shows one full stop after the server's message, which already ends in one", () => {
    const text = refusalText({
      name: "bag.heic",
      message: "Upload a JPEG, PNG or WebP photo.",
    });
    expect(text).toBe(
      "bag.heic was not uploaded. Upload a JPEG, PNG or WebP photo. No draft was kept.",
    );
    expect(text).not.toContain("..");
  });

  it("adds a full stop to a message that has none", () => {
    expect(
      refusalText({ name: "a.jpg", message: "That photo is too large" }),
    ).toBe(
      "a.jpg was not uploaded. That photo is too large. No draft was kept.",
    );
  });

  it("does not double a question mark or exclamation mark either", () => {
    expect(refusalText({ name: "a.jpg", message: "Really?" })).toBe(
      "a.jpg was not uploaded. Really? No draft was kept.",
    );
  });
});
