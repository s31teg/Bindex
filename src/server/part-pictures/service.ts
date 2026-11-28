import "server-only";
import {
  PICTURE_VERSION,
  type PictureRequest,
  pictureKey,
} from "@/lib/part-picture/url";
import { getEnv } from "@/server/env";
import { drawPicture } from "./draw";
import { RenderQueue, RenderSkippedError } from "./queue";
import { MAX_STORED_PICTURES, PictureStore } from "./store";

/**
 * The picture service: the one place a route or a page asks for a picture.
 *
 * A request is answered from memory, else from disk, else it is drawn once:
 * drawing goes through a queue that runs one picture at a time (see queue.ts),
 * the result is stored on disk and kept in a small memory cache. Two requests
 * for the same new picture at the same time share one drawing.
 */

export type PartPictureFile = {
  bytes: Buffer;
  /** A strong ETag: the picture's key, which includes the drawing version. */
  etag: string;
};

type Draw = (request: PictureRequest) => Promise<Buffer>;

export type PictureServiceOptions = {
  /** The media folder (MEDIA_DIR). */
  mediaDir: string;
  /** Replaces the drawing (tests). */
  draw?: Draw;
  /** The most pictures kept on disk. Default MAX_STORED_PICTURES. */
  maxFiles?: number;
  /** The most bytes kept in memory. Default 24 MB. */
  memoryBytes?: number;
  queue?: RenderQueue;
};

const MEMORY_BYTES = 24 * 1024 * 1024;

/**
 * When the folder is over its cap, it is cleared down to this share of it, so
 * a run of new pictures at the cap pays for one scan of the folder and not one
 * scan for every picture.
 */
const PRUNE_TO = 0.9;

/** Store failures already reported (by error code): a read-only folder is reported once, not for every picture. */
const reported = new Set<string>();

function reportStoreFailure(error: unknown): void {
  const code =
    (error as { code?: unknown } | null)?.code?.toString() ?? "unknown";
  if (reported.has(code)) return;
  reported.add(code);
  const message = error instanceof Error ? error.message : String(error);
  console.error(
    `[part-pictures] could not store a picture (${code}): ${message}. Pictures are still served from memory; this is reported once.`,
  );
}

/** One drawing in progress and everyone waiting for it. */
type Drawing = {
  promise: Promise<Buffer>;
  /** The requests waiting for it; the drawing is dropped only when every one has been cancelled. */
  waiters: (AbortSignal | undefined)[];
};

export class PictureService {
  readonly store: PictureStore;
  readonly queue: RenderQueue;
  private readonly draw: Draw;
  private readonly memoryBytes: number;
  private readonly memory = new Map<string, Buffer>();
  private memoryUsed = 0;
  private readonly drawing = new Map<string, Drawing>();
  /** How many pictures this service has drawn. */
  drawn = 0;

  constructor(options: PictureServiceOptions) {
    this.store = new PictureStore(options.mediaDir, {
      maxFiles: options.maxFiles,
    });
    this.queue = options.queue ?? new RenderQueue();
    this.draw = options.draw ?? drawPicture;
    this.memoryBytes = options.memoryBytes ?? MEMORY_BYTES;
  }

  /**
   * The picture for a request, drawn and stored if it is new. A `signal` that
   * aborts (the client went away) lets a picture that is still waiting in the
   * line go undrawn, unless another request is waiting for it too.
   */
  async get(
    request: PictureRequest,
    signal?: AbortSignal,
  ): Promise<PartPictureFile> {
    const key = pictureKey(request);
    const etag = `"${key}"`;

    const cached = this.memory.get(key);
    if (cached) {
      // most recently used goes last
      this.memory.delete(key);
      this.memory.set(key, cached);
      return { bytes: cached, etag };
    }

    const running = this.drawing.get(key);
    if (running) {
      running.waiters.push(signal);
      try {
        return { bytes: await running.promise, etag };
      } catch (error) {
        // The drawing was dropped just before this request joined it: ask again.
        if (error instanceof RenderSkippedError && !signal?.aborted) {
          return this.get(request, signal);
        }
        throw error;
      }
    }

    const entry: Drawing = {
      promise: Promise.resolve(Buffer.alloc(0)),
      waiters: [signal],
    };
    entry.promise = this.load(key, request, entry).finally(() =>
      this.drawing.delete(key),
    );
    this.drawing.set(key, entry);
    return { bytes: await entry.promise, etag };
  }

  private async load(
    key: string,
    request: PictureRequest,
    entry: Drawing,
  ): Promise<Buffer> {
    const stored = await this.store.get(key);
    if (stored) {
      this.remember(key, stored);
      return stored;
    }
    const bytes = await this.queue.run(() => this.draw(request), {
      skip: () => entry.waiters.every((signal) => signal?.aborted === true),
    });
    this.drawn += 1;
    try {
      await this.store.put(key, bytes);
      // Over the cap: clear the oldest now, down to a margin below it, rather
      // than wait for the hourly run or scan the folder again for the next picture.
      if ((await this.store.size()) > this.store.maxFiles) {
        await this.store.prune(
          PICTURE_VERSION,
          new Date(),
          Math.floor(this.store.maxFiles * PRUNE_TO),
        );
      }
    } catch (error) {
      // A full or read-only disk must not stop the picture being shown.
      reportStoreFailure(error);
    }
    this.remember(key, bytes);
    return bytes;
  }

  private remember(key: string, bytes: Buffer): void {
    if (bytes.length > this.memoryBytes / 4 || this.memory.has(key)) return;
    this.memory.set(key, bytes);
    this.memoryUsed += bytes.length;
    for (const [oldest, value] of this.memory) {
      if (this.memoryUsed <= this.memoryBytes) break;
      this.memory.delete(oldest);
      this.memoryUsed -= value.length;
    }
  }

  /** Bytes held in memory (tests). */
  get memorySize(): number {
    return this.memoryUsed;
  }
}

let shared: { dir: string; service: PictureService } | undefined;

/** The service for the configured media folder. One per process. */
export function partPictures(): PictureService {
  const dir = getEnv().MEDIA_DIR;
  if (!shared || shared.dir !== dir) {
    shared = { dir, service: new PictureService({ mediaDir: dir }) };
  }
  return shared.service;
}

/** Forgets which store failures were reported (tests). */
export function resetReportedStoreFailures(): void {
  reported.clear();
}

/** Housekeeping: removes old-version files, stray temp files and the oldest pictures beyond the cap. */
export async function prunePictures(now: Date = new Date()): Promise<number> {
  return partPictures().store.prune(PICTURE_VERSION, now);
}

export { MAX_STORED_PICTURES };
