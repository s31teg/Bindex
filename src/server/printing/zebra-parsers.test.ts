import { describe, expect, it } from "vitest";
import {
  frames,
  parseDirectoryListing,
  parseErrorStatus,
  parseHostIdentification,
  parseHostStatus,
} from "./zebra-parsers";

const STX = "\x02";
const ETX = "\x03";
const CRLF = "\r\n";

describe("frames", () => {
  it("returns the text between each STX and ETX", () => {
    expect(frames(`${STX}one${ETX}${CRLF}${STX}two${ETX}${CRLF}`)).toEqual([
      "one",
      "two",
    ]);
  });

  it("returns an unterminated frame and an unframed reply", () => {
    expect(frames(`${STX}partial`)).toEqual(["partial"]);
    expect(frames("plain text\r\n")).toEqual(["plain text"]);
    expect(frames("")).toEqual([]);
  });
});

describe("parseHostIdentification (~HI)", () => {
  it("reads model, firmware, dots per millimetre and memory", () => {
    const reply = `${STX}ZD420-203dpi,V84.20.18Z,8,65536KB${ETX}${CRLF}`;
    expect(parseHostIdentification(reply)).toEqual({
      model: "ZD420-203dpi",
      firmware: "V84.20.18Z",
      dpmm: 8,
      memoryKb: 65536,
      options: [],
    });
  });

  it("reads a 300 dpi printer with trailing options", () => {
    const reply = `${STX}ZD420-300dpi,V84.20.18Z,12,65536KB,X${ETX}${CRLF}`;
    const parsed = parseHostIdentification(reply);
    expect(parsed?.dpmm).toBe(12);
    expect(parsed?.options).toEqual(["X"]);
  });

  it("accepts a reply without framing and without a memory figure", () => {
    expect(parseHostIdentification("ZD420,V1.0.0,8\r\n")).toEqual({
      model: "ZD420",
      firmware: "V1.0.0",
      dpmm: 8,
      memoryKb: null,
      options: [],
    });
  });

  it("returns null for anything else", () => {
    expect(parseHostIdentification("")).toBeNull();
    expect(parseHostIdentification(`${STX}hello${ETX}`)).toBeNull();
    expect(parseHostIdentification(`${STX}a,b,notanumber${ETX}`)).toBeNull();
  });
});

const hs = (one: string, two: string, three = "1234,0") =>
  `${STX}${one}${ETX}${CRLF}${STX}${two}${ETX}${CRLF}${STX}${three}${ETX}${CRLF}`;

describe("parseHostStatus (~HS)", () => {
  it("decodes a ready printer", () => {
    const parsed = parseHostStatus(
      hs(
        "030,0,0,0120,000,0,0,0,000,0,0,0",
        "000,0,0,0,0,2,6,0,00000000,0,000",
      ),
    );
    expect(parsed).toEqual({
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
    });
  });

  it("decodes paper out, paused, buffer full and temperatures", () => {
    const parsed = parseHostStatus(
      hs(
        "030,1,1,0120,003,1,0,0,000,0,1,0",
        "000,0,0,0,0,2,6,0,00000000,0,000",
      ),
    );
    expect(parsed).toMatchObject({
      paperOut: true,
      paused: true,
      bufferFull: true,
      formatsInBuffer: 3,
      underTemperature: true,
      overTemperature: false,
    });
    const hot = parseHostStatus(
      hs(
        "030,0,0,0120,000,0,0,0,000,0,0,1",
        "000,0,0,0,0,2,6,0,00000000,0,000",
      ),
    );
    expect(hot?.overTemperature).toBe(true);
  });

  it("decodes head open, ribbon out, transfer mode and continuous media", () => {
    const parsed = parseHostStatus(
      hs(
        "030,0,0,0000,000,0,0,0,000,0,0,0",
        "080,0,1,1,1,2,6,0,00000012,0,004",
      ),
    );
    expect(parsed).toMatchObject({
      headOpen: true,
      ribbonOut: true,
      thermalTransfer: true,
      continuousMedia: true,
      labelsRemaining: 12,
      graphicsStored: 4,
    });
  });

  it("accepts three unframed lines", () => {
    const parsed = parseHostStatus(
      "030,0,1,0120,000,0,0,0,000,0,0,0\r\n000,0,0,0,0,2,6,0,00000000,0,000\r\n1234,0\r\n",
    );
    expect(parsed?.paused).toBe(true);
  });

  it("returns null when the strings are missing or short", () => {
    expect(parseHostStatus("")).toBeNull();
    expect(parseHostStatus(`${STX}030,0,0${ETX}${CRLF}`)).toBeNull();
    expect(parseHostStatus(hs("030,0,0", "000,0,0"))).toBeNull();
  });
});

const hqes = (
  errors: string,
  warnings: string,
  errorFlag = "1",
  warnFlag = "1",
) =>
  `${STX}PRINTER STATUS${CRLF} ERRORS: ${errorFlag} ${errors}${CRLF} WARNINGS: ${warnFlag} ${warnings}${CRLF}${ETX}${CRLF}`;

describe("parseErrorStatus (~HQES)", () => {
  it("reports nothing wrong", () => {
    const parsed = parseErrorStatus(
      hqes("00000000 00000000", "00000000 00000000", "0", "0"),
    );
    expect(parsed?.hasErrors).toBe(false);
    expect(parsed?.hasWarnings).toBe(false);
  });

  it("decodes media out and head open together (the guide's 00000005)", () => {
    const parsed = parseErrorStatus(
      hqes("00000000 00000005", "00000000 00000000"),
    );
    expect(parsed?.errors).toMatchObject({
      mediaOut: true,
      ribbonOut: false,
      headOpen: true,
      cutterFault: false,
      paused: false,
    });
    expect(parsed?.hasErrors).toBe(true);
  });

  it.each([
    ["00000002", "ribbonOut"],
    ["00000008", "cutterFault"],
    ["00000010", "printheadOverTemperature"],
    ["00000020", "motorOverTemperature"],
    ["00000040", "badPrintheadElement"],
    ["00000080", "printheadDetectError"],
    ["00000100", "invalidFirmwareConfig"],
    ["00000200", "thermistorOpen"],
    ["00010000", "paused"],
  ] as const)("decodes group 1 %s as %s only", (group, key) => {
    const parsed = parseErrorStatus(
      hqes(`00000000 ${group}`, "00000000 00000000"),
    );
    const set = Object.entries(parsed?.errors ?? {})
      .filter(([, value]) => value)
      .map(([name]) => name);
    expect(set).toEqual([key]);
  });

  it.each([
    ["00000001", "needsCalibration"],
    ["00000002", "cleanPrinthead"],
    ["00000004", "replacePrinthead"],
    ["00000008", "paperNearEnd"],
  ] as const)("decodes warning %s as %s only", (group, key) => {
    const parsed = parseErrorStatus(
      hqes("00000000 00000000", `00000000 ${group}`),
    );
    const set = Object.entries(parsed?.warnings ?? {})
      .filter(([, value]) => value)
      .map(([name]) => name);
    expect(set).toEqual([key]);
    expect(parsed?.hasWarnings).toBe(true);
    expect(parsed?.hasErrors).toBe(false);
  });

  it("copes with lower-case hex, bare LF and no framing", () => {
    const parsed = parseErrorStatus(
      "PRINTER STATUS\n ERRORS: 1 00000000 0000000a\n WARNINGS: 0 00000000 00000000\n",
    );
    expect(parsed?.errors.ribbonOut).toBe(true);
    expect(parsed?.errors.cutterFault).toBe(true);
    expect(parsed?.raw.errors).toBe("00000000 0000000a");
  });

  it("returns null for something that is not an error status", () => {
    expect(parseErrorStatus("")).toBeNull();
    expect(parseErrorStatus(`${STX}PRINTER STATUS${ETX}`)).toBeNull();
    expect(parseErrorStatus(`${STX}ERRORS: x${ETX}`)).toBeNull();
  });
});

describe("parseDirectoryListing (^HW)", () => {
  const listing = [
    `${STX}${CRLF} DIR E:*.ZPL${CRLF}`,
    `*E:BXP1A.ZPL      000812  ${CRLF}`,
    `*E:BXP1B.ZPL      000799  ${CRLF}`,
    `*E:MYLABEL.ZPL    001500  ${CRLF}`,
    `${CRLF}-  52428800 bytes free E:${CRLF}${ETX}`,
  ].join("");

  it("lists files with sizes and the free space", () => {
    expect(parseDirectoryListing(listing)).toEqual({
      files: [
        { name: "BXP1A.ZPL", drive: "E", size: 812 },
        { name: "BXP1B.ZPL", drive: "E", size: 799 },
        { name: "MYLABEL.ZPL", drive: "E", size: 1500 },
      ],
      bytesFree: 52428800,
    });
  });

  it("handles names padded to eight characters and no drive prefix", () => {
    const text = `${STX}${CRLF}DIR E:${CRLF}* BXT1A   .ZPL  412  ${CRLF}${CRLF}-1000 bytes free${CRLF}${ETX}`;
    expect(parseDirectoryListing(text)).toEqual({
      files: [{ name: "BXT1A.ZPL", drive: "E", size: 412 }],
      bytesFree: 1000,
    });
  });

  it("is an empty directory when there are no file lines", () => {
    const text = `${STX}${CRLF} DIR E:*.ZPL${CRLF}${CRLF}-  52428800 bytes free E:${CRLF}${ETX}`;
    expect(parseDirectoryListing(text)).toEqual({
      files: [],
      bytesFree: 52428800,
    });
  });

  it("returns null for a reply that is not a listing", () => {
    expect(parseDirectoryListing("")).toBeNull();
    expect(parseDirectoryListing(`${STX}hello${ETX}`)).toBeNull();
  });
});
