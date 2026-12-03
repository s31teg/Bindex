import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));
vi.mock("@/server/auth/cookies", () => ({
  clearSessionCookie: async () => {},
  readDeviceCookie: async () => null,
  readSessionCookie: async () => null,
  setDeviceCookie: async () => {},
  setSessionCookie: async () => {},
}));
vi.mock("@/server/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/server/actions", () => ({
  runPublicAction: async () => ({
    ok: true,
    data: { token: "session-token", deviceToken: "device-token" },
  }),
}));

const { loginAction } = await import("./actions");

async function redirectOf(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  try {
    await loginAction({ status: "idle" } as never, form);
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    const [kind, type, url] = digest.split(";");
    return { kind, type, url };
  }
  return null;
}

describe("loginAction", () => {
  it("signs in and replaces the sign-in page, so the browser's back never bounces forward through it", async () => {
    expect(
      await redirectOf({
        username: "owner",
        password: "x",
        next: "/i/K7M2Q9",
      }),
    ).toEqual({ kind: "NEXT_REDIRECT", type: "replace", url: "/i/K7M2Q9" });
  });

  it("a next that leaves the app goes to the Inventory, replacing", async () => {
    expect(
      await redirectOf({
        username: "owner",
        password: "x",
        next: "//evil.example.com/x",
      }),
    ).toEqual({ kind: "NEXT_REDIRECT", type: "replace", url: "/" });
  });
});
