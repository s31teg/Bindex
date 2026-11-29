import "server-only";
import { randomBytes } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

/**
 * Where drawn pictures are kept: `<MEDIA_DIR>/part-pictures/<key>.webp`, one
 * flat folder of its own, apart from the photos. The key is built by
 * `pictureKey` from a validated request (a version, a type, a thread or a dash
 * for a part with none, numbers on a grid, a material, a size, a ratio, a scheme: letters, digits, dots,
 * dashes and underscores). It is still checked here against a strict pattern,
 * and the resulting path must lie inside the folder, so no value from a
 * request can name a file anywhere else.
 *
 * The pictures can all be drawn again, so nothing here is precious: a file that
 * cannot be read is treated as missing, and `prune` removes files of other
 * drawing versions, left-over temp files and the oldest files beyond a cap.
 */

export const PICTURE_DIR_NAME = "part-pictures";
/** The most pictures kept on disk. */
export const MAX_STORED_PICTURES = 3000;

const KEY_PATTERN =
  /^v\d{1,4}_[a-z]{3,10}_(?:M\d{1,2}(?:\.\d)?|-)_[0-9.-]{1,8}_[0-9.-]{1,8}_[a-z]{4,8}_\d{2,3}x\d{2,3}_r[123]_(?:light|dark)$/;
const TEMP_PREFIX = ".tmp-";
const FILE_SUFFIX = ".webp";
/** Temp files younger than this may belong to a write in progress. */
const TEMP_GRACE_MS = 60 * 60 * 1000;

export class PictureStore {
  readonly dir: string;
  private count: number | undefined;
  /** Pictures written since the running prune listed the folder, so they are not forgotten from the count. */
  private writtenDuringPrune = 0;
  private pruning: Promise<number> | undefined;

  constructor(
    mediaDir: string,
    private readonly options: { maxFiles?: number } = {},
  ) {
    this.dir = path.join(
      /* turbopackIgnore: true */ path.resolve(
        /* turbopackIgnore: true */ mediaDir,
      ),
      PICTURE_DIR_NAME,
    );
  }

  get maxFiles(): number {
    return this.options.maxFiles ?? MAX_STORED_PICTURES;
  }

  /** The file for a key, or throws when the key is not one that pictureKey makes. */
  pathFor(key: string): string {
    if (!KEY_PATTERN.test(key) || key.includes("..")) {
      throw new Error("invalid picture key");
    }
    const full = path.join(
      /* turbopackIgnore: true */ this.dir,
      `${key}${FILE_SUFFIX}`,
    );
    if (path.dirname(full) !== this.dir) throw new Error("invalid picture key");
    return full;
  }

  /** The stored bytes, or null when there are none (or they cannot be read). */
  async get(key: string): Promise<Buffer | null> {
    const file = this.pathFor(key);
    try {
      return await readFile(/* turbopackIgnore: true */ file);
    } catch {
      return null;
    }
  }

  /** Stores a picture (a temp file and a rename, so a reader never sees half of one). */
  async put(key: string, bytes: Uint8Array): Promise<void> {
    const file = this.pathFor(key);
    await mkdir(this.dir, { recursive: true });
    const temp = path.join(
      this.dir,
      `${TEMP_PREFIX}${randomBytes(8).toString("hex")}`,
    );
    // Writing the same key again replaces a file; it is not one more picture.
    const existed = await stat(/* turbopackIgnore: true */ file).then(
      () => true,
      () => false,
    );
    try {
      await writeFile(temp, bytes, { mode: 0o640 });
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    if (!existed) {
      if (this.count !== undefined) this.count += 1;
      this.writtenDuringPrune += 1;
    }
  }

  /**
   * How many pictures are stored: counted from the folder once, then kept up
   * to date by writes and prunes. It is a good estimate, not a promise: files
   * removed or added by hand are noticed at the next prune.
   */
  async size(): Promise<number> {
    if (this.count === undefined) {
      this.count = (await this.list()).filter((f) => f.picture).length;
    }
    return this.count;
  }

  private async list(): Promise<{ name: string; picture: boolean }[]> {
    try {
      const names = await readdir(/* turbopackIgnore: true */ this.dir);
      return names.map((name) => ({
        name,
        picture: name.endsWith(FILE_SUFFIX) && !name.startsWith(TEMP_PREFIX),
      }));
    } catch {
      return [];
    }
  }

  /**
   * Keeps the folder tidy: removes pictures of another drawing version
   * (`currentVersion` is the number in their names), temp files older than an
   * hour and files that are not pictures, then the oldest pictures until at
   * most `keep` are left (default `maxFiles`; a caller that has just gone over
   * the cap passes less, to leave room). Returns how many files it removed.
   * Calls that overlap share one run.
   */
  prune(
    currentVersion: number,
    now: Date = new Date(),
    keep: number = this.maxFiles,
  ): Promise<number> {
    this.pruning ??= this.pruneNow(currentVersion, now, keep).finally(() => {
      this.pruning = undefined;
    });
    return this.pruning;
  }

  private async pruneNow(
    currentVersion: number,
    now: Date,
    keep: number,
  ): Promise<number> {
    let removed = 0;
    this.writtenDuringPrune = 0;
    const kept: { file: string; mtime: number }[] = [];
    for (const { name, picture } of await this.list()) {
      const file = path.join(this.dir, name);
      let info: Awaited<ReturnType<typeof stat>>;
      try {
        info = await stat(/* turbopackIgnore: true */ file);
      } catch {
        continue;
      }
      if (!info.isFile()) continue;
      const temp = name.startsWith(TEMP_PREFIX);
      const stale = temp
        ? now.getTime() - info.mtimeMs > TEMP_GRACE_MS
        : !picture || !name.startsWith(`v${currentVersion}_`);
      if (stale) {
        await rm(/* turbopackIgnore: true */ file, { force: true });
        removed += 1;
      } else if (picture) {
        kept.push({ file, mtime: info.mtimeMs });
      }
    }
    kept.sort((a, b) => a.mtime - b.mtime || a.file.localeCompare(b.file));
    const target = Math.min(keep, this.maxFiles);
    const over = kept.length - target;
    for (let i = 0; i < over; i++) {
      await rm(/* turbopackIgnore: true */ (kept[i] as { file: string }).file, {
        force: true,
      });
      removed += 1;
    }
    this.count = Math.min(kept.length, target) + this.writtenDuringPrune;
    return removed;
  }
}
