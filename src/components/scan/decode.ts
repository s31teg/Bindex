import type { BarcodeDetector } from "barcode-detector/ponyfill";
import type { FrameCrop, Point } from "./geometry";
import { locateZxingFile } from "./wasm";

/**
 * Reading a label in the browser. iOS Safari has no built-in BarcodeDetector,
 * so the "barcode-detector" ponyfill (zxing compiled to WebAssembly) does the
 * work everywhere, the same on every device. The decoder file comes from this
 * app (see wasm.ts), never from a CDN.
 */

const FORMATS = [
  "qr_code",
  "data_matrix",
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
] as const;

let loading: Promise<BarcodeDetector> | null = null;

/** Loads the library and the decoder once; later calls share the same detector. */
export function loadDetector(): Promise<BarcodeDetector> {
  loading ??= import("barcode-detector/ponyfill")
    .then(async ({ BarcodeDetector, prepareZXingModule }) => {
      // fireImmediately starts fetching and compiling the .wasm now, while the camera opens.
      await prepareZXingModule({
        overrides: { locateFile: locateZxingFile },
        fireImmediately: true,
      });
      return new BarcodeDetector({ formats: [...FORMATS] });
    })
    .catch((error) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** A code the decoder found: its text and its four corners in the pixels of the image it read. */
export type FrameCode = { value: string; points: Point[] };

/** The corners of a detected code; the bounding box's when the decoder gave none. */
function cornersOf(code: {
  cornerPoints?: ArrayLike<{ x: number; y: number }>;
  boundingBox?: { x: number; y: number; width: number; height: number };
}): Point[] {
  const corners = code.cornerPoints;
  if (corners && corners.length >= 4) {
    return Array.from(corners, ({ x, y }) => ({ x, y }));
  }
  const box = code.boundingBox;
  if (!box) return [];
  return [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
}

async function readCodesWith(
  detector: BarcodeDetector,
  image: ImageData,
): Promise<FrameCode[]> {
  const found = await detector.detect(image);
  return found
    .filter((code) => code.rawValue)
    .map((code) => ({ value: code.rawValue, points: cornersOf(code) }))
    .filter((code) => code.points.length >= 4);
}

/** Every code in a picture, with where it is. */
export async function readCodes(image: ImageData): Promise<FrameCode[]> {
  return readCodesWith(await loadDetector(), image);
}

/**
 * The reduced frame for live decoding: the part of the video that is on the
 * screen, which `crop` describes (see liveCrop), scaled to `crop.frame`. Several
 * of these a second keep a phone cool (see pace.ts) and still read a 9 mm code
 * at arm's length.
 */
export function grabFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  crop: FrameCrop,
): ImageData | null {
  const { region, frame } = crop;
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(
    video,
    region.left,
    region.top,
    region.width,
    region.height,
    0,
    0,
    frame.width,
    frame.height,
  );
  return context.getImageData(0, 0, frame.width, frame.height);
}

/** Longest sides to try for a still photo; iOS canvases stop at 16 million pixels. */
const PHOTO_SIZES = [1600, 900] as const;

async function bitmapFromFile(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return await createImageBitmap(file);
  }
}

/**
 * Reads the codes in a photo taken or chosen in the browser, each text once.
 * The photo is shrunk (a 12 megapixel original would only slow the decoder)
 * and read at two sizes, because a small code can be found at one and missed
 * at the other; what either size found is returned. choosePhotoCode decides
 * what to do with them. Nothing leaves the device.
 */
export async function decodePhoto(file: Blob): Promise<string[]> {
  const detector = await loadDetector();
  const bitmap = await bitmapFromFile(file);
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const values: string[] = [];
    for (const target of PHOTO_SIZES) {
      const scale = Math.min(1, target / longest);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return values;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const codes = await readCodesWith(
        detector,
        context.getImageData(0, 0, canvas.width, canvas.height),
      );
      for (const code of codes) {
        if (!values.includes(code.value)) values.push(code.value);
      }
    }
    return values;
  } finally {
    bitmap.close();
  }
}
