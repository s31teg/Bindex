import { z } from "zod";
import { checkPictureChoice, type PictureChoice } from "./choice";

/** A chosen picture on the way in: null (Bindex decides), or a value checkPictureChoice accepts. */
export const pictureChoiceSchema = z
  .unknown()
  .transform((value, ctx): PictureChoice | null => {
    if (value === null) return null;
    const checked = checkPictureChoice(value);
    if (!checked.ok) {
      ctx.addIssue({
        code: "custom",
        path: checked.path,
        message: checked.message,
      });
      return z.NEVER;
    }
    return checked.choice;
  });
