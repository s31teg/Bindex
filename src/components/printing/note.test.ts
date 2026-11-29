import { describe, expect, it } from "vitest";
import { type ActionOutcome, type Note, onlyPasswordWrong } from "./note";

const failed = (fields?: Record<string, string>): ActionOutcome<Note> => ({
  ok: false,
  error: { message: "Invalid input", ...(fields ? { fields } : {}) },
});

describe("onlyPasswordWrong", () => {
  it("is true when the password is the one field in error", () => {
    expect(
      onlyPasswordWrong(
        failed({
          password:
            "Enter your password: sign-in is off, so this change needs it.",
        }),
      ),
    ).toBe(true);
  });

  it("is false for another field, for several, for none and for a success", () => {
    expect(onlyPasswordWrong(failed({ text: "Too long." }))).toBe(false);
    expect(
      onlyPasswordWrong(failed({ password: "Wrong password.", text: "x" })),
    ).toBe(false);
    expect(onlyPasswordWrong(failed())).toBe(false);
    expect(
      onlyPasswordWrong({ ok: true, data: { tone: "ok", text: "Sent." } }),
    ).toBe(false);
  });
});
