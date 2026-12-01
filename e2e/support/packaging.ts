import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp, { type OverlayOptions } from "sharp";

/**
 * A drawn picture of a packet for the specs that give an item or a draft a
 * packaging photo with a barcode in it. Never a photograph: it is an SVG of a
 * bag with a made-up barcode (an EAN-13, and with `shop` a Code 128 under it)
 * drawn at test time with zxing-wasm's writer, and it carries the word
 * "illustration". The server reads the barcodes when the photo is uploaded.
 *
 * The colour of the bag is random on every call unless given, so no two calls
 * share bytes (identical bytes are stored once, and one picture for two drafts
 * is refused).
 */

type Writer = typeof import("zxing-wasm/writer");
let writer: Promise<Writer> | null = null;

async function loadWriter(): Promise<Writer> {
  writer ??= (async () => {
    const module = await import("zxing-wasm/writer");
    const wasm = await readFile(
      join(
        process.cwd(),
        "node_modules/zxing-wasm/dist/writer/zxing_writer.wasm",
      ),
    );
    module.prepareZXingModule({
      overrides: {
        wasmBinary: wasm.buffer.slice(
          wasm.byteOffset,
          wasm.byteOffset + wasm.byteLength,
        ) as ArrayBuffer,
        locateFile: (name: string, prefix: string) => prefix + name,
      },
    });
    return module;
  })();
  return writer;
}

async function symbol(
  text: string,
  format: "EAN13" | "Code128",
): Promise<Buffer> {
  const { writeBarcode } = await loadWriter();
  const written = await writeBarcode(text, {
    format,
    scale: 4,
    addQuietZones: true,
  });
  if (!written.image)
    throw new Error(`could not draw ${text}: ${written.error}`);
  return sharp(Buffer.from(await written.image.arrayBuffer()))
    .flatten({ background: "#fff" })
    .png()
    .toBuffer();
}

export type PackagingOptions = {
  /** The retail number (an EAN-13) printed on the bag. */
  retail: string;
  /** A shop's own code, drawn as a Code 128 under it. */
  shop?: string;
  /** The words at the top of the bag. */
  title?: string;
};

/** The picture as a JPEG. */
export async function packagingPicture(
  options: PackagingOptions,
): Promise<Buffer> {
  const shade = () => 200 + Math.floor(Math.random() * 40);
  const title = options.title ?? "Heat-set insert";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
<rect width="1200" height="1200" fill="rgb(${shade()},${shade()},${shade()})"/>
<rect x="150" y="100" width="900" height="1000" rx="40" fill="#f1efe9" stroke="#8a8f96" stroke-width="6"/>
<rect x="150" y="100" width="900" height="260" rx="40" fill="#3a4350"/>
<text x="600" y="255" font-family="Helvetica, Arial, sans-serif" font-size="84" fill="#f4f6f8" text-anchor="middle">${title}</text>
<circle cx="450" cy="520" r="70" fill="#c98f6b"/><circle cx="600" cy="520" r="70" fill="#c98f6b"/><circle cx="750" cy="520" r="70" fill="#c98f6b"/>
<text x="1030" y="1080" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#4b525c" text-anchor="end">illustration</text>
</svg>`;
  const layers: OverlayOptions[] = [
    { input: await symbol(options.retail, "EAN13"), left: 360, top: 660 },
  ];
  if (options.shop) {
    layers.push({
      input: await sharp(await symbol(options.shop, "Code128"))
        .resize({ width: 520 })
        .toBuffer(),
      left: 340,
      top: 900,
    });
  }
  return sharp(Buffer.from(svg))
    .composite(layers)
    .jpeg({ quality: 90 })
    .toBuffer();
}

type Requester = { request: import("@playwright/test").APIRequestContext };

/** Uploads a picture as a packaging photo of an item (`POST /api/v1/photos`), signed in as the page is. */
export async function putPackagingPhoto(
  page: Requester,
  baseURL: string,
  itemId: string,
  options: PackagingOptions,
): Promise<{ id: string; decoded: { format: string; text: string }[] }> {
  const response = await page.request.post("/api/v1/photos", {
    multipart: {
      file: {
        name: "packet.jpg",
        mimeType: "image/jpeg",
        buffer: await packagingPicture(options),
      },
      kind: "packaging",
      itemId,
    },
    headers: { origin: baseURL },
  });
  if (!response.ok()) {
    throw new Error(
      `POST /api/v1/photos: ${response.status()} ${await response.text()}`,
    );
  }
  return response.json();
}
