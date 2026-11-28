import { describe, expect, it } from "vitest";
import { RenderQueue, RenderQueueFullError, RenderSkippedError } from "./queue";

/** Holds the thread for `ms`, like a synchronous drawing does. */
function busy(ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // spin
  }
}

describe("RenderQueue", () => {
  it("runs jobs one at a time, in the order they were queued", async () => {
    const queue = new RenderQueue();
    let running = 0;
    let most = 0;
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        queue.run(async () => {
          running += 1;
          most = Math.max(most, running);
          await new Promise((r) => setTimeout(r, 2));
          order.push(n);
          running -= 1;
        }),
      ),
    );
    expect(most).toBe(1);
    expect(order).toEqual([1, 2, 3, 4, 5]);
  });

  it("gives the event loop a turn between two jobs: a timer fires between two renders", async () => {
    const queue = new RenderQueue();
    const seen: string[] = [];
    setTimeout(() => seen.push("timer"), 0);
    await Promise.all([
      queue.run(() => {
        busy(15);
        seen.push("first render");
      }),
      queue.run(() => {
        busy(15);
        seen.push("second render");
      }),
    ]);
    expect(seen).toEqual(["first render", "timer", "second render"]);
  });

  it("lets a steady timer tick between synchronous renders", async () => {
    const queue = new RenderQueue();
    let ticks = 0;
    const interval = setInterval(() => {
      ticks += 1;
    }, 1);
    // The ticks counted when each job starts. Without turns no tick would run
    // until the end. The check is on order, not on elapsed time, so a slow
    // machine or a pause for memory clean-up cannot fail it.
    const ticksAtStart: number[] = [];
    try {
      await Promise.all(
        Array.from({ length: 30 }, () =>
          queue.run(() => {
            ticksAtStart.push(ticks);
            busy(3);
          }),
        ),
      );
    } finally {
      clearInterval(interval);
    }
    const gaps = ticksAtStart
      .slice(1)
      .filter((count, i) => count > (ticksAtStart[i] as number)).length;
    // A tick came between most pairs of renders (at least half of the 29).
    expect(gaps).toBeGreaterThanOrEqual(15);
  });

  it("refuses a job beyond the limit and carries on with the line", async () => {
    const queue = new RenderQueue(3);
    const done: number[] = [];
    const jobs = [1, 2, 3].map((n) => queue.run(() => done.push(n)));
    expect(queue.pending).toBe(3);
    const refused = queue.run(() => done.push(4));
    await expect(refused).rejects.toBeInstanceOf(RenderQueueFullError);
    await expect(refused).rejects.toMatchObject({
      status: 503,
      code: "unavailable",
    });
    await Promise.all(jobs);
    expect(done).toEqual([1, 2, 3]);
    expect(queue.pending).toBe(0);
    // room again once the line has gone down
    await expect(queue.run(() => "again")).resolves.toBe("again");
  });

  it("does not run a job whose caller has gone, and runs the others", async () => {
    const queue = new RenderQueue();
    let gone = false;
    const ran: string[] = [];
    const first = queue.run(() => {
      ran.push("first");
      gone = true;
    });
    const second = queue.run(() => ran.push("second"), { skip: () => gone });
    const third = queue.run(() => ran.push("third"));
    await first;
    await expect(second).rejects.toBeInstanceOf(RenderSkippedError);
    await third;
    expect(ran).toEqual(["first", "third"]);
    expect(queue.pending).toBe(0);
  });

  it("returns each job's result and counts what is pending", async () => {
    const queue = new RenderQueue();
    expect(queue.pending).toBe(0);
    const a = queue.run(() => "a");
    const b = queue.run(async () => "b");
    expect(queue.pending).toBe(2);
    expect(await Promise.all([a, b])).toEqual(["a", "b"]);
    expect(queue.pending).toBe(0);
  });

  it("passes a failure to its caller and carries on with the line", async () => {
    const queue = new RenderQueue();
    const bad = queue.run(() => {
      throw new Error("no good");
    });
    const good = queue.run(() => "fine");
    await expect(bad).rejects.toThrow("no good");
    await expect(good).resolves.toBe("fine");
    expect(queue.pending).toBe(0);
  });
});
