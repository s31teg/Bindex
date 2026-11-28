import { describe, expect, it } from "vitest";
import { addFromPhotoIntro, putHerePhotoLine } from "./photo-words";

describe("what the add screens say about a photo", () => {
  it("promises a reading only when photos are read", () => {
    expect(addFromPhotoIntro(true)).toContain("Bindex reads the packaging");
    expect(putHerePhotoLine(true)).toContain("is read for you to check");
  });

  it("with reading off, says what is true and promises no reading", () => {
    for (const text of [addFromPhotoIntro(false), putHerePhotoLine(false)]) {
      expect(text).toContain("Photos are not read on this server");
      expect(text).toContain("kept with");
      expect(text).toContain("type");
      expect(text).toContain("store");
      expect(text).not.toMatch(/Bindex reads|is read for you/);
    }
    expect(putHerePhotoLine(false)).toContain("By hand, you type the details");
  });
});
