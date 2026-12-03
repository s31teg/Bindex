import { beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/server/actions", () => ({
  runAction: async () => ({
    ok: true,
    data: { id: "00000000-0000-4000-8000-000000000001", code: "K7M2Q9" },
  }),
}));

const { createItemAction } = await import("./actions");

/** What the action did: the redirect it threw (type and address), or the state it returned. */
async function run(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  try {
    return { state: await createItemAction({ status: "idle" }, form) };
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    expect(digest).toMatch(/^NEXT_REDIRECT;/);
    const [, type, url] = digest.split(";");
    return { redirect: { type, url } };
  }
}

beforeEach(() => refresh.mockClear());

describe("createItemAction: the form is replaced, never left in the history", () => {
  it("redirects to the new item with the redirect type replace", async () => {
    expect(await run({ name: "Hex nut" })).toEqual({
      redirect: { type: "replace", url: "/i/K7M2Q9" },
    });
  });

  it("from a place's page: replaces with the place as `from` and added=1", async () => {
    expect(await run({ name: "Hex nut", fromPlace: "4BQRA3" })).toEqual({
      redirect: {
        type: "replace",
        url: "/i/K7M2Q9?from=%2Fplaces%2F4BQRA3&added=1",
      },
    });
  });

  it("from Put away without `after`: replaces with the scanner", async () => {
    expect(await run({ name: "Hex nut", back: "scan" })).toEqual({
      redirect: { type: "replace", url: "/scan?mode=put-away" },
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("from Put away with after=back: refreshes and answers saved, no redirect", async () => {
    expect(await run({ name: "Hex nut", back: "scan", after: "back" })).toEqual(
      { state: { status: "saved" } },
    );
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("an `after` outside Put away changes nothing: the item replaces the form", async () => {
    expect(await run({ name: "Hex nut", after: "back" })).toEqual({
      redirect: { type: "replace", url: "/i/K7M2Q9" },
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
