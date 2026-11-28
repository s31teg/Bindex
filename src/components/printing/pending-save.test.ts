import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LatestSave } from "./pending-save";

/** A save the test finishes by hand, so a value can be typed while it runs. */
function slowSave() {
  const calls: number[] = [];
  const finish: Array<(result: string) => void> = [];
  const save = (value: number) =>
    new Promise<string>((resolve) => {
      calls.push(value);
      finish.push(resolve);
    });
  return { calls, finish, save };
}

const tick = () => vi.advanceTimersByTimeAsync(0);

describe("LatestSave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves the last typed value after the quiet moment", async () => {
    const { calls, finish, save } = slowSave();
    const saver = new LatestSave(save);
    saver.type(2, 700);
    await vi.advanceTimersByTimeAsync(300);
    saver.type(20, 700);
    await vi.advanceTimersByTimeAsync(699);
    expect(calls).toEqual([]);
    expect(saver.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual([20]);
    finish[0]?.("ok");
    await tick();
    expect(saver.busy).toBe(false);
  });

  it("does not drop a value typed while a save runs: it waits, then is saved", async () => {
    const { calls, finish, save } = slowSave();
    const results: string[] = [];
    const saver = new LatestSave(save, { onResult: (r) => results.push(r) });
    // Type 2, and let its save start.
    saver.type(2, 700);
    await vi.advanceTimersByTimeAsync(700);
    expect(calls).toEqual([2]);
    // Type 0 to make 20 while it runs; its quiet moment ends while it still runs.
    saver.type(20, 700);
    await vi.advanceTimersByTimeAsync(700);
    expect(calls).toEqual([2]); // not started, and not lost
    expect(saver.busy).toBe(true);
    finish[0]?.("saved 2");
    await tick();
    expect(calls).toEqual([2, 20]);
    finish[1]?.("saved 20");
    await tick();
    expect(results).toEqual(["saved 2", "saved 20"]);
    expect(saver.busy).toBe(false);
  });

  it("waits for the quiet moment even when the running save ends first", async () => {
    const { calls, finish, save } = slowSave();
    const saver = new LatestSave(save);
    saver.type(2, 700);
    await vi.advanceTimersByTimeAsync(700);
    saver.type(20, 700);
    finish[0]?.("ok");
    await tick();
    expect(calls).toEqual([2]); // 20 is still in its quiet moment
    await vi.advanceTimersByTimeAsync(700);
    expect(calls).toEqual([2, 20]);
  });

  it("keeps only the newest of several values that wait behind a running save", async () => {
    const { calls, finish, save } = slowSave();
    const saver = new LatestSave(save);
    saver.submit(1);
    saver.submit(2);
    saver.submit(3);
    expect(calls).toEqual([1]);
    finish[0]?.("ok");
    await tick();
    expect(calls).toEqual([1, 3]);
    finish[1]?.("ok");
    await tick();
    expect(saver.busy).toBe(false);
  });

  it("saves a waiting value when the screen goes away (dispose), and never cancels a running save", async () => {
    const waiting = slowSave();
    const first = new LatestSave(waiting.save);
    first.type(20, 700);
    first.dispose();
    expect(waiting.calls).toEqual([20]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(waiting.calls).toEqual([20]); // the timer does not save it twice

    const running = slowSave();
    const second = new LatestSave(running.save);
    second.submit(2);
    second.type(20, 700);
    second.dispose(); // 2 is running: 20 goes right after it
    expect(running.calls).toEqual([2]);
    running.finish[0]?.("ok");
    await tick();
    expect(running.calls).toEqual([2, 20]);
  });

  it("flush saves what waits now and answers with the result of the last save", async () => {
    const { calls, finish, save } = slowSave();
    const saver = new LatestSave(save);
    expect(await saver.flush()).toBeNull(); // nothing to save
    saver.submit(2);
    saver.type(20, 700); // typed while 2 runs
    const flushed = saver.flush();
    finish[0]?.("saved 2");
    await tick();
    expect(calls).toEqual([2, 20]);
    finish[1]?.("saved 20");
    expect(await flushed).toBe("saved 20");
    expect(saver.busy).toBe(false);
  });

  it("flush waits for a save that is running, so what prints is what was saved", async () => {
    const { finish, save } = slowSave();
    const saver = new LatestSave(save);
    saver.submit(2);
    let answered = false;
    const flushed = saver.flush().then((r) => {
      answered = true;
      return r;
    });
    await tick();
    expect(answered).toBe(false);
    finish[0]?.("saved 2");
    expect(await flushed).toBe("saved 2");
  });

  it("cancel drops a value that has not started, and leaves a running save alone", async () => {
    const { calls, finish, save } = slowSave();
    const saver = new LatestSave(save);
    saver.submit(2);
    saver.type(20, 700);
    saver.cancel();
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual([2]);
    finish[0]?.("ok");
    await tick();
    expect(calls).toEqual([2]);
    expect(saver.busy).toBe(false);
  });

  it("says when a run starts and when it is over", async () => {
    const { finish, save } = slowSave();
    const events: string[] = [];
    const saver = new LatestSave(save, {
      onStart: () => events.push("start"),
      onResult: (r) => events.push(r),
      onIdle: () => events.push("idle"),
    });
    saver.submit(1);
    saver.submit(2);
    finish[0]?.("one");
    await tick();
    finish[1]?.("two");
    await tick();
    expect(events).toEqual(["start", "one", "two", "idle"]);
  });

  it("is not stuck after a save that rejects", async () => {
    const saver = new LatestSave(async (v: number) => {
      if (v === 1) throw new Error("offline");
      return "ok";
    });
    saver.submit(1);
    await tick();
    expect(saver.busy).toBe(false);
    saver.submit(2);
    expect(await saver.flush()).toBe("ok");
  });
});

describe("LatestSave and a save that fails", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A save that answers "fail" while `down` is true, and records what it was given. */
  function flaky() {
    const state = { down: true, calls: [] as number[] };
    const save = async (value: number) => {
      state.calls.push(value);
      return state.down ? "fail" : "ok";
    };
    return { state, save };
  }
  const isFailure = (r: string) => r === "fail";

  it("keeps a value whose save failed, and flush tries it again (the quantity is not lost)", async () => {
    const { state, save } = flaky();
    const saver = new LatestSave(save, { isFailure });
    saver.type(33, 700);
    await vi.advanceTimersByTimeAsync(700);
    expect(state.calls).toEqual([33]);
    expect(saver.busy).toBe(false);
    expect(saver.unsaved).toBe(true); // the field shows 33, the database does not

    state.down = false;
    expect(await saver.flush()).toBe("ok");
    expect(state.calls).toEqual([33, 33]);
    expect(saver.unsaved).toBe(false);
    expect(await saver.flush()).toBeNull(); // saved: nothing more to do
  });

  it("flush answers with the failure when the retry fails too, so a print is refused", async () => {
    const { state, save } = flaky();
    const saver = new LatestSave(save, { isFailure });
    saver.submit(33);
    await vi.advanceTimersByTimeAsync(0);
    expect(await saver.flush()).toBe("fail");
    expect(state.calls).toEqual([33, 33]);
    expect(saver.unsaved).toBe(true);
    state.down = false;
    expect(await saver.flush()).toBe("ok");
  });

  it("is tried again by the next change, which replaces the failed value", async () => {
    const { state, save } = flaky();
    const saver = new LatestSave(save, { isFailure });
    saver.submit(33);
    await vi.advanceTimersByTimeAsync(0);
    state.down = false;
    saver.type(34, 700);
    await vi.advanceTimersByTimeAsync(700);
    expect(state.calls).toEqual([33, 34]); // 33 is never saved after 34
    expect(saver.unsaved).toBe(false);
    expect(await saver.flush()).toBeNull();
  });

  it("does not bring back a failed value after cancel (the quantity no longer matters)", async () => {
    const { state, save } = flaky();
    const saver = new LatestSave(save, { isFailure });
    saver.submit(33);
    await vi.advanceTimersByTimeAsync(0);
    saver.cancel();
    expect(saver.unsaved).toBe(false);
    expect(await saver.flush()).toBeNull();
    expect(state.calls).toEqual([33]);
  });

  it("does not keep a failure of a save that was running when cancel came", async () => {
    const { calls, finish, save } = slowSave();
    const saver = new LatestSave(save, { isFailure });
    saver.submit(33);
    saver.cancel();
    finish[0]?.("fail");
    await tick();
    expect(saver.unsaved).toBe(false);
    expect(await saver.flush()).toBeNull();
    expect(calls).toEqual([33]);
  });

  it("dispose tries a failed value once more", async () => {
    const { state, save } = flaky();
    const saver = new LatestSave(save, { isFailure });
    saver.submit(33);
    await vi.advanceTimersByTimeAsync(0);
    state.down = false;
    saver.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.calls).toEqual([33, 33]);
    expect(saver.unsaved).toBe(false);
  });
});
