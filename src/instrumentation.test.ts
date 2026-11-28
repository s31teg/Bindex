import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const boot = vi.hoisted(() => vi.fn(async () => ({ status: "done" })));
vi.mock("@/server/boot", () => ({ boot }));

import { register } from "./instrumentation";

const saved = {
  runtime: process.env.NEXT_RUNTIME,
  phase: process.env.NEXT_PHASE,
};

function restore(
  name: "NEXT_RUNTIME" | "NEXT_PHASE",
  value: string | undefined,
) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeEach(() => {
  boot.mockClear();
});

afterEach(() => {
  restore("NEXT_RUNTIME", saved.runtime);
  restore("NEXT_PHASE", saved.phase);
});

describe("register", () => {
  it("boots in the Node.js runtime at server start", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    process.env.NEXT_PHASE = "phase-production-server";
    await register();
    expect(boot).toHaveBeenCalledTimes(1);
  });

  it("boots during development (no phase set)", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    delete process.env.NEXT_PHASE;
    await register();
    expect(boot).toHaveBeenCalledTimes(1);
  });

  it("does nothing during `next build`", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    process.env.NEXT_PHASE = "phase-production-build";
    await register();
    expect(boot).not.toHaveBeenCalled();
  });

  it("does nothing on the Edge runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    delete process.env.NEXT_PHASE;
    await register();
    expect(boot).not.toHaveBeenCalled();
  });

  it("does nothing when the runtime is unknown", async () => {
    delete process.env.NEXT_RUNTIME;
    await register();
    expect(boot).not.toHaveBeenCalled();
  });
});
