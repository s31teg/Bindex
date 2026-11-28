import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  extractCode,
  generateCode,
  isValidCode,
  normaliseCode,
  parseCode,
} from "./codes";

describe("generateCode", () => {
  it("makes six valid characters from the Crockford alphabet", () => {
    for (let i = 0; i < 500; i++) {
      const code = generateCode();
      expect(code).toHaveLength(CODE_LENGTH);
      expect(isValidCode(code)).toBe(true);
      expect(code).not.toMatch(/[ILOU]/);
    }
  });

  it("uses every symbol and does not repeat itself", () => {
    const seen = new Set<string>();
    const codes = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      const code = generateCode();
      codes.add(code);
      for (const ch of code) seen.add(ch);
    }
    expect(seen.size).toBe(CODE_ALPHABET.length);
    expect(codes.size).toBeGreaterThan(3990);
  });

  it("alphabet has 32 symbols without I, L, O, U", () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
    expect(CODE_ALPHABET).not.toMatch(/[ILOU]/);
  });
});

describe("isValidCode", () => {
  it("accepts only canonical codes", () => {
    expect(isValidCode("AB12CD")).toBe(true);
    expect(isValidCode("0123Z9")).toBe(true);
    expect(isValidCode("ab12cd")).toBe(false);
    expect(isValidCode("AB12C")).toBe(false);
    expect(isValidCode("AB12CDE")).toBe(false);
    for (const bad of ["I", "L", "O", "U"]) {
      expect(isValidCode(`AB12C${bad}`)).toBe(false);
    }
  });
});

describe("normaliseCode", () => {
  it("upper-cases, maps I and L to 1 and O to 0, strips spaces and hyphens", () => {
    expect(normaliseCode("ab12cd")).toBe("AB12CD");
    expect(normaliseCode("ILo0 O1")).toBe("110001");
    expect(normaliseCode("il")).toBe("11");
    expect(normaliseCode("o")).toBe("0");
    expect(normaliseCode(" ab1 2-cd ")).toBe("AB12CD");
    expect(normaliseCode("ab-12\tcd")).toBe("AB12CD");
  });
});

describe("parseCode", () => {
  it("returns the canonical code or null", () => {
    expect(parseCode("ab-12 cd")).toBe("AB12CD");
    expect(parseCode("abilo0")).toBe("AB1100");
    expect(parseCode("abcde")).toBeNull();
    expect(parseCode("abcdeu")).toBeNull();
    expect(parseCode("")).toBeNull();
  });
});

describe("extractCode", () => {
  it("reads a bare code or a label URL", () => {
    expect(extractCode("ab12cd")).toBe("AB12CD");
    expect(extractCode("HTTPS://BINDEX.EXAMPLE.COM/I/AB12CD")).toBe("AB12CD");
    expect(extractCode("https://bindex.example.com/i/ab12cd/")).toBe("AB12CD");
    expect(extractCode("https://bindex.example.com/I/AB12CD?x=1")).toBe(
      "AB12CD",
    );
    expect(extractCode("http://192.0.2.10:3060/I/ab-12cd")).toBe("AB12CD");
    expect(extractCode("https://bindex.example.com/items/AB12CD")).toBeNull();
    expect(extractCode("not a code")).toBeNull();
  });
});
