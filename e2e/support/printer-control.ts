import type { FakeMode } from "../../test/helpers/fake-zebra";
import { e2eEnv } from "./env";

/**
 * The fake Zebra printer lives in the global-setup process (so it survives a
 * worker restart); specs reach it through this small HTTP control interface.
 */

export type PrinterSnapshot = {
  host: string;
  port: number;
  mode: FakeMode;
  /** Every ^XA ... ^XZ block that prints a label, oldest first. */
  labels: string[];
  /** Stored files: "E:BXP1A.ZPL" to the ZPL that stored it. */
  files: Record<string, string>;
  /** Connections made to the printer so far. */
  connections: number;
};

async function call(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${e2eEnv("E2E_PRINTER_CONTROL")}${path}`, init);
  if (!response.ok) {
    throw new Error(`printer control ${path} answered ${response.status}`);
  }
  return response;
}

export const fakePrinter = {
  async snapshot(): Promise<PrinterSnapshot> {
    return (await call("/state")).json();
  },
  /** Forget the recorded jobs (stored files are kept). */
  async clearJobs(): Promise<void> {
    await call("/clear", { method: "POST" });
  },
  /** "refuse" stops listening (connection refused); "online" listens again. */
  async setMode(mode: FakeMode): Promise<void> {
    await call("/mode", {
      method: "POST",
      body: JSON.stringify({ mode }),
      headers: { "content-type": "application/json" },
    });
  },
};
