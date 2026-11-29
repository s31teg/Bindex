import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  decideOpen: vi.fn(),
  isKnownDeviceHere: vi.fn(),
  isSetupRequired: vi.fn(),
  validateSession: vi.fn(),
  readSessionCookie: vi.fn(),
  readDeviceCookie: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/server/auth/sign-in", () => ({ decideOpen: mocks.decideOpen }));
vi.mock("@/server/auth/owner-password", () => ({
  isKnownDeviceHere: mocks.isKnownDeviceHere,
}));
vi.mock("@/server/auth/setup", () => ({
  isSetupRequired: mocks.isSetupRequired,
}));
vi.mock("@/server/auth/sessions", () => ({
  validateSession: mocks.validateSession,
}));
vi.mock("@/server/auth/cookies", () => ({
  readSessionCookie: mocks.readSessionCookie,
  readDeviceCookie: mocks.readDeviceCookie,
}));
vi.mock("@/app/(auth)/login/actions", () => ({
  loginAction: async () => ({}),
}));

import { LoginContent } from "./login-content";

type Params = Record<string, string | string[] | undefined>;

async function render(next?: string, more: Params = {}): Promise<string> {
  const element = await LoginContent({
    searchParams: Promise.resolve({ ...(next ? { next } : {}), ...more }),
  });
  return renderToStaticMarkup(element);
}

async function redirectOf(next?: string, more: Params = {}): Promise<string> {
  try {
    await render(next, more);
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2] ?? "";
    throw error;
  }
  throw new Error("did not redirect");
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.isSetupRequired.mockResolvedValue(false);
  mocks.readSessionCookie.mockResolvedValue(undefined);
  mocks.readDeviceCookie.mockResolvedValue("device");
  mocks.validateSession.mockResolvedValue(null);
  mocks.decideOpen.mockResolvedValue({ open: false, reason: "needed" });
  mocks.isKnownDeviceHere.mockResolvedValue(true);
});

describe("the sign-in page while sign-in is off", () => {
  it("a known device sees the notice for a new address", async () => {
    mocks.decideOpen.mockResolvedValue({
      open: false,
      reason: "new-address",
      address: "bindex.local",
    });
    const html = await render();
    expect(html).toContain("this address is new to it: bindex.local");
    expect(html).toContain("Sign in");
  });

  it("a known device sees the notice for a page through Cloudflare", async () => {
    mocks.decideOpen.mockResolvedValue({
      open: false,
      reason: "through-cloudflare",
    });
    expect(await render()).toContain(
      "a page that comes through Cloudflare asks for the password",
    );
  });

  it("a known device sees the notice for a missing Access token", async () => {
    mocks.decideOpen.mockResolvedValue({
      open: false,
      reason: "no-access-token",
      check: "missing",
    });
    expect(await render()).toContain("did not carry a valid Access token");
  });

  it("a known device sees the notice for changed Access settings", async () => {
    mocks.decideOpen.mockResolvedValue({
      open: false,
      reason: "access-changed",
    });
    expect(await render()).toContain(
      "its Cloudflare Access settings have changed since",
    );
  });

  it("an unknown browser sees today's form with no notice, and the device check is never asked of anyone else", async () => {
    mocks.isKnownDeviceHere.mockResolvedValue(false);
    for (const decision of [
      { open: false, reason: "new-address", address: "bindex.local" },
      { open: false, reason: "through-cloudflare" },
      { open: false, reason: "no-access-token", check: "missing" },
      { open: false, reason: "access-changed" },
    ]) {
      mocks.decideOpen.mockResolvedValue(decision);
      const html = await render();
      expect(html).not.toContain("Sign-in is off for this Bindex");
      expect(html).not.toContain("lucide-shield-off");
      expect(html).toContain("Username");
    }
  });

  it("while sign-in is needed there is no notice, and the device cookie is not even checked", async () => {
    const html = await render();
    expect(html).not.toContain('role="note"');
    expect(mocks.isKnownDeviceHere).not.toHaveBeenCalled();
  });

  it("an address that opens goes on to /enter with the safe next path", async () => {
    mocks.decideOpen.mockResolvedValue({ open: true, ownerId: "owner" });
    expect(await redirectOf("/inventory")).toBe("/enter?next=%2Finventory");
    expect(await redirectOf("https://evil.example")).toBe("/enter?next=%2F");
  });

  it("a live session still goes straight to next, before anything is decided", async () => {
    mocks.readSessionCookie.mockResolvedValue("token");
    mocks.validateSession.mockResolvedValue({ id: "s" });
    expect(await redirectOf("/inventory")).toBe("/inventory");
    expect(mocks.decideOpen).not.toHaveBeenCalled();
  });

  it("an unclaimed instance still goes to /setup", async () => {
    mocks.isSetupRequired.mockResolvedValue(true);
    expect(await redirectOf()).toBe("/setup");
    expect(mocks.decideOpen).not.toHaveBeenCalled();
  });
});

describe("the sign-in page after /enter could not give a session (entered=0)", () => {
  beforeEach(() => {
    mocks.decideOpen.mockResolvedValue({ open: true, ownerId: "owner" });
  });

  it("at an address that opens, there is no redirect and the form renders, with no new words", async () => {
    const html = await render("/inventory", { entered: "0" });
    expect(html).toContain("Sign in");
    expect(html).toContain("Username");
    expect(html).toContain("Password");
    expect(html).not.toContain('role="note"');
    expect(html).not.toContain("lucide-shield-off");
    expect(html).not.toContain("Sign-in is off");
    expect(mocks.isKnownDeviceHere).not.toHaveBeenCalled();
  });

  it("the marker is not passed to the form or kept in next", async () => {
    const html = await render("/inventory?q=m3", { entered: "0" });
    expect(html).not.toContain("entered");
    expect(html).toContain("/inventory?q=m3");
  });

  it("with entered=1, an empty value or no marker it still goes to /enter", async () => {
    for (const entered of ["1", "", "00", "false", " 0"]) {
      expect(await redirectOf("/inventory", { entered }), entered).toBe(
        "/enter?next=%2Finventory",
      );
    }
    expect(await redirectOf("/inventory")).toBe("/enter?next=%2Finventory");
  });

  it("a repeated parameter uses the first value", async () => {
    expect(await redirectOf("/inventory", { entered: ["1", "0"] })).toBe(
      "/enter?next=%2Finventory",
    );
    expect(await render("/inventory", { entered: ["0", "1"] })).toContain(
      "Username",
    );
  });

  it("only makes the page stricter: a live session, an unclaimed instance and a closed address behave as without it", async () => {
    mocks.readSessionCookie.mockResolvedValue("token");
    mocks.validateSession.mockResolvedValue({ id: "s" });
    expect(await redirectOf("/inventory", { entered: "0" })).toBe("/inventory");
    mocks.readSessionCookie.mockResolvedValue(undefined);
    mocks.validateSession.mockResolvedValue(null);
    mocks.isSetupRequired.mockResolvedValue(true);
    expect(await redirectOf("/inventory", { entered: "0" })).toBe("/setup");
    mocks.isSetupRequired.mockResolvedValue(false);
    mocks.decideOpen.mockResolvedValue({
      open: false,
      reason: "new-address",
      address: "bindex.local",
    });
    expect(await render("/inventory", { entered: "0" })).toContain(
      "this address is new to it: bindex.local",
    );
  });
});
