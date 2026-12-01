import { describe, expect, it } from "vitest";
import {
  modeFromParam,
  openingMode,
  readStoredMode,
  storeMode,
} from "./scan-mode";

const memory = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
    data,
  };
};

describe("modeFromParam", () => {
  it("reads the shortcut values", () => {
    expect(modeFromParam("take-out")).toBe("take");
    expect(modeFromParam("count")).toBe("count");
    expect(modeFromParam("look-up")).toBe("look");
    expect(modeFromParam("TAKE-OUT")).toBe("take");
    expect(modeFromParam(["count", "take-out"])).toBe("count");
  });

  it("reads Put away from put-away and put, in any case", () => {
    expect(modeFromParam("put-away")).toBe("put");
    expect(modeFromParam("put")).toBe("put");
    expect(modeFromParam("PUT")).toBe("put");
    expect(modeFromParam("Put-Away")).toBe("put");
  });

  it("ignores anything else", () => {
    expect(modeFromParam("take out")).toBeNull();
    expect(modeFromParam("")).toBeNull();
    expect(modeFromParam(undefined)).toBeNull();
    expect(modeFromParam("__proto__")).toBeNull();
  });
});

describe("the remembered mode", () => {
  it("is stored and read back", () => {
    const storage = memory();
    storeMode(storage, "take");
    expect(readStoredMode(storage)).toBe("take");
  });

  it("stores Put away and reads it back", () => {
    const storage = memory();
    storeMode(storage, "put");
    expect(storage.data["bindex:scan-mode"]).toBe("put");
    expect(readStoredMode(storage)).toBe("put");
  });

  it("is null when nothing, junk or a refusing storage is there", () => {
    expect(readStoredMode(memory())).toBeNull();
    expect(readStoredMode(memory({ "bindex:scan-mode": "fly" }))).toBeNull();
    expect(readStoredMode(null)).toBeNull();
    const refusing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readStoredMode(refusing)).toBeNull();
    expect(() => storeMode(refusing, "count")).not.toThrow();
  });
});

describe("openingMode", () => {
  it("prefers the address, then the last mode used, then Look up", () => {
    const storage = memory({ "bindex:scan-mode": "take" });
    expect(openingMode("count", storage)).toBe("count");
    expect(openingMode(undefined, storage)).toBe("take");
    expect(openingMode("nonsense", storage)).toBe("take");
    expect(openingMode(undefined, memory())).toBe("look");
  });

  it("opens in Put away from the address without storing it: only a tap on the switch stores a mode", () => {
    const storage = memory({ "bindex:scan-mode": "take" });
    expect(openingMode("put-away", storage)).toBe("put");
    expect(storage.data["bindex:scan-mode"]).toBe("take");
    expect(openingMode(undefined, memory({ "bindex:scan-mode": "put" }))).toBe(
      "put",
    );
  });
});
