/**
 * Reduces a photo in the browser before it is uploaded: the longest edge is
 * brought down to 2048 px and the result is a JPEG at about 0.85, so a 12 MP
 * phone photo travels as a few hundred kilobytes. The orientation stored in
 * the file is applied while decoding (createImageBitmap with
 * `imageOrientation: "from-image"`), so the JPEG carries no orientation tag
 * and no location. When anything in that fails the original file is sent as
 * it is: a large upload is better than no upload.
 */

export const MAX_EDGE = 2048;
export const JPEG_QUALITY = 0.85;

/** The size that fits `max` on the longest edge, keeping the ratio; never enlarges. */
export function fitWithin(
  width: number,
  height: number,
  max: number = MAX_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** "IMG_0042.HEIC" becomes "IMG_0042.jpg". */
export function jpegName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "");
  return `${base || "photo"}.jpg`;
}

async function encode(
  bitmap: ImageBitmap,
  width: number,
  height: number,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
}

export async function reduceImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    try {
      const size = fitWithin(bitmap.width, bitmap.height);
      const blob = await encode(bitmap, size.width, size.height);
      if (!blob || blob.size === 0) return file;
      const resized = size.width !== bitmap.width;
      // A small JPEG that needed no resizing is already as good as it gets.
      if (!resized && file.type === "image/jpeg" && file.size <= blob.size) {
        return file;
      }
      return new File([blob], jpegName(file.name), {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}
