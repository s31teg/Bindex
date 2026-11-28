import { describe, expect, it } from "vitest";
import {
  CAMERA_PROBLEM_TEXT,
  type CameraProblem,
  cameraProblemFromError,
  canRetryCamera,
  checkCameraSupport,
} from "./camera";

describe("checkCameraSupport", () => {
  it("is insecure first, because a plain-http address has no camera API at all", () => {
    expect(
      checkCameraSupport({ isSecureContext: false, hasMediaDevices: false }),
    ).toBe("insecure");
    expect(
      checkCameraSupport({ isSecureContext: false, hasMediaDevices: true }),
    ).toBe("insecure");
  });

  it("is unsupported when a secure page still has no mediaDevices", () => {
    expect(
      checkCameraSupport({ isSecureContext: true, hasMediaDevices: false }),
    ).toBe("unsupported");
  });

  it("is null when the camera can be tried", () => {
    expect(
      checkCameraSupport({ isSecureContext: true, hasMediaDevices: true }),
    ).toBeNull();
  });
});

describe("cameraProblemFromError", () => {
  it.each([
    ["NotAllowedError", "denied"],
    ["SecurityError", "denied"],
    ["NotFoundError", "none"],
    ["OverconstrainedError", "none"],
    ["NotReadableError", "busy"],
    ["TypeError", "unsupported"],
    ["SomethingElse", "failed"],
  ] as const)("%s is %s", (name, problem) => {
    expect(cameraProblemFromError({ name })).toBe(problem);
  });

  it("treats a non-error as a failure", () => {
    expect(cameraProblemFromError(null)).toBe("failed");
    expect(cameraProblemFromError("nope")).toBe("failed");
  });
});

describe("camera messages", () => {
  it("is one sentence for each problem, with no exclamation mark", () => {
    for (const problem of Object.keys(CAMERA_PROBLEM_TEXT) as CameraProblem[]) {
      const text = CAMERA_PROBLEM_TEXT[problem];
      expect(text).not.toContain("!");
      expect(text.endsWith(".")).toBe(true);
      expect(text.slice(0, -1)).not.toMatch(/[.!?]/);
    }
  });

  it("offers a retry only where trying again can help", () => {
    expect(canRetryCamera("denied")).toBe(true);
    expect(canRetryCamera("busy")).toBe(true);
    expect(canRetryCamera("insecure")).toBe(false);
    expect(canRetryCamera("none")).toBe(false);
    // The code reader may load next time (a dropped connection): trying again can help.
    expect(canRetryCamera("decoder")).toBe(true);
  });
});

describe("the decoder problem", () => {
  it("says the code reader did not load and leads with what still works: the typed code (a photo needs the same reader)", () => {
    expect(CAMERA_PROBLEM_TEXT.decoder).toContain("code reader");
    expect(CAMERA_PROBLEM_TEXT.decoder).toContain("type the code");
    expect(CAMERA_PROBLEM_TEXT.decoder).not.toContain("take a photo");
  });
});
