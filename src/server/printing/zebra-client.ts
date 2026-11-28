import "server-only";
import net from "node:net";
import { UnavailableError } from "@/server/errors";

export * from "./zebra-parsers";

/**
 * A raw TCP client for a Zebra printer on port 9100.
 *
 * Port 9100 gives no acknowledgement for a job: a write that finishes cleanly
 * means the bytes left this machine, not that a label printed. Nothing here
 * retries for that reason. Every failure is an UnavailableError whose message
 * names the printer's address.
 *
 * One conversation at a time per printer: every send and query runs inside a
 * per-address promise chain, so two batches never interleave on the wire.
 */

export interface PrinterAddress {
  host: string;
  port: number;
}

export interface ZebraTimeouts {
  /** Give up connecting after this long. */
  connectMs: number;
  /** A query ends after this long with nothing new arriving. */
  idleMs: number;
  /** A query ends after this long whatever happens. */
  hardMs: number;
  /** A send fails when the printer has not taken all the bytes by then. */
  sendMs: number;
  /**
   * After the last byte is written, how long to watch for the printer
   * resetting the connection before treating the write as clean.
   */
  lingerMs: number;
  /**
   * Before the first byte of a job is written, how long to watch a new
   * connection for the other side closing it. Something that accepts a
   * connection only to drop it (another device on port 9100, a print server
   * that is busy) does so at once; a printer waits for the job.
   */
  settleMs: number;
}

export const DEFAULT_TIMEOUTS: Readonly<ZebraTimeouts> = {
  connectMs: 3000,
  idleMs: 1500,
  hardMs: 4000,
  sendMs: 10_000,
  lingerMs: 100,
  settleMs: 40,
};

let timeouts: ZebraTimeouts = { ...DEFAULT_TIMEOUTS };

/**
 * Overrides the timeouts for every later call (tests use short ones). Returns a
 * function that puts the previous values back.
 */
export function setZebraTimeouts(
  overrides: Partial<ZebraTimeouts>,
): () => void {
  const previous = timeouts;
  timeouts = { ...timeouts, ...overrides };
  return () => {
    timeouts = previous;
  };
}

export function currentZebraTimeouts(): ZebraTimeouts {
  return { ...timeouts };
}

export type ZebraCallOptions = { timeouts?: Partial<ZebraTimeouts> };

const effective = (options?: ZebraCallOptions): ZebraTimeouts => ({
  ...timeouts,
  ...options?.timeouts,
});

export const addressText = (address: PrinterAddress): string =>
  address.host.includes(":") && !address.host.startsWith("[")
    ? `[${address.host}]:${address.port}`
    : `${address.host}:${address.port}`;

// --- Errors ------------------------------------------------------------------

/**
 * The addresses that reach this machine itself: 127.0.0.0/8, 0.0.0.0 (which
 * connects to this machine on Linux), ::1 and :: . A BlockList matches an
 * IPv4-mapped IPv6 address such as ::ffff:7f00:1 against the IPv4 rules.
 */
const SELF = new net.BlockList();
SELF.addSubnet("127.0.0.0", 8, "ipv4");
SELF.addAddress("0.0.0.0", "ipv4");
SELF.addAddress("::1", "ipv6");
SELF.addAddress("::", "ipv6");

/**
 * Whether `host` is this machine itself: "localhost", or an address that
 * reaches it, compared as a parsed address and not as text, so `127.1`,
 * `0.0.0.0`, `::` and `::ffff:7f00:1` count too. Inside a Docker container
 * that is the container, not the printer and not the computer that runs
 * Docker.
 */
export function isLoopbackHost(host: string): boolean {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost")) return true;
  // The URL parser reads the short and numeric spellings of an IPv4 address
  // (127.1, 0x7f.1, 2130706433) as the system's resolver does.
  let parsed: string;
  try {
    parsed = new URL(`http://${name.includes(":") ? `[${name}]` : name}`)
      .hostname;
  } catch {
    return false;
  }
  const bare = parsed.replace(/^\[(.*)\]$/, "$1");
  const family = net.isIP(bare);
  if (family === 0) return false;
  return SELF.check(bare, family === 6 ? "ipv6" : "ipv4");
}

const loopbackAdvice = (host: string): string =>
  `${host} is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address`;

function describeCode(code: string | undefined, host: string): string {
  switch (code) {
    case "ECONNREFUSED":
      return isLoopbackHost(host)
        ? `refused the connection. ${loopbackAdvice(host)}`
        : "refused the connection; check the port (a Zebra listens on 9100) and that the address is the printer's";
    case "ETIMEDOUT":
      return didNotAnswer(host);
    case "EHOSTUNREACH":
    case "ENETUNREACH":
    case "EHOSTDOWN":
      return "could not be reached; check the address and the network";
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "could not be found; check the host name";
    case "ECONNRESET":
    case "EPIPE":
      return "dropped the connection";
    case "EACCES":
    case "EPERM":
      return "could not be connected to; this machine did not allow the connection (a firewall?)";
    case "EADDRNOTAVAIL":
    case "ENETDOWN":
      return "could not be reached; check the address and the network";
    default:
      return "could not be used";
  }
}

const didNotAnswer = (host: string): string =>
  isLoopbackHost(host)
    ? `did not answer. ${loopbackAdvice(host)}`
    : "did not answer";

/**
 * An UnavailableError that says the connection itself failed: nothing
 * answered, the port refused, or the address or name did not lead anywhere. The
 * printer was never reached, so a second try straight away would fail the same
 * way. An error from after the connection opened is a plain UnavailableError.
 * Test for it with isPrinterUnreachable, never by matching the message.
 */
export class PrinterUnreachableError extends UnavailableError {}

export const isPrinterUnreachable = (
  error: unknown,
): error is PrinterUnreachableError => error instanceof PrinterUnreachableError;

function unavailable(
  address: PrinterAddress,
  message: string,
  cause?: unknown,
  ErrorClass: typeof UnavailableError = UnavailableError,
): UnavailableError {
  return new ErrorClass(`Printer at ${addressText(address)} ${message}`, {
    details: { host: address.host, port: address.port },
    cause,
  });
}

function fromSocketError(
  address: PrinterAddress,
  error: unknown,
): UnavailableError {
  if (error instanceof UnavailableError) return error;
  const code = (error as { code?: string } | null)?.code;
  return unavailable(address, describeCode(code, address.host), error);
}

/**
 * How telling an error code is, when a name with several addresses failed on
 * all of them: the lower, the more it says. A refusal means something is there
 * and said no; a timeout means nothing answered; "network unreachable" is often
 * only the IPv6 address of a machine that has no IPv6.
 */
const TELLING: readonly string[] = [
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ECONNRESET",
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EACCES",
  "EPERM",
  "EADDRNOTAVAIL",
  "ENETDOWN",
  "ENETUNREACH",
];

const codeOf = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
};

/** The error to describe: the most telling one inside an AggregateError, else the error itself. */
function mostTelling(error: unknown): unknown {
  if (!(error instanceof AggregateError) || error.errors.length === 0) {
    return error;
  }
  const rank = (candidate: unknown): number => {
    const index = TELLING.indexOf(codeOf(candidate) ?? "");
    return index === -1 ? TELLING.length : index;
  };
  return error.errors.reduce((best, next) =>
    rank(next) < rank(best) ? next : best,
  );
}

/**
 * The error for a socket that failed while connecting. Whatever the cause, the
 * connection did not open, so it is always a PrinterUnreachableError: a second
 * try straight away would fail the same way.
 */
function fromConnectError(
  address: PrinterAddress,
  error: unknown,
): UnavailableError {
  if (error instanceof UnavailableError) return error;
  const telling = mostTelling(error);
  return unavailable(
    address,
    describeCode(codeOf(telling) ?? codeOf(error), address.host),
    telling,
    PrinterUnreachableError,
  );
}

// --- The per-printer lock ------------------------------------------------------

const globalForLocks = globalThis as typeof globalThis & {
  __bindexPrinterLocks?: Map<string, Promise<unknown>>;
};
globalForLocks.__bindexPrinterLocks ??= new Map();
const chains: Map<
  string,
  Promise<unknown>
> = globalForLocks.__bindexPrinterLocks;

const lockKey = (address: PrinterAddress): string =>
  `${address.host.toLowerCase()}:${address.port}`;

/**
 * Runs `fn` when every earlier call for the same host and port has finished,
 * whether it succeeded or not. `send` and `query` take this lock themselves;
 * do not call them from inside `fn`.
 */
export function withPrinterLock<T>(
  address: PrinterAddress,
  fn: () => Promise<T>,
): Promise<T> {
  const key = lockKey(address);
  const previous = chains.get(key) ?? Promise.resolve();
  const run = previous.then(fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, tail);
  void tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return run;
}

// --- Sockets -------------------------------------------------------------------

/**
 * Destroys the socket and resolves once it has fully closed ('close' follows
 * destroy()), so the per-printer lock is not released while the connection is
 * still going away and the next job cannot open beside it.
 */
function closeSocket(socket: net.Socket): Promise<void> {
  return new Promise((resolve) => {
    if (socket.closed) {
      resolve();
      return;
    }
    socket.once("close", () => resolve());
    socket.destroy();
  });
}

function connect(
  address: PrinterAddress,
  limits: ZebraTimeouts,
): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({
      host: address.host,
      port: address.port,
    });
    socket.setNoDelay(true);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(
        unavailable(
          address,
          didNotAnswer(address.host),
          undefined,
          PrinterUnreachableError,
        ),
      );
    }, limits.connectMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.removeListener("error", onError);
      // Errors after this are handled by the caller; never leave one unhandled.
      socket.on("error", () => {});
      resolve(socket);
    });
    const onError = (error: Error) => {
      clearTimeout(timer);
      socket.destroy();
      reject(fromConnectError(address, error));
    };
    socket.once("error", onError);
  });
}

/**
 * Writes `zpl` to the printer and closes. Resolves once every byte has been
 * handed to the network and the printer has not reset the connection during
 * the linger time after it. It does not mean the label printed.
 *
 * What it does, in order:
 *
 * 1. After connecting it waits a short settle time (`settleMs`) before the
 *    first byte. A connection that the other side closes or resets in that
 *    time has taken nothing: something else holds the port, or a print server
 *    dropped it while busy. That fails with "closed the connection before
 *    taking the label".
 * 2. Then it writes the job together with its own close (`end(data)`) and
 *    watches the linger time (`lingerMs`) for a reset. A reset or a drop
 *    before the bytes are out fails the send.
 * 3. A close by the printer after the bytes were handed over counts as SENT.
 *    A printer that closes its end after taking a label must never be
 *    reported as a failure: a retry would print the label a second time.
 *
 * The settle check is best effort. It catches what has been delivered by the
 * time the settle time is up, and the write is deferred one turn of the event
 * loop so that a close which is already waiting is delivered first. A busy
 * process, or a printer that closes later than the settle time, can still
 * slip through; the job is then counted as sent.
 */
export function send(
  address: PrinterAddress,
  zpl: string | Buffer,
  options?: ZebraCallOptions,
): Promise<void> {
  const limits = effective(options);
  return withPrinterLock(address, async () => {
    const socket = await connect(address, limits);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let settleTimer: NodeJS.Timeout | undefined;
      let lingerTimer: NodeJS.Timeout | undefined;
      let sendTimer: NodeJS.Timeout | undefined;
      const settle = (error?: UnavailableError) => {
        if (settled) return;
        settled = true;
        clearTimeout(settleTimer);
        clearTimeout(sendTimer);
        clearTimeout(lingerTimer);
        void closeSocket(socket).then(() => {
          if (error) reject(error);
          else resolve();
        });
      };
      sendTimer = setTimeout(
        () => settle(unavailable(address, "did not take the job in time")),
        limits.sendMs,
      );
      // What has happened to the job so far decides what a close means.
      //
      // - Nothing written yet: the other side accepted the connection and
      //   closed it again. It took nothing, so the label is not sent.
      // - Written but not yet out: the connection dropped mid-job.
      // - All bytes out: the job is the printer's. Whoever closes first, it
      //   counts as sent, as it always has. A printer that closes its end
      //   after taking a label must never be reported as a failure: a retry
      //   would print the label a second time.
      let written = false;
      let flushed = false;
      // Set by "end" and "close", so the write can see a close that came first.
      let ended = false;
      const closedBeforeTheJob = () =>
        settle(
          unavailable(address, "closed the connection before taking the label"),
        );
      socket.on("error", (error) => settle(fromSocketError(address, error)));
      socket.on("end", () => {
        ended = true;
        if (!written) closedBeforeTheJob();
      });
      socket.on("close", () => {
        ended = true;
        if (flushed) settle();
        else if (!written) closedBeforeTheJob();
        else
          settle(
            unavailable(
              address,
              "dropped the connection while the job was being sent",
            ),
          );
      });
      settleTimer = setTimeout(() => {
        if (settled) return;
        // Not written from here. When the event loop was busy across the
        // settle time, this timer runs before a close that is already waiting
        // is delivered (timers come before I/O). The check phase comes after
        // the I/O phase, so a close that is waiting has been delivered by the
        // time the immediate runs.
        setImmediate(() => {
          if (settled) return;
          if (
            ended ||
            socket.destroyed ||
            socket.readableEnded ||
            !socket.writable
          ) {
            closedBeforeTheJob();
            return;
          }
          written = true;
          socket.end(
            typeof zpl === "string" ? Buffer.from(zpl, "utf8") : zpl,
            () => {
              flushed = true;
              clearTimeout(sendTimer);
              lingerTimer = setTimeout(() => settle(), limits.lingerMs);
            },
          );
        });
      }, limits.settleMs);
    });
  });
}

export interface QueryResult {
  /** What came back, with the STX and ETX framing still in it. */
  text: string;
  /** The expected number of ETX bytes arrived. */
  complete: boolean;
  /** Nothing at all came back. A printer in some fault states does this to ~HS. */
  silent: boolean;
}

/**
 * Sends `command` and reads the reply until `expectedEtx` ETX bytes have
 * arrived, or nothing has arrived for the idle time, or the hard limit passes.
 * A printer that says nothing yields `silent: true` rather than an error,
 * because for ~HS silence means a fault. Use `expectedEtx: 0` for a reply that
 * has no framing (it then ends on the idle time).
 */
export function query(
  address: PrinterAddress,
  command: string,
  options: ZebraCallOptions & { expectedEtx?: number } = {},
): Promise<QueryResult> {
  const limits = effective(options);
  const expectedEtx = options.expectedEtx ?? 1;
  return withPrinterLock(address, async () => {
    const socket = await connect(address, limits);
    return new Promise<QueryResult>((resolve, reject) => {
      let settled = false;
      const chunks: Buffer[] = [];
      let etx = 0;
      const text = () => Buffer.concat(chunks).toString("latin1");
      const finish = (error?: UnavailableError) => {
        if (settled) return;
        settled = true;
        clearTimeout(idleTimer);
        clearTimeout(hardTimer);
        const received = text();
        const result: QueryResult = {
          text: received,
          complete: expectedEtx > 0 && etx >= expectedEtx,
          silent: received === "",
        };
        void closeSocket(socket).then(() => {
          if (error) reject(error);
          else resolve(result);
        });
      };
      let idleTimer: NodeJS.Timeout | undefined;
      let hardTimer: NodeJS.Timeout | undefined;
      socket.on("error", (error) => finish(fromSocketError(address, error)));
      socket.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        for (const byte of chunk) if (byte === 0x03) etx += 1;
        if (expectedEtx > 0 && etx >= expectedEtx) {
          finish();
          return;
        }
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => finish(), limits.idleMs);
      });
      socket.on("close", () => {
        if (chunks.length === 0) {
          finish(
            unavailable(address, "closed the connection without answering"),
          );
        } else {
          finish();
        }
      });
      idleTimer = setTimeout(() => finish(), limits.idleMs);
      hardTimer = setTimeout(() => finish(), limits.hardMs);
      socket.write(command, (error) => {
        if (error) finish(fromSocketError(address, error));
      });
    });
  });
}
