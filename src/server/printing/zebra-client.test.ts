import net from "node:net";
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
      `Printer at 127.0.0.1:${printer.port} refused the connection. 127.0.0.1 is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address (for example 192.168.1.50)`,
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
        "Printer at 127.0.0.1:9100 did not answer. 127.0.0.1 is this machine itself. When Bindex runs in Docker that is the Bindex container, not the printer or your computer. Enter the printer's own network address (for example 192.168.1.50)",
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
