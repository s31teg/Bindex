import { describe, expect, it } from "vitest";
import type { Note } from "./note";
import { reportToast } from "./report-toast";

describe("reportToast", () => {
  it("a sent label is a success toast with its sentence", () => {
    const note: Note = { tone: "ok", text: "Label sent to ZD420-203dpi." };
    expect(reportToast(note)).toEqual({
      message: "Label sent to ZD420-203dpi.",
      kind: "success",
    });
  });

  it("labels left waiting are in the toast, and it stays longer", () => {
    const left = [
      "1 label of 50 × 40 mm is still waiting: 50 × 40 mm labels are turned off.",
    ];
    const toast = reportToast({
      tone: "ok",
      text: "Label sent to ZD420-203dpi.",
      details: [
        "The printer does not confirm a print: check the label that came out.",
        ...left,
      ],
      left,
    });
    expect(toast.message).toBe(
      "Label sent to ZD420-203dpi. 1 label of 50 × 40 mm is still waiting: 50 × 40 mm labels are turned off.",
    );
    expect(toast.kind).toBe("success");
    expect(toast.durationMs).toBe(10_000);
  });

  it("a refusal is never a success toast, and a failure stays until dismissed", () => {
    expect(reportToast({ tone: "warn", text: "Nothing was sent." }).kind).toBe(
      "info",
    );
    const failed = reportToast({
      tone: "fail",
      text: "Not sent.",
      left: ["x"],
    });
    expect(failed.kind).toBe("error");
    expect(failed.durationMs).toBeUndefined();
  });
});
