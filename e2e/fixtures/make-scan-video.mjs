// Regenerates the fixtures of the live-scanner specs:
//
//   scan-label.mjpeg        the "camera" of e2e/17-scan-camera.spec.ts: a short MJPEG
//                           clip of one label QR code (Chrome plays it back as a fake webcam)
//   scan-*.mjpeg            one clip per scene of scan-scenes.json (e2e/27, 28, 29): several
//                           labels at known places on a white 1920 x 1080 frame
//   scan-photo-*.jpg        the photos of e2e/30-scan-photo.spec.ts
//
//   node e2e/fixtures/make-scan-video.mjs
//
// Needs ffmpeg on the PATH. The codes and address must match the specs (the
// payload is the upper-cased public base URL, then /I/ and the code, as on a
// printed label, see src/lib/labels/qr.ts). Where each code is drawn comes from
// scan-scenes.json, which the specs read too, so a marker can be checked against
// where the clip really has the code.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";

const CODE = "SCAN7K";
const PAYLOAD = `HTTPS://BINDEX.EXAMPLE.COM/I/${CODE}`;
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "scan-label.mjpeg");
const SCENES = JSON.parse(readFileSync(join(HERE, "scan-scenes.json"), "utf8"));

const work = mkdtempSync(join(tmpdir(), "bindex-scan-video-"));
try {
  const png = await QRCode.toBuffer(PAYLOAD, {
    errorCorrectionLevel: "M",
    margin: 4,
    scale: 8,
  });
  writeFileSync(join(work, "qr.png"), png);
  // Two frames (half a second at 4 frames a second; Chrome loops the file), on a white 480 x 360 frame, QR centred
  // and shown at an integer scale so the modules stay sharp.
  execFileSync(
    "ffmpeg",
    [
      ...["-y", "-loglevel", "error", "-loop", "1", "-t", "0.5", "-r", "4"],
      ...["-i", join(work, "qr.png")],
      ...["-vf", "scale=-1:360:flags=neighbor,pad=480:360:(ow-iw)/2:0:white"],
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

  // The scenes: white frame, each code's QR image overlaid with its centre at (cx, cy).
  const drawn = [];
  for (const [name, scene] of Object.entries(SCENES.scenes)) {
    drawn.push({ name, ...scene, frame: SCENES.frame, kind: "clip" });
  }
  for (const [name, photo] of Object.entries(SCENES.photos)) {
    drawn.push({ name, ...photo, kind: "photo" });
  }
  for (const scene of drawn) {
    const inputs = [];
    const chain = [];
    let last = "0:v";
    for (const [index, entry] of scene.codes.entries()) {
      const qr = await QRCode.toBuffer(
        `HTTPS://BINDEX.EXAMPLE.COM/I/${entry.code}`,
        {
          errorCorrectionLevel: "M",
          margin: SCENES.quietModules,
          scale: SCENES.scale,
        },
      );
      const file = join(work, `${scene.name}-${index}.png`);
      writeFileSync(file, qr);
      // PNG header: width and height are big-endian 32-bit numbers at bytes 16 and 20.
      const width = qr.readUInt32BE(16);
      const height = qr.readUInt32BE(20);
      inputs.push("-i", file);
      const out = `v${index}`;
      chain.push(
        `[${last}][${index + 1}:v]overlay=${Math.round(entry.cx - width / 2)}:${Math.round(entry.cy - height / 2)}[${out}]`,
      );
      last = out;
    }
    const { width, height } = scene.frame;
    const target = join(HERE, scene.file);
    const common = [
      ...["-y", "-loglevel", "error"],
      ...["-f", "lavfi", "-i", `color=c=white:s=${width}x${height}:r=4:d=0.5`],
      ...inputs,
      ...["-filter_complex", chain.join(";")],
      ...["-map", `[${last}]`],
      ...["-pix_fmt", "yuvj420p"],
    ];
    execFileSync(
      "ffmpeg",
      scene.kind === "clip"
        ? [...common, ...["-c:v", "mjpeg", "-q:v", "2", "-f", "mjpeg", target]]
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
