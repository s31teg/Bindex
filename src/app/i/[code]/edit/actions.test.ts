import { beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/server/actions", () => ({
  runAction: async () => ({
    ok: true,
    data: { id: "00000000-0000-4000-8000-000000000001", code: "K7M2Q9" },
  }),
}));

const { updateItemAction } = await import("./actions");

async function run(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  try {
    return { state: await updateItemAction({ status: "idle" }, form) };
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    expect(digest).toMatch(/^NEXT_REDIRECT;/);
    const [, type, url] = digest.split(";");
    return { redirect: { type, url } };
  }
}

beforeEach(() => refresh.mockClear());

describe("updateItemAction", () => {
  it("without `after` (a post with no script, or an Edit opened cold): redirects to the item, replacing the form", async () => {
    expect(await run({ name: "Hex nut" })).toEqual({
      redirect: { type: "replace", url: "/i/K7M2Q9" },
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("keeps the `from` of the page Cancel names", async () => {
    expect(
      await run({
        name: "Hex nut",
        return: "/i/K7M2Q9?from=%2Fplaces%2F4BQRA3",
      }),
    ).toEqual({
      redirect: {
        type: "replace",
        url: "/i/K7M2Q9?from=%2Fplaces%2F4BQRA3",
      },
    });
  });

  it("with after=back: refreshes and answers saved, with no redirect", async () => {
    expect(
      await run({ name: "Hex nut", after: "back", return: "/i/K7M2Q9" }),
    ).toEqual({ state: { status: "saved" } });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("another value of `after` is not `back`", async () => {
    const result = await run({ name: "Hex nut", after: "forward" });
    expect(result).toEqual({
      redirect: { type: "replace", url: "/i/K7M2Q9" },
    });
  });
});
