import net from "node:net";
import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnavailableError } from "@/server/errors";
import {
  type FakeZebra,
  startFakeZebra,
} from "../../../test/helpers/fake-zebra";
import {
  DEFAULT_TIMEOUTS,
  isLoopbackHost,
  isPrinterUnreachable,
  type PrinterAddress,
  parseHostIdentification,
  parseHostStatus,
  query,
  send,
  setZebraTimeouts,
  withPrinterLock,
} from "./zebra-client";

const fakes: FakeZebra[] = [];
async function fake(options?: Parameters<typeof startFakeZebra>[0]) {
  const printer = await startFakeZebra(options);
  fakes.push(printer);
  return printer;
}
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((printer) => printer.close()));
});

const at = (printer: FakeZebra): PrinterAddress => ({
  host: printer.host,
  port: printer.port,
});

const quick = {
  timeouts: {
    connectMs: 500,
    idleMs: 200,
    hardMs: 600,
    sendMs: 400,
    lingerMs: 50,
  },
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

describe("defaults", () => {
  it("match the brief: 3 s connect, 1.5 s idle, 4 s hard limit", () => {
    expect(DEFAULT_TIMEOUTS.connectMs).toBe(3000);
    expect(DEFAULT_TIMEOUTS.idleMs).toBe(1500);
    expect(DEFAULT_TIMEOUTS.hardMs).toBe(4000);
  });

  it("setZebraTimeouts changes them and the returned function restores them", async () => {
    const restore = setZebraTimeouts({ idleMs: 50 });
    const printer = await fake({ state: { silent: ["~HI"] } });
    const started = Date.now();
    const result = await query(at(printer), "~HI");
    restore();
    expect(result.silent).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("send", () => {
  it("delivers the bytes exactly and records one job", async () => {
    const printer = await fake();
    await send(at(printer), "^XA^FDhello^FS^XZ\n", quick);
    expect(printer.jobs).toHaveLength(1);
    expect(printer.jobs[0]?.data).toBe("^XA^FDhello^FS^XZ\n");
  });

  it("refused connection: UnavailableError naming the address", async () => {
    const printer = await fake({ mode: "refuse" });
    const error = await rejection(send(at(printer), "^XA^XZ", quick));
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toContain(
      `Printer at 127.0.0.1:${printer.port} refused the connection`,
    );
    expect((error as UnavailableError).details).toEqual({
      host: "127.0.0.1",
      port: printer.port,
    });
  });

  it("an unreachable printer is an UnavailableError naming the address", async () => {
    const error = await rejection(
      send({ host: "192.0.2.10", port: 9100 }, "^XA^XZ", {
        timeouts: { ...quick.timeouts, connectMs: 250 },
      }),
    );
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toContain("Printer at 192.0.2.10:9100");
  });

  it("a printer that stops reading fails the send instead of hanging", async () => {
    const printer = await fake({ mode: "slow-reader" });
    const started = Date.now();
    const error = await rejection(
      send(at(printer), "A".repeat(32 * 1024 * 1024), quick),
    );
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toBe(
      `Printer at 127.0.0.1:${printer.port} did not take the job in time`,
    );
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("a connection dropped mid-write fails the send", async () => {
    const printer = await fake({ mode: "drop-mid-write" });
    const error = await rejection(
      send(at(printer), "A".repeat(16 * 1024 * 1024), quick),
    );
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toMatch(
      new RegExp(
        `^Printer at 127\\.0\\.0\\.1:${printer.port} dropped the connection`,
      ),
    );
  });

  it("a printer that resets right after a small job is caught in the linger window", async () => {
    const printer = await fake({ mode: "drop-mid-write" });
    const error = await rejection(
      send(at(printer), "^XA^XZ\n", {
        timeouts: { ...quick.timeouts, lingerMs: 300 },
      }),
    );
    expect(error).toBeInstanceOf(UnavailableError);
  });
});

describe("query", () => {
  it("reads a ~HI reply to its ETX", async () => {
    const printer = await fake();
    const result = await query(at(printer), "~HI", quick);
    expect(result).toMatchObject({ complete: true, silent: false });
    expect(parseHostIdentification(result.text)).toMatchObject({
      model: "ZD420-203dpi",
      dpmm: 8,
    });
  });

  it("waits for all three ETX of a ~HS reply", async () => {
    const printer = await fake();
    const result = await query(at(printer), "~HS", {
      ...quick,
      expectedEtx: 3,
    });
    expect(result.complete).toBe(true);
    expect(parseHostStatus(result.text)?.paperOut).toBe(false);
  });

  it("returns what it has after the idle time when fewer ETX arrive than expected", async () => {
    const printer = await fake();
    const started = Date.now();
    const result = await query(at(printer), "~HI", {
      ...quick,
      expectedEtx: 3,
    });
    expect(result.complete).toBe(false);
    expect(result.silent).toBe(false);
    expect(result.text).toContain("ZD420");
    expect(Date.now() - started).toBeGreaterThanOrEqual(150);
  });

  it("silence is reported as silent, not as an error", async () => {
    const printer = await fake({ mode: "silent-on-status" });
    const result = await query(at(printer), "~HS", {
      ...quick,
      expectedEtx: 3,
    });
    expect(result).toEqual({ text: "", complete: false, silent: true });
  });

  it("a reply slower than the idle time counts as silence", async () => {
    const printer = await fake({ state: { replyDelayMs: 600 } });
    const result = await query(at(printer), "~HI", quick);
    expect(result.silent).toBe(true);
  });

  it("stops at the hard limit", async () => {
    const printer = await fake({ state: { replyDelayMs: 1000 } });
    const started = Date.now();
    const result = await query(at(printer), "~HI", {
      timeouts: { ...quick.timeouts, idleMs: 5000, hardMs: 200 },
    });
    expect(result.silent).toBe(true);
    expect(Date.now() - started).toBeLessThan(900);
  });

  it("refused connection is an UnavailableError", async () => {
    const printer = await fake({ mode: "refuse" });
    const error = await rejection(query(at(printer), "~HI", quick));
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toContain(`127.0.0.1:${printer.port}`);
  });

  it("a connection reset before any reply is an UnavailableError", async () => {
    const printer = await fake({ mode: "drop-mid-write" });
    const error = await rejection(query(at(printer), "~HI", quick));
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toContain(`127.0.0.1:${printer.port}`);
  });
});

describe("the per-printer lock", () => {
  it("two concurrent batches never interleave: one connection finishes before the next opens", async () => {
    const printer = await fake();
    const a = `^XA${"A".repeat(500_000)}^XZ\n`;
    const b = `^XA${"B".repeat(500_000)}^XZ\n`;
    await Promise.all([
      send(at(printer), a, quick),
      send(at(printer), b, quick),
    ]);
    expect(printer.jobs).toHaveLength(2);
    const [first, second] = printer.jobs;
    expect([first?.data, second?.data].sort()).toEqual([a, b].sort());
    expect(first?.closedSeq).not.toBeNull();
    expect(first?.closedSeq ?? 0).toBeLessThan(second?.openedSeq ?? 0);
  });

  it("queries queue behind each other too", async () => {
    const printer = await fake({ state: { replyDelayMs: 80 } });
    // Client-side ordering: the printer's own view of a close can lag the
    // next accept by a tick, but a call that has resolved is always older than
    // the connection that follows it.
    const finishedAt: number[] = [];
    const note = () => {
      finishedAt.push(performance.now());
    };
    await Promise.all([
      query(at(printer), "~HI", quick).then(note),
      query(at(printer), "~HI", quick).then(note),
      send(at(printer), "^XA^XZ\n", quick).then(note),
    ]);
    expect(printer.jobs).toHaveLength(3);
    for (let index = 1; index < printer.jobs.length; index++) {
      const earlier = printer.jobs[index - 1];
      const later = printer.jobs[index];
      expect(later?.openedAt ?? 0).toBeGreaterThanOrEqual(
        finishedAt[index - 1] ?? Number.POSITIVE_INFINITY,
      );
      // And as the printer saw it, with a few ms of grace for the close.
      expect(earlier?.closedSeq ?? Number.POSITIVE_INFINITY).toBeLessThan(
        later?.openedSeq ?? 0,
      );
    }
  });

  it("send and query resolve only once their socket has fully closed", async () => {
    // The lock is released when the call settles, so the socket must be gone
    // by then, not merely being destroyed.
    const printer = await fake();
    const sockets: net.Socket[] = [];
    const original = net.createConnection;
    const spy = vi.spyOn(net, "createConnection").mockImplementation(((
      ...args: Parameters<typeof original>
    ) => {
      const socket = original(...args);
      sockets.push(socket);
      return socket;
    }) as typeof original);
    try {
      await query(at(printer), "~HI", quick);
      await send(at(printer), "^XA^XZ\n", quick);
    } finally {
      spy.mockRestore();
    }
    expect(sockets).toHaveLength(2);
    expect(sockets.map((socket) => socket.closed)).toEqual([true, true]);
  });

  it("different printers do not wait for each other", async () => {
    const slow = await fake({ state: { replyDelayMs: 300 } });
    const fast = await fake();
    const order: string[] = [];
    await Promise.all([
      query(at(slow), "~HI", quick).then(() => order.push("slow")),
      query(at(fast), "~HI", quick).then(() => order.push("fast")),
    ]);
    expect(order).toEqual(["fast", "slow"]);
  });

  it("a failed job does not block the ones behind it", async () => {
    const printer = await fake();
    const calls: string[] = [];
    const first = withPrinterLock(at(printer), async () => {
      calls.push("first");
      throw new Error("boom");
    });
    const second = withPrinterLock(at(printer), async () => {
      calls.push("second");
      return 2;
    });
    await expect(first).rejects.toThrow("boom");
    await expect(second).resolves.toBe(2);
    expect(calls).toEqual(["first", "second"]);
  });
});

/** A connection that never completes, as when nobody answers at the address. */
function silentConnection() {
  return vi
    .spyOn(net, "createConnection")
    .mockImplementation(
      ((..._args: unknown[]) =>
        new net.Socket()) as unknown as typeof net.createConnection,
    );
}

describe("loopback addresses", () => {
  it.each([
    ["127.0.0.1", true],
    ["127.0.1.1", true],
    ["localhost", true],
    ["LocalHost", true],
    ["localhost.", true],
    ["::1", true],
    ["[::1]", true],
    ["0:0:0:0:0:0:0:1", true],
    ["::ffff:127.0.0.1", true],
    // Spelt another way, but the same machine.
    ["0.0.0.0", true],
    ["::", true],
    ["[::]", true],
    ["::ffff:7f00:1", true],
    ["::ffff:0:0", true],
    ["127.1", true],
    ["0x7f.1", true],
    ["2130706433", true],
    ["[0:0:0:0:0:0:0:1]", true],
    ["::ffff:c000:20a", false],
    ["0.0.0.1", false],
    ["192.0.2.10", false],
    ["128.0.0.1", false],
    ["printer.example", false],
    ["localhost.example", false],
    ["::2", false],
    ["2001:db8::1", false],
  ])("isLoopbackHost(%s) is %s", (host, expected) => {
    expect(isLoopbackHost(host)).toBe(expected);
  });

  it("a refused connection to 127.0.0.1 says what the address is", async () => {
    const printer = await fake({ mode: "refuse" });
    const error = (await rejection(
      send(at(printer), "^XA^XZ", quick),
    )) as UnavailableError;
    expect(error.message).toBe(
      `Printer at 127.0.0.1:${printer.port} refused the connection. 127.0.0.1 is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address`,
    );
    expect(error.message).not.toContain("switched on");
  });

  it("a refused connection to localhost says the same, naming localhost", async () => {
    const printer = await fake({ mode: "refuse" });
    const error = (await rejection(
      query({ host: "localhost", port: printer.port }, "~HI", quick),
    )) as UnavailableError;
    expect(error.message).toContain(
      `Printer at localhost:${printer.port} refused the connection. localhost is this machine itself.`,
    );
    expect(error.message).toContain("Bindex container");
  });

  it("a refused connection to ::1 says the same, in brackets", async () => {
    // A machine without an IPv6 loopback reports another code, so the refusal
    // is simulated.
    const spy = vi.spyOn(net, "createConnection").mockImplementation((() => {
      const socket = new net.Socket();
      setImmediate(() =>
        socket.emit(
          "error",
          Object.assign(new Error("connect ECONNREFUSED ::1:9100"), {
            code: "ECONNREFUSED",
          }),
        ),
      );
      return socket;
    }) as unknown as typeof net.createConnection);
    try {
      const error = (await rejection(
        send({ host: "::1", port: 9100 }, "^XA^XZ", quick),
      )) as UnavailableError;
      expect(error.message).toContain(
        "Printer at [::1]:9100 refused the connection. ::1 is this machine itself.",
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("a loopback address that does not answer says the same", async () => {
    const spy = silentConnection();
    try {
      const error = (await rejection(
        send({ host: "127.0.0.1", port: 9100 }, "^XA^XZ", {
          timeouts: { ...quick.timeouts, connectMs: 60 },
        }),
      )) as UnavailableError;
      expect(error.message).toBe(
        "Printer at 127.0.0.1:9100 did not answer. 127.0.0.1 is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address",
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("other addresses keep the plain messages", async () => {
    const spy = silentConnection();
    try {
      const error = (await rejection(
        send({ host: "192.0.2.10", port: 9100 }, "^XA^XZ", {
          timeouts: { ...quick.timeouts, connectMs: 60 },
        }),
      )) as UnavailableError;
      expect(error.message).toBe("Printer at 192.0.2.10:9100 did not answer");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("the advice for this machine's own address", () => {
  it("gives no example address, and says to enter the printer's own network address", () => {
    const spy = vi.spyOn(net, "createConnection").mockImplementation((() => {
      const socket = new net.Socket();
      setImmediate(() =>
        socket.emit(
          "error",
          Object.assign(new Error("connect ECONNREFUSED"), {
            code: "ECONNREFUSED",
          }),
        ),
      );
      return socket;
    }) as unknown as typeof net.createConnection);
    return (async () => {
      try {
        for (const host of ["0.0.0.0", "::", "::ffff:7f00:1", "127.1"]) {
          const error = (await rejection(
            send({ host, port: 9100 }, "^XA^XZ", quick),
          )) as UnavailableError;
          expect(error.message, host).toContain(
            `${host} is this machine itself.`,
          );
          expect(error.message, host).toContain(
            "Enter the printer's own network address",
          );
          expect(error.message, host).not.toMatch(/\d+\.\d+\.\d+\.\d+\)/);
        }
      } finally {
        spy.mockRestore();
      }
    })();
  });
});

/** Makes the next connections fail with `error`, before they open. */
function failConnecting(error: Error) {
  return vi.spyOn(net, "createConnection").mockImplementation((() => {
    const socket = new net.Socket();
    setImmediate(() => socket.emit("error", error));
    return socket;
  }) as unknown as typeof net.createConnection);
}

const withCode = (code: string, message = `connect ${code}`) =>
  Object.assign(new Error(message), { code });

describe("every failure before the connection opens is a connection failure", () => {
  it.each([
    ["ECONNRESET", "dropped the connection"],
    [
      "EADDRNOTAVAIL",
      "could not be reached; check the address and the network",
    ],
    ["ENETDOWN", "could not be reached; check the address and the network"],
    ["EPERM", "did not allow the connection"],
    ["EACCES", "did not allow the connection"],
    ["EWHATEVER", "could not be used"],
  ])("%s while connecting is unreachable, for send and query", async (code, words) => {
    const spy = failConnecting(withCode(code));
    try {
      const address = { host: "192.0.2.10", port: 9100 };
      for (const call of [
        send(address, "^XA^XZ", quick),
        query(address, "~HI", quick),
      ]) {
        const error = await rejection(call);
        expect(isPrinterUnreachable(error)).toBe(true);
        expect((error as Error).message).toContain(
          "Printer at 192.0.2.10:9100",
        );
        expect((error as Error).message).toContain(words);
      }
      // One attempt each, never a second connection.
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("an AggregateError for a name with several addresses takes the most telling error", async () => {
    const aggregate = new AggregateError(
      [
        withCode("ENETUNREACH", "connect ENETUNREACH 2001:db8::10:9100"),
        withCode("ECONNREFUSED", "connect ECONNREFUSED 192.0.2.10:9100"),
        withCode("EHOSTUNREACH", "connect EHOSTUNREACH 192.0.2.11:9100"),
      ],
      "connect failed",
    );
    const spy = failConnecting(aggregate);
    try {
      const error = await rejection(
        send({ host: "printer.example", port: 9100 }, "^XA^XZ", quick),
      );
      expect(isPrinterUnreachable(error)).toBe(true);
      expect((error as Error).message).toBe(
        "Printer at printer.example:9100 refused the connection; check the port (a Zebra listens on 9100) and that the address is the printer's",
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("an AggregateError of unreachable networks says so, and one with no errors still fails the connection", async () => {
    const spy = failConnecting(
      new AggregateError(
        [withCode("ENETUNREACH"), withCode("EHOSTUNREACH")],
        "connect failed",
      ),
    );
    try {
      const error = await rejection(
        send({ host: "printer.example", port: 9100 }, "^XA^XZ", quick),
      );
      expect(isPrinterUnreachable(error)).toBe(true);
      expect((error as Error).message).toContain("could not be reached");
    } finally {
      spy.mockRestore();
    }
    const empty = failConnecting(new AggregateError([], "connect failed"));
    try {
      const error = await rejection(
        send({ host: "printer.example", port: 9100 }, "^XA^XZ", quick),
      );
      expect(isPrinterUnreachable(error)).toBe(true);
    } finally {
      empty.mockRestore();
    }
  });
});

describe("a printer that accepts the connection and closes it", () => {
  /** A stand-in for a wrong address that holds port 9100, or a busy print server. */
  function standIn(onConnection: (socket: net.Socket) => void) {
    return new Promise<{
      port: number;
      connections: number;
      close: () => void;
    }>((resolve) => {
      const state = { port: 0, connections: 0, close: () => {} };
      const server = net.createServer((socket) => {
        state.connections += 1;
        socket.on("error", () => {});
        onConnection(socket);
      });
      server.listen(0, "127.0.0.1", () => {
        state.port = (server.address() as net.AddressInfo).port;
        state.close = () => server.close();
        resolve(state);
      });
    });
  }

  const closedMessage = (port: number) =>
    `Printer at 127.0.0.1:${port} closed the connection before taking the label`;

  it("a printer that reads the label and then closes first has taken it: no failure, so no second copy on a retry", async () => {
    const received: Buffer[] = [];
    const server = await standIn((socket) => {
      socket.on("data", (chunk) => {
        received.push(chunk);
        socket.end();
      });
    });
    try {
      await send(
        { host: "127.0.0.1", port: server.port },
        "^XA^FDhello^FS^XZ\n",
        quick,
      );
      expect(Buffer.concat(received).toString()).toBe("^XA^FDhello^FS^XZ\n");
      expect(server.connections).toBe(1);
    } finally {
      server.close();
    }
  });

  it.each([
    ["closes at once, without reading", (socket: net.Socket) => socket.end()],
    ["resets at once", (socket: net.Socket) => socket.resetAndDestroy()],
  ])("%s: the send fails, and it is not a send", async (name, behave) => {
    const server = await standIn(behave);
    try {
      const error = await rejection(
        send({ host: "127.0.0.1", port: server.port }, "^XA^XZ\n", quick),
      );
      expect(error).toBeInstanceOf(UnavailableError);
      // A connection that opened and was then closed is not "unreachable". A
      // reset can also land before the connection counts as open (it does on
      // Linux, not on macOS), and then it is a failed connection: either is a
      // failed send, so only the close is held to one answer.
      if (name !== "resets at once") {
        expect(isPrinterUnreachable(error), name).toBe(false);
      }
      expect((error as Error).message).toMatch(
        name === "resets at once"
          ? /dropped the connection/
          : new RegExp(`^${closedMessage(server.port)}$`),
      );
      expect(server.connections).toBe(1);
    } finally {
      server.close();
    }
  });

  it("a printer that holds the connection open until we close it takes the label", async () => {
    const received: Buffer[] = [];
    const server = await standIn((socket) => {
      socket.on("data", (chunk) => received.push(chunk));
      socket.on("end", () => socket.end());
    });
    try {
      await send(
        { host: "127.0.0.1", port: server.port },
        "^XA^FDhello^FS^XZ\n",
        quick,
      );
      expect(Buffer.concat(received).toString()).toBe("^XA^FDhello^FS^XZ\n");
    } finally {
      server.close();
    }
  });
});

describe("a busy event loop across the settle time", () => {
  /**
   * A printer stand-in that runs in its own thread, so it can close a
   * connection while this thread is busy. It closes each connection 5 ms after
   * accepting it.
   */
  async function printerThatClosesLater() {
    const worker = new Worker(
      `
      const net = require("node:net");
      const { parentPort } = require("node:worker_threads");
      const server = net.createServer((socket) => {
        socket.on("error", () => {});
        socket.on("data", () => parentPort.postMessage("data"));
        setTimeout(() => socket.end(), 5);
      });
      server.listen(0, "127.0.0.1", () =>
        parentPort.postMessage(server.address().port));
      `,
      { eval: true },
    );
    const port = await new Promise<number>((resolve) => {
      worker.once("message", (message) => resolve(message as number));
    });
    return { worker, port };
  }

  it("fails the send when the printer closed while the loop was blocked: the write waits for the close that is already waiting", async () => {
    const { worker, port } = await printerThatClosesLater();
    const SETTLE = 37;
    const real = globalThis.setTimeout;
    // The moment the settle timer is set, this thread is busy for 100 ms: the
    // timer is due when the loop is free again, with the close still unread.
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      handler: () => void,
      ms?: number,
      ...rest: []
    ) => {
      const timer = real(handler, ms, ...rest);
      if (ms === SETTLE) {
        const until = Date.now() + 100;
        while (Date.now() < until) {
          // busy
        }
      }
      return timer;
    }) as typeof setTimeout);
    const restore = setZebraTimeouts({ ...quick.timeouts, settleMs: SETTLE });
    try {
      const error = await rejection(
        send({ host: "127.0.0.1", port }, "^XA^FDhello^FS^XZ\n"),
      );
      expect(error).toBeInstanceOf(UnavailableError);
      expect((error as Error).message).toBe(
        `Printer at 127.0.0.1:${port} closed the connection before taking the label`,
      );
    } finally {
      restore();
      spy.mockRestore();
      await worker.terminate();
    }
  });

  it("a printer that stays open through a busy loop still gets the job", async () => {
    const received: Buffer[] = [];
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      socket.on("data", (chunk) => received.push(chunk));
      socket.on("end", () => socket.end());
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const port = (server.address() as net.AddressInfo).port;
    const SETTLE = 37;
    const real = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      handler: () => void,
      ms?: number,
      ...rest: []
    ) => {
      const timer = real(handler, ms, ...rest);
      if (ms === SETTLE) {
        const until = Date.now() + 100;
        while (Date.now() < until) {
          // busy
        }
      }
      return timer;
    }) as typeof setTimeout);
    const restore = setZebraTimeouts({ ...quick.timeouts, settleMs: SETTLE });
    try {
      await send({ host: "127.0.0.1", port }, "^XA^FDhello^FS^XZ\n");
      expect(Buffer.concat(received).toString()).toBe("^XA^FDhello^FS^XZ\n");
    } finally {
      restore();
      spy.mockRestore();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("telling a failed connection from a failed conversation", () => {
  it("a refused connection is unreachable", async () => {
    const printer = await fake({ mode: "refuse" });
    const error = await rejection(send(at(printer), "^XA^XZ", quick));
    expect(isPrinterUnreachable(error)).toBe(true);
    expect(error).toBeInstanceOf(UnavailableError);
  });

  it("a connection that is never answered is unreachable, for send and query", async () => {
    const spy = silentConnection();
    try {
      const fast = { timeouts: { ...quick.timeouts, connectMs: 40 } };
      const address = { host: "192.0.2.10", port: 9100 };
      expect(
        isPrinterUnreachable(await rejection(send(address, "^XA^XZ", fast))),
      ).toBe(true);
      expect(
        isPrinterUnreachable(await rejection(query(address, "~HI", fast))),
      ).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("a host name that does not resolve is unreachable", async () => {
    const error = await rejection(
      send({ host: "no-such-printer.invalid", port: 9100 }, "^XA^XZ", quick),
    );
    expect(isPrinterUnreachable(error)).toBe(true);
  });

  it("failures after the connection opened are not", async () => {
    const dropping = await fake({ mode: "drop-mid-write" });
    expect(
      isPrinterUnreachable(
        await rejection(
          send(at(dropping), "A".repeat(16 * 1024 * 1024), quick),
        ),
      ),
    ).toBe(false);
    const slow = await fake({ mode: "slow-reader" });
    expect(
      isPrinterUnreachable(
        await rejection(send(at(slow), "A".repeat(32 * 1024 * 1024), quick)),
      ),
    ).toBe(false);
  });
});
