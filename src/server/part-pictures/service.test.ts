import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalDrawing, type PartDrawing } from "@/lib/part-picture";
import {
  PICTURE_SIZES,
  type PictureRequest,
  pictureKey,
} from "@/lib/part-picture/url";
import { RenderQueue, RenderQueueFullError, RenderSkippedError } from "./queue";
import { PictureService, resetReportedStoreFailures } from "./service";
import { PICTURE_DIR_NAME } from "./store";

let root: string;
beforeEach(async () => {
  resetReportedStoreFailures();
  root = await mkdtemp(path.join(os.tmpdir(), "bindex-pictures-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const screw = (length: number): PartDrawing =>
  canonicalDrawing({
    type: "bhcs",
    thread: "M3",
    length,
    outerDiameter: null,
    material: "steel",
  });
const req = (
  length: number,
  scheme: "light" | "dark" = "light",
): PictureRequest => ({
  drawing: screw(length),
  size: PICTURE_SIZES[2] as PictureRequest["size"],
  ratio: 1,
  scheme,
});

/** A fake drawing that counts its calls and returns bytes that name the request. */
function fakeDraw() {
  return vi.fn(async (r: PictureRequest) =>
    Buffer.from(`picture:${pictureKey(r)}`),
  );
}

describe("PictureService", () => {
  it("draws a new picture once, stores it, and answers the second request from memory", async () => {
    const draw = fakeDraw();
    const service = new PictureService({ mediaDir: root, draw });
    const first = await service.get(req(8));
    const second = await service.get(req(8));
    expect(draw).toHaveBeenCalledTimes(1);
    expect(second.bytes.equals(first.bytes)).toBe(true);
    expect(first.etag).toBe(`"${pictureKey(req(8))}"`);
    expect(await readdir(path.join(root, PICTURE_DIR_NAME))).toEqual([
      `${pictureKey(req(8))}.webp`,
    ]);
  });

  it("answers from disk after a restart, without drawing", async () => {
    const draw = fakeDraw();
    await new PictureService({ mediaDir: root, draw }).get(req(8));
    const again = fakeDraw();
    const fresh = new PictureService({ mediaDir: root, draw: again });
    const got = await fresh.get(req(8));
    expect(again).not.toHaveBeenCalled();
    expect(got.bytes.toString()).toBe(`picture:${pictureKey(req(8))}`);
    // and it is in memory now
    await rm(path.join(root, PICTURE_DIR_NAME), { recursive: true });
    expect((await fresh.get(req(8))).bytes.toString()).toBe(
      `picture:${pictureKey(req(8))}`,
    );
    expect(again).not.toHaveBeenCalled();
  });

  it("draws a picture that differs in any way separately", async () => {
    const draw = fakeDraw();
    const service = new PictureService({ mediaDir: root, draw });
    await service.get(req(8));
    await service.get(req(9));
    await service.get(req(8, "dark"));
    expect(draw).toHaveBeenCalledTimes(3);
  });

  it("shares one drawing between requests for the same new picture made at the same time", async () => {
    const draw = fakeDraw();
    const service = new PictureService({ mediaDir: root, draw });
    const all = await Promise.all(
      Array.from({ length: 10 }, () => service.get(req(8))),
    );
    expect(draw).toHaveBeenCalledTimes(1);
    expect(new Set(all.map((p) => p.bytes.toString())).size).toBe(1);
  });

  it("draws thirty new pictures one at a time, with the event loop turning between them", async () => {
    let running = 0;
    let most = 0;
    const draw = vi.fn(async (r: PictureRequest) => {
      running += 1;
      most = Math.max(most, running);
      const end = performance.now() + 3;
      while (performance.now() < end) {
        // a synchronous drawing
      }
      running -= 1;
      return Buffer.from(pictureKey(r));
    });
    const service = new PictureService({ mediaDir: root, draw });
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
    }, 1);
    await Promise.all(
      Array.from({ length: 30 }, (_, i) => service.get(req(2 + i))),
    );
    clearInterval(timer);
    expect(draw).toHaveBeenCalledTimes(30);
    expect(most).toBe(1);
    expect(ticks).toBeGreaterThan(10);
  });

  it("keeps the cap on stored pictures", async () => {
    const draw = fakeDraw();
    const service = new PictureService({ mediaDir: root, draw, maxFiles: 5 });
    for (let i = 0; i < 14; i++) {
      await service.get(req(2 + i));
      // distinct modification times, oldest first
      await new Promise((r) => setTimeout(r, 5));
    }
    const files = await readdir(path.join(root, PICTURE_DIR_NAME));
    expect(files.length).toBeLessThanOrEqual(5);
    expect(files.length).toBeGreaterThan(0);
    // the newest picture is still there
    expect(files).toContain(`${pictureKey(req(15))}.webp`);
  });

  it("bounds what it keeps in memory", async () => {
    const draw = vi.fn(async (r: PictureRequest) =>
      Buffer.alloc(1000, pictureKey(r)),
    );
    const service = new PictureService({
      mediaDir: root,
      draw,
      memoryBytes: 5000,
    });
    for (let i = 0; i < 20; i++) await service.get(req(2 + i));
    expect(service.memorySize).toBeLessThanOrEqual(5000);
    // an old one comes back from disk, not from a new drawing
    await service.get(req(2));
    expect(draw).toHaveBeenCalledTimes(20);
  });

  it("still returns a picture when it cannot be stored", async () => {
    const blocked = path.join(root, "file-not-folder");
    await writeFile(blocked, "x");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const service = new PictureService({
        mediaDir: blocked,
        draw: fakeDraw(),
      });
      const got = await service.get(req(8));
      expect(got.bytes.length).toBeGreaterThan(0);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("clears down to a margin below the cap, so the next pictures do not scan the folder again", async () => {
    const service = new PictureService({
      mediaDir: root,
      draw: fakeDraw(),
      maxFiles: 10,
    });
    const prune = vi.spyOn(service.store, "prune");
    for (let i = 0; i < 12; i++) {
      await service.get(req(2 + i));
      await new Promise((r) => setTimeout(r, 3));
    }
    // The 11th picture took the folder over 10 and cleared it to 9; the 12th made 10.
    expect(prune).toHaveBeenCalledTimes(1);
    const files = await readdir(path.join(root, PICTURE_DIR_NAME));
    expect(files.length).toBe(10);
  });

  it("reports a folder it cannot write to once, and still serves the pictures", async () => {
    const blocked = path.join(root, "file-not-folder");
    await writeFile(blocked, "x");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const service = new PictureService({
        mediaDir: blocked,
        draw: fakeDraw(),
      });
      for (let i = 0; i < 3; i++) {
        expect((await service.get(req(2 + i))).bytes.length).toBeGreaterThan(0);
      }
      expect(spy).toHaveBeenCalledTimes(1);
      // a message, not a stack
      expect(spy.mock.calls[0]).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  describe("a crowded line", () => {
    /** A drawing that waits until it is let go. */
    function gated() {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const draw = vi.fn(async (r: PictureRequest) => {
        await gate;
        return Buffer.from(pictureKey(r));
      });
      return { draw, release: () => release() };
    }

    it("refuses a new picture when the line is full", async () => {
      const { draw, release } = gated();
      const queue = new RenderQueue(2);
      const service = new PictureService({ mediaDir: root, draw, queue });
      const first = service.get(req(2));
      const second = service.get(req(3));
      await vi.waitFor(() => expect(queue.pending).toBe(2));
      await expect(service.get(req(4))).rejects.toBeInstanceOf(
        RenderQueueFullError,
      );
      // a picture already in memory or on disk does not need the line
      release();
      await Promise.all([first, second]);
      expect((await service.get(req(2))).bytes.length).toBeGreaterThan(0);
      // and the line has room again
      await expect(service.get(req(4))).resolves.toBeDefined();
    });

    /**
     * A queue that says when it has been asked for a given number of jobs. A
     * request reaches the queue after reading the disk, an I/O that finishes in
     * no fixed order, so a test that needs one request ahead of another waits
     * for the queue to have it, and does not poll or guess how long it takes.
     */
    class WatchedQueue extends RenderQueue {
      private asked = 0;
      private readonly watchers: { count: number; resolve: () => void }[] = [];

      override run<T>(
        job: () => T | Promise<T>,
        options: { skip?: () => boolean } = {},
      ): Promise<T> {
        const result = super.run(job, options);
        this.asked += 1;
        for (const watcher of this.watchers) {
          if (this.asked >= watcher.count) watcher.resolve();
        }
        return result;
      }

      /** Resolves when `run` has been called `count` times. */
      whenAsked(count: number): Promise<void> {
        if (this.asked >= count) return Promise.resolve();
        return new Promise((resolve) => this.watchers.push({ count, resolve }));
      }
    }

    it("does not draw a waiting picture whose request was cancelled", async () => {
      const { draw, release } = gated();
      const queue = new WatchedQueue();
      const service = new PictureService({ mediaDir: root, draw, queue });
      // The first request is in the line before the second is made, whichever
      // disk read would have finished first: the second waits behind it.
      const first = service.get(req(2));
      await queue.whenAsked(1);
      const controller = new AbortController();
      const second = service.get(req(3), controller.signal);
      const secondResult = second.catch((error: unknown) => error);
      await queue.whenAsked(2);
      controller.abort();
      release();
      await first;
      expect(await secondResult).toBeInstanceOf(RenderSkippedError);
      expect(draw).toHaveBeenCalledTimes(1);
      // nothing is stored or remembered for it, and a new request draws it
      await expect(service.get(req(3))).resolves.toBeDefined();
      expect(draw).toHaveBeenCalledTimes(2);
    });

    it("still draws a picture that one cancelled and one live request want", async () => {
      const { draw, release } = gated();
      const service = new PictureService({ mediaDir: root, draw });
      const first = service.get(req(2));
      const controller = new AbortController();
      const gone = service.get(req(3), controller.signal);
      const live = service.get(req(3));
      await vi.waitFor(() => expect(service.queue.pending).toBe(2));
      controller.abort();
      release();
      await first;
      expect((await live).bytes.toString()).toBe(`${pictureKey(req(3))}`);
      expect((await gone).bytes.length).toBeGreaterThan(0);
    });
  });

  it("passes a failed drawing on to the caller and does not remember it", async () => {
    let fail = true;
    const draw = vi.fn(async (r: PictureRequest) => {
      if (fail) throw new Error("draw failed");
      return Buffer.from(pictureKey(r));
    });
    const service = new PictureService({ mediaDir: root, draw });
    await expect(service.get(req(8))).rejects.toThrow("draw failed");
    fail = false;
    await expect(service.get(req(8))).resolves.toBeDefined();
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("really draws a WebP when no fake is given", async () => {
    const service = new PictureService({ mediaDir: root });
    const got = await service.get(req(8));
    expect(got.bytes.subarray(0, 4).toString()).toBe("RIFF");
    expect(got.bytes.subarray(8, 12).toString()).toBe("WEBP");
  });
});
