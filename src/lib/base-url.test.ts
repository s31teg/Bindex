import { describe, expect, it } from "vitest";
import { baseUrlSchema } from "./base-url";

describe("baseUrlSchema", () => {
  it("normalises to the origin", () => {
    expect(baseUrlSchema.parse("https://bindex.example.com:8443/")).toBe(
      "https://bindex.example.com:8443",
    );
    expect(baseUrlSchema.parse("http://localhost:3000")).toBe(
      "http://localhost:3000",
    );
    expect(baseUrlSchema.parse("  HTTPS://Bindex.Example.com  ")).toBe(
      "https://bindex.example.com",
    );
  });

  it("rejects paths, queries, credentials and other schemes", () => {
    for (const bad of [
      "https://bindex.example.com/app",
      "https://bindex.example.com/?x=1",
      "https://bindex.example.com/#top",
      "https://user:pw@bindex.example.com",
      "ftp://bindex.example.com",
      "bindex.example.com",
      "",
    ]) {
      expect(baseUrlSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});
