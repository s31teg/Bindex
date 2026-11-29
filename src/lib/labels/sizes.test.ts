import { describe, expect, it } from "vitest";
import { LARGE_TEMPLATES } from "./large";
import {
  jobTemplate,
  LABEL_SIZES,
  parseJobTemplate,
  sizeLine,
  sizeWords,
  templateFor,
} from "./sizes";
import { getTemplate, TEMPLATE_KINDS } from "./templates";

describe("label sizes", () => {
  it("are 35x15 then 50x40", () => {
    expect([...LABEL_SIZES]).toEqual(["35x15", "50x40"]);
  });

  it("are written with a multiplication sign and mm", () => {
    expect(sizeWords("35x15")).toBe("35 × 15 mm");
    expect(sizeWords("50x40")).toBe("50 × 40 mm");
  });

  it("a printer's strip names the roll while two sizes are on, and the stored size otherwise", () => {
    expect(sizeLine(35, 15, "50x40")).toBe("50 × 40 mm roll");
    expect(sizeLine(35, 15, "35x15")).toBe("35 × 15 mm roll");
    expect(sizeLine(35, 15, null)).toBe("35×15 mm");
    expect(sizeLine(50.8, 25.4, null)).toBe("50.8×25.4 mm");
  });

  it("choose the layout", () => {
    for (const kind of TEMPLATE_KINDS) {
      expect(templateFor(kind, "35x15")).toBe(getTemplate(kind));
      expect(templateFor(kind, "50x40")).toBe(LARGE_TEMPLATES[kind]);
    }
  });
});

describe("a job's template", () => {
  it("stays the kind for 35 x 15 mm and gets a suffix for 50 x 40 mm", () => {
    expect(jobTemplate("part", "35x15")).toBe("part");
    expect(jobTemplate("place", "35x15")).toBe("place");
    expect(jobTemplate("tool", "35x15")).toBe("tool");
    expect(jobTemplate("part", "50x40")).toBe("part-50x40");
    expect(jobTemplate("place", "50x40")).toBe("place-50x40");
    expect(jobTemplate("tool", "50x40")).toBe("tool-50x40");
  });

  it("round-trips through parseJobTemplate", () => {
    for (const kind of TEMPLATE_KINDS) {
      for (const size of LABEL_SIZES) {
        expect(parseJobTemplate(jobTemplate(kind, size))).toEqual({
          kind,
          size,
        });
      }
    }
  });

  it("reads unknown text as 35 x 15 mm with no kind", () => {
    for (const text of ["", "box", "part-70x30", "PART", "part-50x40-x"]) {
      expect(parseJobTemplate(text)).toEqual({ kind: null, size: "35x15" });
    }
  });
});
