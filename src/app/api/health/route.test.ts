import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `connection()` only works inside a Next.js request; the handler's own logic
// is what is under test.
vi.mock("next/server", () => ({ connection: async () => {} }));

type Health = { status: string; db: string };
const checkHealth = vi.fn<() => Promise<Health>>();
vi.mock("@/server/services/health", () => ({
  checkHealth: () => checkHealth(),
}));

import { GET } from "./route";

beforeEach(() => {
  checkHealth.mockReset();
  vi.stubEnv("BINDEX_BUILD_ID", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/health", () => {
  it("answers 200 ok when the database is up", async () => {
    checkHealth.mockResolvedValue({ status: "ok", db: "up" });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(await response.json()).toEqual({
      status: "ok",
      version: expect.any(String),
      db: "up",
      build: null,
    });
  });

  it("reports the id of the running build, or null when there is none", async () => {
    checkHealth.mockResolvedValue({ status: "ok", db: "up" });
    expect((await (await GET()).json()).build).toBeNull();
    vi.stubEnv("BINDEX_BUILD_ID", "build-a");
    expect((await (await GET()).json()).build).toBe("build-a");
  });

  it("answers 503 degraded when the database is down", async () => {
    checkHealth.mockResolvedValue({ status: "degraded", db: "down" });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(await response.json()).toEqual({
      status: "degraded",
      version: expect.any(String),
      db: "down",
      build: null,
    });
  });

  it("answers 503 misconfigured, db unknown, when the environment is invalid", async () => {
    checkHealth.mockResolvedValue({ status: "misconfigured", db: "unknown" });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(await response.json()).toEqual({
      status: "misconfigured",
      version: expect.any(String),
      db: "unknown",
      build: null,
    });
  });

  it("does not put failure details in the public response", async () => {
    checkHealth.mockResolvedValue({ status: "degraded", db: "down" });
    const body = JSON.stringify(await (await GET()).json());
    expect(body).not.toMatch(/postgres|password|ECONN/i);
  });
});
