import "server-only";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import sharp, { type Sharp } from "sharp";

/** Image fixtures for the media tests, generated with sharp and qrcode (no files, no network). */

const RED = { r: 220, g: 30, b: 30 };
const BLUE = { r: 30, g: 30, b: 220 };

/** A landscape image, left half red and right half blue. */
async function redBluePixels(width: number, height: number): Promise<Sharp> {
  const half = Math.floor(width / 2);
  const left = await sharp({
    create: { width: half, height, channels: 3, background: RED },
  })
    .png()
    .toBuffer();
  const right = await sharp({
    create: { width: width - half, height, channels: 3, background: BLUE },
  })
    .png()
    .toBuffer();
  return sharp({
    create: { width, height, channels: 3, background: BLUE },
  }).composite([
    { input: left, left: 0, top: 0 },
    { input: right, left: half, top: 0 },
  ]);
}

/** JPEG with optional EXIF orientation and a GPS position. */
export async function makeJpeg(
  options: {
    width?: number;
    height?: number;
    orientation?: number;
    gps?: boolean;
  } = {},
): Promise<Buffer> {
  const { width = 200, height = 100, orientation, gps = false } = options;
  let image = (await redBluePixels(width, height)).jpeg({ quality: 90 });
  const exif: Record<string, Record<string, string>> = {
    IFD0: { Make: "Example Camera", Software: "fixture 1.0" },
  };
  // sharp only writes the orientation tag through withMetadata(), so set it first.
  if (orientation !== undefined) image = image.withMetadata({ orientation });
  if (gps) {
    exif.IFD3 = {
      GPSLatitudeRef: "N",
      GPSLatitude: "51/1 30/1 0/1",
      GPSLongitudeRef: "W",
      GPSLongitude: "0/1 7/1 0/1",
    };
  }
  image = image.withExif(exif);
  return image.toBuffer();
}

export async function makePng(width = 120, height = 80): Promise<Buffer> {
  return (await redBluePixels(width, height)).png().toBuffer();
}

export async function makeWebp(width = 120, height = 80): Promise<Buffer> {
  return (await redBluePixels(width, height)).webp().toBuffer();
}

/** A QR code as PNG whose decoded text is `text`. */
export function makeQrPng(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    width: 480,
    margin: 4,
    errorCorrectionLevel: "M",
  });
}

/** A smooth gradient with a disc: a photo-like image with no barcode in it. */
export async function makePlainPhoto(
  width = 640,
  height = 480,
): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#d9c9a3"/><stop offset="1" stop-color="#5a7d9a"/>
    </linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${height / 4}" fill="#b04a2f"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

/** The start of a HEIC file: an ISO base media `ftyp` box with the `heic` brand. */
export function heicBytes(): Buffer {
  return Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from("ftypheic", "ascii"),
    Buffer.from([0, 0, 0, 0]),
    Buffer.from("mif1heic", "ascii"),
    Buffer.alloc(64),
  ]);
}

export function textBytes(): Buffer {
  return Buffer.from(
    "This is not a picture, only text pretending to be one.\n",
    "utf8",
  );
}

/** A fresh empty directory for MEDIA_DIR. */
export function makeMediaDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "bindex-media-"));
}
