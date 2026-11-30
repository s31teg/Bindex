import { fitWithin } from "@/components/intake/reduce-image";

/**
 * A small picture of a chosen photo, to show while it uploads: at most 640 px
 * on the long edge, as a `data:` JPEG, because the page's content security
 * policy lets an image come only from the server itself or from a `data:`
 * address. The orientation in the file is applied. Null when the browser
 * cannot draw it; the card then shows its quiet placeholder.
 */
const PREVIEW_EDGE = 640;

export async function previewOf(file: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    try {
      const size = fitWithin(bitmap.width, bitmap.height, PREVIEW_EDGE);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      return canvas.toDataURL("image/jpeg", 0.7);
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}
