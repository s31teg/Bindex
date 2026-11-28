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
}

export const DEFAULT_TIMEOUTS: Readonly<ZebraTimeouts> = {
  connectMs: 3000,
  idleMs: 1500,
  hardMs: 4000,
  sendMs: 10_000,
  lingerMs: 100,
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
 * Whether `host` is this machine itself: "localhost", an IPv4 address in
 * 127.0.0.0/8, or the IPv6 loopback address. Inside a Docker container that is
 * the container, not the printer and not the computer that runs Docker.
 */
export function isLoopbackHost(host: string): boolean {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost")) return true;
  if (net.isIPv4(name)) return name.startsWith("127.");
  if (net.isIPv6(name)) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(name)?.[1];
    if (mapped) return mapped.startsWith("127.");
    return /^(0{1,4}:){7}0{0,3}1$/.test(name) || name === "::1";
  }
  return false;
}

const loopbackAdvice = (host: string): string =>
  `${host} is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address (for example 192.168.1.50)`;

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

/** Socket error codes that mean the connection could not be made. */
const UNREACHABLE_CODES: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EHOSTDOWN",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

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

/** The error for a socket that failed while connecting. */
function fromConnectError(
  address: PrinterAddress,
  error: unknown,
): UnavailableError {
  const code = (error as { code?: string } | null)?.code;
  if (code === undefined || !UNREACHABLE_CODES.has(code)) {
    return fromSocketError(address, error);
  }
  return unavailable(
    address,
    describeCode(code, address.host),
    error,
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
 * handed to the network and the printer has not reset the connection in the
 * moment after. It does not mean the label printed.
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
      let lingerTimer: NodeJS.Timeout | undefined;
      let sendTimer: NodeJS.Timeout | undefined;
      const settle = (error?: UnavailableError) => {
        if (settled) return;
        settled = true;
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
      let flushed = false;
      socket.on("error", (error) => settle(fromSocketError(address, error)));
      socket.on("close", () => {
        if (flushed) settle();
        else
          settle(
            unavailable(
              address,
              "dropped the connection while the job was being sent",
            ),
          );
      });
      socket.end(
        typeof zpl === "string" ? Buffer.from(zpl, "utf8") : zpl,
        () => {
          flushed = true;
          clearTimeout(sendTimer);
          lingerTimer = setTimeout(() => settle(), limits.lingerMs);
        },
      );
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
