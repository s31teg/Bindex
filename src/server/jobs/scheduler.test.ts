import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startupTaskNames } from "@/server/boot";
import type { Database } from "@/server/db/types";
import type { HousekeepingReport } from "./housekeeping";
import {
  FIRST_RUN_DELAY_MS,
  RUN_INTERVAL_MS,
  startHousekeepingTimer,
} from "./scheduler";

const fakeDb = {} as Database;
const report: HousekeepingReport = {
  status: "ran",
  startedAt: "",
  finishedAt: "",
  tasks: [],
  ok: true,
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("startHousekeepingTimer", () => {
  it("first runs a minute after start, then every hour", async () => {
    expect(FIRST_RUN_DELAY_MS).toBe(60_000);
    expect(RUN_INTERVAL_MS).toBe(3_600_000);
    const run = vi.fn(async () => report);
    const timer = startHousekeepingTimer(fakeDb, { run });
    expect(run).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(fakeDb);

    await vi.advanceTimersByTimeAsync(RUN_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RUN_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(3);
    timer.stop();
  });

  it("stop cancels a run that has not started yet and the repeating timer", async () => {
    const run = vi.fn(async () => report);
    startHousekeepingTimer(fakeDb, { run }).stop();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS + RUN_INTERVAL_MS);
    expect(run).not.toHaveBeenCalled();

    const second = startHousekeepingTimer(fakeDb, { run });
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    expect(run).toHaveBeenCalledTimes(1);
    second.stop();
    await vi.advanceTimersByTimeAsync(RUN_INTERVAL_MS * 3);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not keep the process alive", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const timer = startHousekeepingTimer(fakeDb, { run: async () => report });
    const first = setTimeoutSpy.mock.results[0]?.value as
      | { hasRef(): boolean }
      | undefined;
    expect(first?.hasRef()).toBe(false);
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    const repeating = setIntervalSpy.mock.results[0]?.value as
      | { hasRef(): boolean }
      | undefined;
    expect(repeating?.hasRef()).toBe(false);
    timer.stop();
  });

  it("logs a run that throws and tries again at the next tick", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi
      .fn<() => Promise<HousekeepingReport>>()
      .mockRejectedValueOnce(new Error("database unreachable"))
      .mockResolvedValue(report);
    const timer = startHousekeepingTimer(fakeDb, { run });
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]?.[1])).toContain("database unreachable");
    await vi.advanceTimersByTimeAsync(RUN_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
    timer.stop();
  });

  it("never starts a run while the previous one is still going", async () => {
    let release: () => void = () => {};
    const run = vi.fn(
      () =>
        new Promise<HousekeepingReport>((resolve) => {
          release = () => resolve(report);
        }),
    );
    const timer = startHousekeepingTimer(fakeDb, { run });
    await vi.advanceTimersByTimeAsync(FIRST_RUN_DELAY_MS);
    await vi.advanceTimersByTimeAsync(RUN_INTERVAL_MS * 2);
    expect(run).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(RUN_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
    release();
    timer.stop();
  });
});

describe("start-up registration", () => {
  it("housekeeping is registered with the start-up task registry", () => {
    expect(startupTaskNames()).toContain("housekeeping");
  });
});
