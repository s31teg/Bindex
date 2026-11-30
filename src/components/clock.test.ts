import { describe, expect, it } from "vitest";
import { browserNowFor, nowFor } from "./clock";

const RENDERED_AT = "2026-11-27T14:00:00.000Z";
const BROWSER = new Date("2026-11-27T15:01:00.000Z");

describe("nowFor", () => {
  it("is the time the server rendered at until the browser has hydrated", () => {
    expect(nowFor(false, RENDERED_AT, () => BROWSER).toISOString()).toBe(
      RENDERED_AT,
    );
  });

  it("is the browser's clock once it has", () => {
    expect(nowFor(true, RENDERED_AT, () => BROWSER)).toBe(BROWSER);
  });

  it("does not read the browser's clock while hydrating", () => {
    let reads = 0;
    nowFor(false, RENDERED_AT, () => {
      reads += 1;
      return BROWSER;
    });
    expect(reads).toBe(0);
  });

  it("writes the same time on the server and on the browser's first render, whatever the clocks say", () => {
    const server = nowFor(false, RENDERED_AT, () => new Date(0));
    const browser = nowFor(false, RENDERED_AT, () => new Date(9e12));
    expect(browser.getTime()).toBe(server.getTime());
  });
});

describe("browserNowFor", () => {
  it("is null on the server and while hydrating, and does not read the browser's clock", () => {
    let reads = 0;
    const clock = () => {
      reads += 1;
      return BROWSER;
    };
    expect(browserNowFor(false, clock)).toBeNull();
    expect(reads).toBe(0);
  });

  it("is the browser's clock once hydrated", () => {
    expect(browserNowFor(true, () => BROWSER)).toBe(BROWSER);
  });
});
