import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({
  headers: {} as Record<string, string>,
  cookies: {} as Record<string, string>,
  set: [] as {
    name: string;
    value: string;
    options: Record<string, unknown>;
  }[],
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(request.headers),
  cookies: async () => ({
    get: (name: string) =>
      name in request.cookies
        ? { name, value: request.cookies[name] }
        : undefined,
    set: (name: string, value: string, options: Record<string, unknown>) =>
      void request.set.push({ name, value, options }),
  }),
}));

import { readPasswordContext } from "./password-context";

beforeEach(() => {
  request.headers = {};
  request.cookies = {};
  request.set = [];
  vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
});

describe("readPasswordContext", () => {
  it("reads the client address and the device cookie, and remember sets the cookie", async () => {
    request.headers = {
      "x-forwarded-for": "192.0.2.55",
      "x-forwarded-proto": "https",
    };
    request.cookies = { bindex_device: "device-token" };
    const context = await readPasswordContext();
    expect(context.ip).toBe("192.0.2.55");
    expect(context.deviceToken).toBe("device-token");
    await context.remember?.("fresh-token");
    expect(request.set).toEqual([
      {
        name: "bindex_device",
        value: "fresh-token",
        options: expect.objectContaining({
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: true,
        }),
      },
    ]);
  });

  it("has no address and no device when the request carries neither", async () => {
    const context = await readPasswordContext();
    expect(context.ip).toBeNull();
    expect(context.deviceToken).toBeUndefined();
  });
});
