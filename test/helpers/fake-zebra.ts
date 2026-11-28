import net from "node:net";

/**
 * A fake Zebra printer: a TCP server on 127.0.0.1 with a random port. It
 * records every connection and answers ~HI, ~HS, ~HQES and ^HW from a state
 * object the test can change. ^DF and ^ID update its stored files, so install,
 * verify and remove can be tested end to end.
 *
 * Modes:
 * - online: answers everything.
 * - silent-on-status: media out. ~HS gets no reply at all (as on a real
 *   printer), ~HQES reports media out.
 * - refuse: the port is closed, so a connection is refused.
 * - slow-reader: stops reading from the socket for `readDelayMs`, so a big
 *   write cannot complete.
 * - drop-mid-write: resets the connection once `dropAfterBytes` have arrived.
 *
 * `silent` can also name single commands to ignore (for example "^HW" to test
 * the directory query going unanswered while the printer is otherwise fine).
 */

export type FakeMode =
  | "online"
  | "silent-on-status"
  | "refuse"
  | "slow-reader"
  | "drop-mid-write";

export type FakeCommand = "~HI" | "~HS" | "~HQES" | "^HW";

export interface FakeState {
  model: string;
  firmware: string;
  dpmm: number;
  memoryKb: number;
  /** ~HS flags. */
  status: {
    paperOut: boolean;
    paused: boolean;
    headOpen: boolean;
    ribbonOut: boolean;
    bufferFull: boolean;
    overTemperature: boolean;
    underTemperature: boolean;
    thermalTransfer: boolean;
    continuousMedia: boolean;
    labelLengthDots: number;
    formatsInBuffer: number;
  };
  /** ~HQES flags. */
  errors: {
    mediaOut: boolean;
    ribbonOut: boolean;
    headOpen: boolean;
    cutterFault: boolean;
    printheadOverTemperature: boolean;
    motorOverTemperature: boolean;
    badPrintheadElement: boolean;
    paused: boolean;
  };
  warnings: {
    needsCalibration: boolean;
    cleanPrinthead: boolean;
    replacePrinthead: boolean;
    paperNearEnd: boolean;
  };
  /** Stored files by full path, "E:BXP1A.ZPL" to the text that stored it. */
  files: Map<string, string>;
  bytesFree: number;
  /** ^DF stores nothing, as when the flash is full. */
  flashFull: boolean;
  /** Commands that get no reply. */
  silent: Set<FakeCommand>;
  /** Wait this long before every reply. */
  replyDelayMs: number;
  /** slow-reader: how long to stop reading. */
  readDelayMs: number;
  /** drop-mid-write: reset after this many bytes. */
  dropAfterBytes: number;
}

export interface FakeJob {
  id: number;
  /** Order in which connections opened and closed, from one counter. */
  openedSeq: number;
  /** performance.now() when the connection was accepted, for comparing with client-side times. */
  openedAt: number;
  closedSeq: number | null;
  /** Everything received on the connection. */
  data: string;
  /** The commands recognised on it, in order: "~HS", or a whole ^XA...^XZ. */
  commands: string[];
}

const OPEN_STAMP_DELAY_MS = 5;

const DEFAULT_STATE = (): FakeState => ({
  model: "ZD420-203dpi",
  firmware: "V84.20.18Z",
  dpmm: 8,
  memoryKb: 65536,
  status: {
    paperOut: false,
    paused: false,
    headOpen: false,
    ribbonOut: false,
    bufferFull: false,
    overTemperature: false,
    underTemperature: false,
    thermalTransfer: false,
    continuousMedia: false,
    labelLengthDots: 120,
    formatsInBuffer: 0,
  },
  errors: {
    mediaOut: false,
    ribbonOut: false,
    headOpen: false,
    cutterFault: false,
    printheadOverTemperature: false,
    motorOverTemperature: false,
    badPrintheadElement: false,
    paused: false,
  },
  warnings: {
    needsCalibration: false,
    cleanPrinthead: false,
    replacePrinthead: false,
    paperNearEnd: false,
  },
  files: new Map(),
  bytesFree: 52_428_800,
  flashFull: false,
  silent: new Set(),
  replyDelayMs: 0,
  readDelayMs: 60_000,
  dropAfterBytes: 1,
});

export interface FakeZebra {
  readonly host: string;
  readonly port: number;
  readonly state: FakeState;
  readonly mode: FakeMode;
  /** Every connection so far, oldest first. */
  readonly jobs: FakeJob[];
  /** The printing jobs only: every ^XA...^XZ block that is not a ^DF, ^ID or ^HW. */
  labelBlocks(): string[];
  setMode(mode: FakeMode): Promise<void>;
  /** Forget recorded jobs; keep stored files. */
  clearJobs(): void;
  close(): Promise<void>;
}

const STX = "\x02";
const ETX = "\x03";
const CRLF = "\r\n";

const hex8 = (value: number): string =>
  value.toString(16).toUpperCase().padStart(8, "0");

function errorGroup(state: FakeState): number {
  const e = state.errors;
  let value = 0;
  if (e.mediaOut) value |= 0x1;
  if (e.ribbonOut) value |= 0x2;
  if (e.headOpen) value |= 0x4;
  if (e.cutterFault) value |= 0x8;
  if (e.printheadOverTemperature) value |= 0x10;
  if (e.motorOverTemperature) value |= 0x20;
  if (e.badPrintheadElement) value |= 0x40;
  if (e.paused) value |= 0x10000;
  return value;
}

function warningGroup(state: FakeState): number {
  const w = state.warnings;
  let value = 0;
  if (w.needsCalibration) value |= 0x1;
  if (w.cleanPrinthead) value |= 0x2;
  if (w.replacePrinthead) value |= 0x4;
  if (w.paperNearEnd) value |= 0x8;
  return value;
}

const bit = (value: boolean): string => (value ? "1" : "0");

function hostIdentification(state: FakeState): string {
  return `${STX}${state.model},${state.firmware},${state.dpmm},${state.memoryKb}KB${ETX}${CRLF}`;
}

function hostStatus(state: FakeState): string {
  const s = state.status;
  const one = `${STX}030,${bit(s.paperOut)},${bit(s.paused)},${String(s.labelLengthDots).padStart(4, "0")},${String(s.formatsInBuffer).padStart(3, "0")},${bit(s.bufferFull)},0,0,000,0,${bit(s.underTemperature)},${bit(s.overTemperature)}${ETX}${CRLF}`;
  const function_ = s.continuousMedia ? "080" : "000";
  const two = `${STX}${function_},0,${bit(s.headOpen)},${bit(s.ribbonOut)},${bit(s.thermalTransfer)},2,6,0,00000000,0,001${ETX}${CRLF}`;
  const three = `${STX}1234,0${ETX}${CRLF}`;
  return one + two + three;
}

function errorStatus(state: FakeState): string {
  const e = errorGroup(state);
  const w = warningGroup(state);
  return `${STX}PRINTER STATUS${CRLF} ERRORS: ${e === 0 ? 0 : 1} 00000000 ${hex8(e)}${CRLF} WARNINGS: ${w === 0 ? 0 : 1} 00000000 ${hex8(w)}${CRLF}${ETX}${CRLF}`;
}

/** A ZPL file pattern ("E:BX*.ZPL", "E:*.*") as a regular expression. */
function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .toUpperCase()
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}

function qualify(path: string): string {
  const upper = path.trim().toUpperCase();
  return /^[A-Z]:/.test(upper) ? upper : `R:${upper}`;
}

function directory(state: FakeState, pattern: string): string {
  const qualified = qualify(pattern);
  const drive = qualified.slice(0, 2);
  const matcher = globToRegExp(qualified);
  const rows: string[] = [];
  for (const [path, content] of [...state.files.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (matcher.test(path)) {
      const size = Buffer.byteLength(content);
      rows.push(
        `*${path}${" ".repeat(Math.max(2, 20 - path.length))}${String(size).padStart(6, "0")}  ${CRLF}`,
      );
    }
  }
  return `${STX}${CRLF} DIR ${drive}${CRLF}${rows.join("")}${CRLF}-${String(state.bytesFree).padStart(10, " ")} bytes free ${drive}${CRLF}${ETX}`;
}

/** Applies a stored-format block: ^DF stores it, ^ID deletes. */
function applyBlock(state: FakeState, block: string): void {
  const store = /\^DF([A-Za-z]:[A-Za-z0-9_]+\.[A-Za-z]{3})/.exec(block);
  if (store?.[1]) {
    if (!state.flashFull) state.files.set(store[1].toUpperCase(), block);
    return;
  }
  for (const del of block.matchAll(
    /\^ID([A-Za-z]:[A-Za-z0-9_*?]+\.[A-Za-z*?]+)/g,
  )) {
    const matcher = globToRegExp(del[1] ?? "");
    for (const path of [...state.files.keys()]) {
      if (matcher.test(path)) state.files.delete(path);
    }
  }
}

function isControlBlock(block: string): boolean {
  return /\^DF|\^ID|\^HW|\^MN|\^JUS|\^PW/.test(block) && !/\^PQ/.test(block);
}

export interface FakeOptions {
  mode?: FakeMode;
  state?: Partial<Omit<FakeState, "files" | "silent">> & {
    files?: Record<string, string>;
    silent?: FakeCommand[];
  };
}

/** Starts a fake printer. Always `await fake.close()` when the test is over. */
export async function startFakeZebra(
  options: FakeOptions = {},
): Promise<FakeZebra> {
  const state = DEFAULT_STATE();
  const { files, silent, ...rest } = options.state ?? {};
  Object.assign(state, rest);
  for (const [path, content] of Object.entries(files ?? {})) {
    state.files.set(path.toUpperCase(), content);
  }
  for (const command of silent ?? []) state.silent.add(command);

  const jobs: FakeJob[] = [];
  const sockets = new Set<net.Socket>();
  let sequence = 0;
  let mode: FakeMode = "online";
  let listening = false;
  let port = 0;

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    // The previous connection's close can reach this process a moment after
    // this accept even though the client closed first, so the open is stamped
    // a few ms late (or when first read, whichever comes first).
    let openedSeq: number | null = null;
    const stampOpened = () => {
      openedSeq ??= ++sequence;
      return openedSeq;
    };
    setTimeout(stampOpened, OPEN_STAMP_DELAY_MS).unref();
    const job: FakeJob = {
      id: jobs.length + 1,
      get openedSeq() {
        return stampOpened();
      },
      openedAt: performance.now(),
      closedSeq: null,
      data: "",
      commands: [],
    };
    jobs.push(job);
    let buffer = "";
    let received = 0;
    let chain = Promise.resolve();

    const reply = (command: FakeCommand, text: string) => {
      if (state.silent.has(command)) return;
      chain = chain.then(async () => {
        if (state.replyDelayMs > 0) {
          await new Promise((done) => setTimeout(done, state.replyDelayMs));
        }
        if (!socket.destroyed) socket.write(text, "latin1");
      });
    };

    const handle = (): void => {
      for (;;) {
        buffer = buffer.replace(/^\s+/, "");
        if (buffer === "") return;
        if (buffer.startsWith("~HI")) {
          job.commands.push("~HI");
          buffer = buffer.slice(3);
          reply("~HI", hostIdentification(state));
        } else if (buffer.startsWith("~HS")) {
          job.commands.push("~HS");
          buffer = buffer.slice(3);
          if (mode === "silent-on-status") continue;
          reply("~HS", hostStatus(state));
        } else if (buffer.startsWith("~HQES")) {
          job.commands.push("~HQES");
          buffer = buffer.slice(5);
          reply("~HQES", errorStatus(state));
        } else if (buffer.startsWith("^XA")) {
          const end = buffer.indexOf("^XZ");
          if (end === -1) return; // wait for the rest
          const block = buffer.slice(0, end + 3);
          buffer = buffer.slice(end + 3);
          job.commands.push(block);
          const hw = /\^HW([A-Za-z]:[A-Za-z0-9_*?]+\.[A-Za-z*?]+)/.exec(block);
          if (hw?.[1]) reply("^HW", directory(state, hw[1]));
          else applyBlock(state, block);
        } else {
          // ~JC, ~JA, ~SD and anything else: one line.
          const newline = buffer.search(/[\r\n]/);
          const line = newline === -1 ? buffer : buffer.slice(0, newline);
          if (newline === -1 && !/\s$/.test(buffer)) {
            // Could be an incomplete command; keep it until more arrives.
            job.commands.push(line);
            buffer = "";
            return;
          }
          job.commands.push(line);
          buffer = buffer.slice(line.length);
        }
      }
    };

    if (mode === "slow-reader") {
      socket.pause();
      setTimeout(() => socket.resume(), state.readDelayMs).unref();
    }
    socket.on("data", (chunk: Buffer) => {
      const text = chunk.toString("latin1");
      job.data += text;
      received += chunk.length;
      if (mode === "drop-mid-write" && received >= state.dropAfterBytes) {
        socket.resetAndDestroy();
        return;
      }
      buffer += text;
      handle();
    });
    socket.on("close", () => {
      sockets.delete(socket);
      job.closedSeq = ++sequence;
    });
    // Reads end when the client ends; answer what is pending, then close.
    socket.on("end", () => {
      void chain.then(() => socket.end());
    });
  });

  const listen = (wanted: number): Promise<void> =>
    new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(wanted, "127.0.0.1", () => {
        server.removeListener("error", reject);
        const address = server.address();
        port = typeof address === "object" && address ? address.port : wanted;
        listening = true;
        resolve();
      });
    });

  const unlisten = (): Promise<void> =>
    new Promise((resolve) => {
      if (!listening) {
        resolve();
        return;
      }
      listening = false;
      server.close(() => resolve());
    });

  await listen(0);

  const setMode = async (next: FakeMode): Promise<void> => {
    if (next === "refuse") {
      mode = next;
      await unlisten();
      return;
    }
    if (mode === "refuse") await listen(port);
    mode = next;
    if (next === "silent-on-status") {
      state.status.paperOut = true;
      state.errors.mediaOut = true;
    }
  };
  if (options.mode && options.mode !== "online") await setMode(options.mode);

  return {
    host: "127.0.0.1",
    get port() {
      return port;
    },
    state,
    get mode() {
      return mode;
    },
    jobs,
    labelBlocks() {
      return jobs.flatMap((job) =>
        job.commands.filter(
          (command) => command.startsWith("^XA") && !isControlBlock(command),
        ),
      );
    },
    setMode,
    clearJobs() {
      jobs.length = 0;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await unlisten();
    },
  };
}
