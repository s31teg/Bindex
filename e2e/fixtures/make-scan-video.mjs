// Regenerates the fixtures of the live-scanner specs:
//
//   scan-label.mjpeg        the "camera" of e2e/17-scan-camera.spec.ts: a short MJPEG
//                           clip of one label QR code (Chrome plays it back as a fake webcam)
//   scan-*.mjpeg            one clip per scene of scan-scenes.json (e2e/27, 28, 29, 40 to 43):
//                           labels at known places on a white 1920 x 1080 frame. A scene with
//                           a "duration" changes over time (a label that goes away and comes
//                           back, one that is missed for 0.4 s, one that slides and then is
//                           held): 30 frames a second, every code drawn only in its "visible"
//                           windows and moving between its "keys" in straight lines. Chrome
//                           plays an MJPEG file at 30 frames a second and loops it, whatever
//                           rate the file was made at.
//   scan-photo-*.jpg        the photos of e2e/30-scan-photo.spec.ts
//   scan-barcode.mjpeg      the "barcode" scene (e2e/98-scan-barcode.spec.ts): one still EAN-13, a
//                           product barcode and not a label, drawn with zxing-wasm's writer. A code
//                           entry with a "format" is drawn so (its "width" and "height" are the
//                           symbol with its quiet zones, in clip pixels, as the writer draws it);
//                           an entry with no format is a label's QR code.
//
//   node e2e/fixtures/make-scan-video.mjs [scene or photo name ...]
//
// With names, only those scenes (or photos) are made, and nothing else is written.
//
// Needs ffmpeg on the PATH. The codes and address must match the specs (the
// payload is the upper-cased public base URL, then /I/ and the code, as on a
// printed label, see src/lib/labels/qr.ts). Where each code is drawn comes from
// scan-scenes.json, which the specs read too, so a marker can be checked against
// where the clip really has the code.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { prepareZXingModule, writeBarcode } from "zxing-wasm/writer";

const CODE = "SCAN7K";
const PAYLOAD = `HTTPS://BINDEX.EXAMPLE.COM/I/${CODE}`;
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "scan-label.mjpeg");
const SCENES = JSON.parse(readFileSync(join(HERE, "scan-scenes.json"), "utf8"));
/** Scene or photo names given on the command line: only those are made. */
const ONLY = process.argv.slice(2);

/** The writer's names for the formats a scene may draw (a code entry's "format"). */
const WRITER_FORMATS = {
  ean13: "EAN13",
  ean8: "EAN8",
  upca: "UPCA",
  code128: "Code128",
};

/**
 * One code's picture: a label's QR code (an entry with no format), or a
 * product barcode drawn with zxing-wasm's writer, 3 px a module with its quiet
 * zones, as the scene's width and height say.
 */
async function symbolOf(entry) {
  if (!entry.format) {
    const png = await QRCode.toBuffer(
      `HTTPS://BINDEX.EXAMPLE.COM/I/${entry.code}`,
      {
        errorCorrectionLevel: "M",
        margin: SCENES.quietModules,
        scale: SCENES.scale,
      },
    );
    // PNG header: width and height are big-endian 32-bit numbers at bytes 16 and 20.
    return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  }
  const format = WRITER_FORMATS[entry.format];
  if (!format) throw new Error(`no writer format for ${entry.format}`);
  const wasm = await readFile(
    join(HERE, "../../node_modules/zxing-wasm/dist/writer/zxing_writer.wasm"),
  );
  prepareZXingModule({
    overrides: {
      wasmBinary: wasm.buffer.slice(
        wasm.byteOffset,
        wasm.byteOffset + wasm.byteLength,
      ),
      locateFile: (name, prefix) => prefix + name,
    },
  });
  const written = await writeBarcode(entry.code, {
    format,
    scale: 3,
    addQuietZones: true,
  });
  if (!written.image) {
    throw new Error(`could not draw ${entry.code}: ${written.error}`);
  }
  const png = Buffer.from(await written.image.arrayBuffer());
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== entry.width || height !== entry.height) {
    throw new Error(
      `${entry.code} is drawn ${width} x ${height}, and the scene says ${entry.width} x ${entry.height}`,
    );
  }
  return { png, width, height };
}

/**
 * The overlay options of a code that changes over time: it is drawn only while
 * `t` (seconds) is inside one of its visible windows, and its middle follows its
 * keys, [seconds, x, y], in straight lines (before the first key and after the
 * last it stays where that key puts it). A code with no keys stays at cx, cy.
 */
function timedOverlay(entry, width, height) {
  const keys = entry.keys ?? [[0, entry.cx, entry.cy]];
  const along = (axis) => {
    // Nested if(): the last key's value is the fallback, each segment is a straight line.
    let expression = String(keys.at(-1)[axis]);
    for (let index = keys.length - 2; index >= 0; index--) {
      const [t0, ...from] = keys[index];
      const [t1, ...to] = keys[index + 1];
      const a = from[axis - 1];
      const b = to[axis - 1];
      expression = `if(lt(t,${t1}),${a}+(${b}-${a})*(t-${t0})/(${t1}-${t0}),${expression})`;
    }
    // Before the first key: its place.
    return `if(lt(t,${keys[0][0]}),${keys[0][axis]},${expression})`;
  };
  const visible = (entry.visible ?? [[0, 1e6]])
    .map(([from, to]) => `gte(t,${from})*lt(t,${to})`)
    .join("+");
  const x = `round(${along(1)}-${width / 2})`;
  const y = `round(${along(2)}-${height / 2})`;
  return `x='${x}':y='${y}':eval=frame:enable='${visible}'`;
}

const work = mkdtempSync(join(tmpdir(), "bindex-scan-video-"));
try {
  if (ONLY.length === 0) {
    const png = await QRCode.toBuffer(PAYLOAD, {
      errorCorrectionLevel: "M",
      margin: 4,
      scale: 6,
    });
    writeFileSync(join(work, "qr.png"), png);
    // Two frames (half a second at 4 frames a second; Chrome loops the file), on a white 480 x 360 frame, the QR
    // centred at its own size (6 px a module, 198 px with its quiet zone, so the modules stay sharp). The page
    // reads only what its box shows, which on a 390 px phone is the middle 180 px of this frame's width: the
    // symbol (150 px) has to fit in that.
    execFileSync(
      "ffmpeg",
      [
        ...["-y", "-loglevel", "error", "-loop", "1", "-t", "0.5", "-r", "4"],
        ...["-i", join(work, "qr.png")],
        ...["-vf", "pad=480:360:(ow-iw)/2:(oh-ih)/2:white"],
        // 4:2:0 JPEG frames: Chrome's fake camera shows a green frame for 4:4:4.
        ...[
          "-c:v",
          "mjpeg",
          "-pix_fmt",
          "yuvj420p",
          "-q:v",
          "6",
          "-f",
          "mjpeg",
          OUT,
        ],
      ],
      { stdio: "inherit" },
    );
    console.log(`wrote ${OUT} for ${PAYLOAD}`);
  }

  // The scenes: white frame, each code's QR image overlaid with its centre at (cx, cy).
  const drawn = [];
  for (const [name, scene] of Object.entries(SCENES.scenes)) {
    drawn.push({
      name,
      ...scene,
      frame: scene.frame ?? SCENES.frame,
      kind: "clip",
    });
  }
  for (const [name, photo] of Object.entries(SCENES.photos)) {
    drawn.push({ name, ...photo, kind: "photo" });
  }
  for (const scene of drawn) {
    if (ONLY.length > 0 && !ONLY.includes(scene.name)) continue;
    const inputs = [];
    const chain = [];
    let last = "0:v";
    for (const [index, entry] of scene.codes.entries()) {
      const { png: qr, width, height } = await symbolOf(entry);
      const file = join(work, `${scene.name}-${index}.png`);
      writeFileSync(file, qr);
      inputs.push("-i", file);
      const out = `v${index}`;
      chain.push(
        scene.duration === undefined
          ? `[${last}][${index + 1}:v]overlay=${Math.round(entry.cx - width / 2)}:${Math.round(entry.cy - height / 2)}[${out}]`
          : `[${last}][${index + 1}:v]overlay=${timedOverlay(entry, width, height)}[${out}]`,
      );
      last = out;
    }
    const { width, height } = scene.frame;
    const target = join(HERE, scene.file);
    const common = [
      ...["-y", "-loglevel", "error"],
      ...[
        ...["-f", "lavfi", "-i"],
        scene.duration === undefined
          ? `color=c=white:s=${width}x${height}:r=4:d=0.5`
          : `color=c=white:s=${width}x${height}:r=30:d=${scene.duration}`,
      ],
      ...inputs,
      ...["-filter_complex", chain.join(";")],
      ...["-map", `[${last}]`],
      ...["-pix_fmt", "yuvj420p"],
    ];
    execFileSync(
      "ffmpeg",
      scene.kind === "clip"
        ? [
            ...common,
            // Many frames: a lower quality keeps the file small enough to commit.
            ...[
              "-c:v",
              "mjpeg",
              "-q:v",
              scene.duration === undefined ? "2" : "5",
            ],
            ...["-f", "mjpeg", target],
          ]
        : [...common, ...["-frames:v", "1", "-q:v", "2", target]],
      { stdio: "inherit" },
    );
    console.log(
      `wrote ${target} for ${scene.codes.map((c) => c.code).join(", ")}`,
    );
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
