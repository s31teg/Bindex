import { afterEach, describe, expect, it, vi } from "vitest";
import { buildId } from "./build-id";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildId", () => {
  it("is the id the build put in the environment", () => {
    vi.stubEnv("BINDEX_BUILD_ID", "0b6f-test");
    expect(buildId()).toBe("0b6f-test");
  });

  it("is null when there is none, or it is empty", () => {
    vi.stubEnv("BINDEX_BUILD_ID", "");
    expect(buildId()).toBeNull();
    vi.stubEnv("BINDEX_BUILD_ID", undefined);
    expect(buildId()).toBeNull();
  });
});
