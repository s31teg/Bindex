import { describe, expect, it } from "vitest";
import { describeStatus, offlineStatus } from "./status";
import type { ErrorStatus, HostStatus } from "./zebra-parsers";

const hs = (overrides: Partial<HostStatus> = {}): HostStatus => ({
  paperOut: false,
  paused: false,
  headOpen: false,
  ribbonOut: false,
  bufferFull: false,
  overTemperature: false,
  underTemperature: false,
  labelLengthDots: 120,
  formatsInBuffer: 0,
  labelsRemaining: 0,
  thermalTransfer: false,
  continuousMedia: false,
  printMode: 2,
  graphicsStored: 0,
  ...overrides,
});

const hqes = (
  errors: Partial<ErrorStatus["errors"]> = {},
  warnings: Partial<ErrorStatus["warnings"]> = {},
): ErrorStatus => {
  const e = {
    mediaOut: false,
    ribbonOut: false,
    headOpen: false,
    cutterFault: false,
    printheadOverTemperature: false,
    motorOverTemperature: false,
    badPrintheadElement: false,
    printheadDetectError: false,
    invalidFirmwareConfig: false,
    thermistorOpen: false,
    paused: false,
    ...errors,
  };
  const w = {
    needsCalibration: false,
    cleanPrinthead: false,
    replacePrinthead: false,
    paperNearEnd: false,
    ...warnings,
  };
  return {
    hasErrors: Object.values(e).some(Boolean),
    hasWarnings: Object.values(w).some(Boolean),
    errors: e,
    warnings: w,
    raw: { errors: "", warnings: "" },
  };
};

const NOW = new Date("2026-01-02T03:04:05Z");
const describe_ = (
  input: Partial<Parameters<typeof describeStatus>[0]> & {
    hs?: HostStatus | null;
    hqes?: ErrorStatus | null;
  },
) =>
  describeStatus({
    hs: hs(),
    hqes: hqes(),
    silentOnStatus: false,
    dpmm: 8,
    now: NOW,
    ...input,
  });

const codes = (status: ReturnType<typeof describeStatus>) =>
  status.problems.map((problem) => problem.code);

describe("describeStatus", () => {
  it("is ready when nothing is wrong, and converts the measured length", () => {
    const status = describe_({});
    expect(status).toMatchObject({
      reachable: true,
      state: "ready",
      summary: "Ready",
      problems: [],
      warnings: [],
      labelLengthMm: 15,
      silentOnStatus: false,
      checkedAt: "2026-01-02T03:04:05.000Z",
    });
  });

  it("converts the label length with the printer's resolution", () => {
    expect(
      describe_({ hs: hs({ labelLengthDots: 180 }), dpmm: 12 }).labelLengthMm,
    ).toBe(15);
    expect(
      describe_({ hs: hs({ labelLengthDots: 0 }) }).labelLengthMm,
    ).toBeNull();
  });

  it.each([
    ["paper out", { hs: hs({ paperOut: true }) }, "media-out", /Out of labels/],
    ["paused", { hs: hs({ paused: true }) }, "paused", /Paused/],
    ["head open", { hs: hs({ headOpen: true }) }, "head-open", /head is open/],
    [
      "buffer full",
      { hs: hs({ bufferFull: true }) },
      "buffer-full",
      /memory is full/,
    ],
    [
      "over temperature",
      { hs: hs({ overTemperature: true }) },
      "head-hot",
      /too hot/,
    ],
    [
      "under temperature",
      { hs: hs({ underTemperature: true }) },
      "head-cold",
      /too cold/,
    ],
    [
      "media out from ~HQES",
      { hqes: hqes({ mediaOut: true }) },
      "media-out",
      /Out of labels/,
    ],
    [
      "head open from ~HQES",
      { hqes: hqes({ headOpen: true }) },
      "head-open",
      /head is open/,
    ],
    [
      "cutter fault",
      { hqes: hqes({ cutterFault: true }) },
      "cutter-fault",
      /cutter/,
    ],
    [
      "motor over temperature",
      { hqes: hqes({ motorOverTemperature: true }) },
      "motor-hot",
      /motor/,
    ],
    [
      "bad element",
      { hqes: hqes({ badPrintheadElement: true }) },
      "bad-element",
      /element/,
    ],
    ["paused from ~HQES", { hqes: hqes({ paused: true }) }, "paused", /Paused/],
  ] as const)("reports %s", (_name, input, code, message) => {
    const status = describe_(input);
    expect(status.state).toBe("attention");
    expect(codes(status)).toEqual([code]);
    expect(status.summary).toMatch(message);
  });

  it("reports ribbon out only for thermal transfer printing", () => {
    expect(
      codes(describe_({ hs: hs({ ribbonOut: true, thermalTransfer: false }) })),
    ).toEqual([]);
    expect(
      codes(describe_({ hs: hs({ ribbonOut: true, thermalTransfer: true }) })),
    ).toEqual(["ribbon-out"]);
    expect(
      codes(
        describe_({
          hs: hs({ thermalTransfer: false }),
          hqes: hqes({ ribbonOut: true }),
        }),
      ),
    ).toEqual([]);
  });

  it("lists each problem once when ~HS and ~HQES agree", () => {
    const status = describe_({
      hs: hs({ paperOut: true, headOpen: true }),
      hqes: hqes({ mediaOut: true, headOpen: true }),
    });
    expect(codes(status).sort()).toEqual(["head-open", "media-out"]);
    expect(status.summary).toContain("Out of labels");
    expect(status.summary).toContain("head is open");
  });

  it("treats silence on ~HS as a fault and uses ~HQES to say why", () => {
    const why = describe_({
      hs: null,
      silentOnStatus: true,
      hqes: hqes({ mediaOut: true }),
    });
    expect(codes(why)).toEqual(["media-out"]);
    expect(why.silentOnStatus).toBe(true);
    expect(why.state).toBe("attention");
  });

  it("still reports a fault when ~HS is silent and ~HQES explains nothing", () => {
    const status = describe_({ hs: null, hqes: null, silentOnStatus: true });
    expect(codes(status)).toEqual(["no-status-reply"]);
    expect(status.summary).toMatch(/not answering status requests/);
    expect(status.labelLengthMm).toBeNull();
  });

  it("warnings do not make the printer need attention", () => {
    const status = describe_({
      hqes: hqes(
        {},
        {
          needsCalibration: true,
          cleanPrinthead: true,
          replacePrinthead: true,
          paperNearEnd: true,
        },
      ),
    });
    expect(status.state).toBe("ready");
    expect(status.warnings.map((warning) => warning.code)).toEqual([
      "needs-calibration",
      "clean-head",
      "replace-head",
      "paper-near-end",
    ]);
  });

  it("warns when the ~HS reply could not be read", () => {
    const status = describe_({ hs: null, silentOnStatus: false });
    expect(status.warnings.map((warning) => warning.code)).toEqual([
      "status-unreadable",
    ]);
  });
});

describe("offlineStatus", () => {
  it("carries the message", () => {
    const status = offlineStatus(
      "Printer at 192.0.2.10:9100 did not answer",
      NOW,
    );
    expect(status).toMatchObject({
      reachable: false,
      state: "offline",
      summary: "Printer at 192.0.2.10:9100 did not answer",
    });
    expect(status.problems).toHaveLength(1);
  });
});
