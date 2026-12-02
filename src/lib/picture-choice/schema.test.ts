import { describe, expect, it } from "vitest";
import { z } from "zod";
import { pictureChoiceSchema } from "./schema";

const insert = {
  type: "insert",
  thread: "M2",
  length: 3,
  outerDiameter: 4,
  material: "brass",
};

describe("pictureChoiceSchema", () => {
  it("turns null into no choice", () => {
    expect(pictureChoiceSchema.parse(null)).toBeNull();
  });

  it("passes a valid choice on", () => {
    expect(pictureChoiceSchema.parse({ source: "none" })).toEqual({
      source: "none",
    });
    expect(
      pictureChoiceSchema.parse({ source: "drawing", drawing: insert }),
    ).toEqual({ source: "drawing", drawing: insert });
  });

  it("refuses an invalid one with one issue, its path and the check's message", () => {
    const result = pictureChoiceSchema.safeParse({
      source: "drawing",
      drawing: { ...insert, length: 3.2 },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues).toHaveLength(1);
    expect(result.error.issues[0]?.path).toEqual(["drawing", "length"]);
    expect(result.error.issues[0]?.message).toBe(
      "3.2 is not a length Bindex draws for this picture; the nearest it draws is 3.",
    );
  });

  it("refuses text, which is not a choice", () => {
    expect(pictureChoiceSchema.safeParse("none").success).toBe(false);
  });

  it("is optional as a field: undefined passes through", () => {
    const schema = z.object({ pictureChoice: pictureChoiceSchema.optional() });
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ pictureChoice: undefined })).toEqual({
      pictureChoice: undefined,
    });
    expect(schema.parse({ pictureChoice: null })).toEqual({
      pictureChoice: null,
    });
  });
});
