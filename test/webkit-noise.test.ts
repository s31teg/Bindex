import { describe, expect, it } from "vitest";
import { WEBKIT_CUT_OFF } from "./helpers/webkit-noise";

describe("the one message the WebKit run forgives", () => {
  it("is a request to this server that a navigation cut off, as WebKit words it", () => {
    for (const text of [
      "Fetch API cannot load http://127.0.0.1:53960/api/health due to access control checks.",
      "Fetch API cannot load http://localhost:3000/settings/api?_rsc=EbraYl7VUUzoG56p due to access control checks.",
      "/127.0.0.1:53960/api/health due to access control checks.",
      "//127.0.0.1:53960/labels?_rsc=v2-XQgxakBEqUjxD due to access control checks.",
    ]) {
      expect(WEBKIT_CUT_OFF.test(text), text).toBe(true);
    }
  });

  it("is nothing else: another host, another words, another error", () => {
    for (const text of [
      "Fetch API cannot load https://evil.example.com/x due to access control checks.",
      "/evil.example.com/x due to access control checks.",
      "Fetch API cannot load http://127.0.0.1:53960/api/health because of something else.",
      "TypeError: undefined is not an object (evaluating 'a.b')",
      "Failed to fetch RSC payload for http://127.0.0.1:53960/i/ABCDEF",
      "Load failed",
      "uncaught page error: /127.0.0.1:53960/api/health due to access control checks.",
      "",
    ]) {
      expect(WEBKIT_CUT_OFF.test(text), text).toBe(false);
    }
  });
});
