import { describe, expect, it, vi } from "vitest";

let outcome:
  | { ok: true; data: { token: string } }
  | { ok: false; error: { code: string; message: string } } = {
  ok: true,
  data: { token: "session-token" },
};

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));
vi.mock("@/server/auth/cookies", () => ({
  setSessionCookie: async () => {},
}));
vi.mock("@/server/actions", () => ({
  runPublicAction: async () => outcome,
}));

const { setupAction } = await import("./actions");

async function redirectOf() {
  const form = new FormData();
  form.set("username", "owner");
  try {
    await setupAction({ status: "idle" } as never, form);
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    const [kind, type, url] = digest.split(";");
    return { kind, type, url };
  }
  return null;
}

describe("setupAction", () => {
  it("creates the account and replaces the setup page, so it is not left in the history", async () => {
    outcome = { ok: true, data: { token: "t" } };
    expect(await redirectOf()).toEqual({
      kind: "NEXT_REDIRECT",
      type: "replace",
      url: "/",
    });
  });

  it("an account that appeared meanwhile sends the visitor to sign-in, replacing the setup page", async () => {
    outcome = { ok: false, error: { code: "conflict", message: "taken" } };
    expect(await redirectOf()).toEqual({
      kind: "NEXT_REDIRECT",
      type: "replace",
      url: "/login",
    });
  });
});
