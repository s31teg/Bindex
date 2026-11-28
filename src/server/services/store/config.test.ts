import { describe, expect, it } from "vitest";
import { storeHostSchema } from "./config";

describe("storeHostSchema", () => {
  it.each([
    "store.example.com",
    "Store.Example.COM",
    "uk.store.example.com",
    "eu.shop.store.example.com",
  ])("accepts %s", (host) => {
    expect(storeHostSchema.safeParse(host).success).toBe(true);
  });

  it("lower-cases and trims", () => {
    expect(storeHostSchema.parse("  Store.Example.com ")).toBe(
      "store.example.com",
    );
  });

  it.each([
    // A public suffix or a bare domain would let `*.<host>` cover far too much.
    "co.uk",
    "com.au",
    "example.com",
    "com",
    // Not a bare host name.
    "https://store.example.com",
    "store.example.com:8443",
    "store.example.com/path",
    "user@store.example.com",
    "192.0.2.10",
    "203.0.113.7",
    "not a host",
    "",
  ])("refuses %s", (host) => {
    expect(storeHostSchema.safeParse(host).success).toBe(false);
  });
});
