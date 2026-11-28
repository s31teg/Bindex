import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 as nodeCrc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildMesh, measureMesh } from "../site/insert/geometry.js";
import { dimensionsText } from "../site/insert/params.js";
import {
  STL_HEADER_BYTES,
  STL_TRIANGLE_BYTES,
  writeStl,
} from "../site/insert/stl.js";
import { crc32, writeThreeMf, zipStore } from "../site/insert/threemf.js";
import { checkMesh, isClean, signedVolume } from "./helpers/mesh-check";

const mesh = buildMesh({});
const label = dimensionsText(mesh.values);
const decoder = new TextDecoder();

describe("binary STL", () => {
  const bytes = writeStl(mesh, label);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  it("is 84 bytes plus 50 per triangle, with the count in the header", () => {
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(STL_HEADER_BYTES).toBe(80);
    expect(STL_TRIANGLE_BYTES).toBe(50);
    expect(bytes.length).toBe(84 + 50 * mesh.triangleCount);
    expect(view.getUint32(80, true)).toBe(mesh.triangleCount);
  });

  it("has an 80-byte header that says what the file is and its size, and is not mistaken for text", () => {
    const header = decoder.decode(bytes.subarray(0, 80));
    expect(
      header.startsWith("Bindex scoop insert, 53.4 x 36.6 x 39.5 mm"),
    ).toBe(true);
    expect(header.startsWith("solid")).toBe(false);
    for (let i = 0; i < 80; i++) expect(bytes[i]).toBeLessThan(128);
    // Without a label the size is the mesh's own box.
    const plain = decoder.decode(writeStl(mesh).subarray(0, 80));
    expect(plain.startsWith("Bindex scoop insert, 53.4 x 36.6 x 39.5 mm")).toBe(
      true,
    );
  });

  it("reads back as the same triangles, with unit normals that point out, and the same volume", () => {
    const count = view.getUint32(80, true);
    const soup: number[] = [];
    let at = 84;
    for (let t = 0; t < count; t++) {
      const f = (k: number) => view.getFloat32(at + 4 * k, true);
      const n = [f(0), f(1), f(2)];
      const corners = [3, 4, 5, 6, 7, 8, 9, 10, 11].map(f);
      expect(view.getUint16(at + 48, true)).toBe(0);
      // The same corners as the mesh, to float precision.
      for (let k = 0; k < 3; k++) {
        const v = mesh.indices[3 * t + k];
        for (let c = 0; c < 3; c++) {
          expect(corners[3 * k + c]).toBe(
            Math.fround(mesh.positions[3 * v + c]),
          );
        }
      }
      // The normal is the right-hand normal of the corners.
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = corners;
      const ux = bx - ax;
      const uy = by - ay;
      const uz = bz - az;
      const vx = cx - ax;
      const vy = cy - ay;
      const vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz);
      expect(Math.hypot(...n)).toBeCloseTo(1, 5);
      expect(
        n[0] * (nx / length) + n[1] * (ny / length) + n[2] * (nz / length),
      ).toBeGreaterThan(0.99999);
      soup.push(...corners);
      at += 50;
    }
    expect(at).toBe(bytes.length);
    const indices = Array.from({ length: soup.length / 3 }, (_, i) => i);
    const volume = signedVolume({ positions: soup, indices });
    expect(Math.abs(volume / measureMesh(mesh).volume - 1)).toBeLessThan(1e-6);
  });

  it("is the same bytes every time", () => {
    expect(Buffer.from(writeStl(mesh, label)).equals(Buffer.from(bytes))).toBe(
      true,
    );
  });
});

/** The zip, read back by hand: a local header, data, central directory and end record per file. */
function readZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last 22 bytes (no comment).
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const entries = view.getUint16(end + 10, true);
  expect(view.getUint16(end + 8, true)).toBe(entries);
  const directorySize = view.getUint32(end + 12, true);
  const directoryStart = view.getUint32(end + 16, true);
  expect(directoryStart + directorySize).toBe(end);
  const files: { name: string; data: Uint8Array; crc: number }[] = [];
  let at = directoryStart;
  for (let i = 0; i < entries; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    expect(method).toBe(0); // stored
    expect(compressed).toBe(size);
    // The local header agrees with the directory.
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    expect(view.getUint16(offset + 8, true)).toBe(0);
    expect(view.getUint32(offset + 14, true)).toBe(crc);
    expect(view.getUint32(offset + 18, true)).toBe(size);
    expect(view.getUint32(offset + 22, true)).toBe(size);
    const localName = view.getUint16(offset + 26, true);
    const localExtra = view.getUint16(offset + 28, true);
    expect(
      decoder.decode(bytes.subarray(offset + 30, offset + 30 + localName)),
    ).toBe(name);
    const start = offset + 30 + localName + localExtra;
    const data = bytes.subarray(start, start + size);
    files.push({ name, data, crc });
    at += 46 + nameLength + extraLength + commentLength;
  }
  expect(at).toBe(end);
  return files;
}

/** A small check that a piece of XML is well formed: tags nest, attributes are quoted, entities are known. */
function assertWellFormedXml(text: string) {
  expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  const body = text.replace(/^<\?xml[^>]*\?>/, "");
  const stack: string[] = [];
  let roots = 0;
  const tag =
    /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"<]*")*)\s*(\/?)>/y;
  let i = 0;
  while (i < body.length) {
    if (body[i] === "<") {
      tag.lastIndex = i;
      const m = tag.exec(body);
      if (!m) throw new Error(`bad tag at ${i}: ${body.slice(i, i + 60)}`);
      const [whole, closing, name, , selfClosing] = m;
      if (closing) {
        expect(stack.pop(), `closing ${name}`).toBe(name);
      } else {
        if (stack.length === 0) roots++;
        if (!selfClosing) stack.push(name);
      }
      i += whole.length;
    } else {
      const next = body.indexOf("<", i);
      const textRun = body.slice(i, next < 0 ? body.length : next);
      if (stack.length === 0) expect(textRun.trim()).toBe("");
      for (const ref of textRun.match(/&[^;\s]*;?/g) ?? []) {
        expect(ref).toMatch(/^&(amp|lt|gt|quot|apos);$/);
      }
      expect(textRun).not.toContain("<");
      i = next < 0 ? body.length : next;
    }
  }
  expect(stack).toEqual([]);
  expect(roots).toBe(1);
}

describe("3MF", () => {
  const bytes = writeThreeMf(mesh, label);
  const files = readZip(bytes);

  it("is a zip with the three files, stored, with sizes and CRC-32 that check out", () => {
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(files.map((f) => f.name)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "3D/3dmodel.model",
    ]);
    for (const f of files) {
      // Recomputed here with Node's own CRC-32, and with the module's.
      expect(f.crc).toBe(nodeCrc32(f.data));
      expect(f.crc).toBe(crc32(f.data));
    }
  });

  it("computes the CRC-32 of the standard check string", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it("holds well-formed XML", () => {
    for (const f of files) assertWellFormedXml(decoder.decode(f.data));
  });

  it("names the parts the way a 3MF reader expects", () => {
    const types = decoder.decode(files[0].data);
    expect(types).toContain('Extension="rels"');
    expect(types).toContain('Extension="model"');
    expect(types).toContain(
      "application/vnd.ms-package.3dmanufacturing-3dmodel+xml",
    );
    const rels = decoder.decode(files[1].data);
    expect(rels).toContain('Target="/3D/3dmodel.model"');
    expect(rels).toContain(
      "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel",
    );
  });

  it("has the model in millimetres, one object named after its size, and builds it", () => {
    const model = decoder.decode(files[2].data);
    expect(model).toContain('unit="millimeter"');
    expect(model).toContain(
      'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"',
    );
    expect(model).toContain('name="Scoop insert 53.4 x 36.6 x 39.5 mm"');
    expect(model.match(/<object /g)).toHaveLength(1);
    expect(model).toContain('<item objectid="1"/>');
  });

  it("reads back as the same mesh", () => {
    const model = decoder.decode(files[2].data);
    const vertices = [
      ...model.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g),
    ];
    const triangles = [
      ...model.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g),
    ];
    expect(vertices).toHaveLength(mesh.vertexCount);
    expect(triangles).toHaveLength(mesh.triangleCount);
    const positions = new Float64Array(vertices.length * 3);
    vertices.forEach((m, i) => {
      for (let k = 0; k < 3; k++) {
        positions[3 * i + k] = Number(m[k + 1]);
        expect(
          Math.abs(positions[3 * i + k] - mesh.positions[3 * i + k]),
        ).toBeLessThan(5e-7);
      }
    });
    const indices = new Uint32Array(triangles.length * 3);
    triangles.forEach((m, t) => {
      for (let k = 0; k < 3; k++) indices[3 * t + k] = Number(m[k + 1]);
    });
    expect(Array.from(indices)).toEqual(Array.from(mesh.indices));
    // And it is still one closed, outward surface with the same volume.
    expect(isClean(checkMesh({ positions, indices }))).toBe(true);
    expect(
      Math.abs(
        signedVolume({ positions, indices }) / measureMesh(mesh).volume - 1,
      ),
    ).toBeLessThan(1e-6);
  });

  it("escapes a name that holds markup", () => {
    const odd = writeThreeMf(mesh, 'a<b> & "c"');
    const model = decoder.decode(readZip(odd)[2].data);
    assertWellFormedXml(model);
    expect(model).toContain(
      'name="Scoop insert a&lt;b&gt; &amp; &quot;c&quot;"',
    );
  });

  it("is the same bytes every time (no time stamps)", () => {
    expect(
      Buffer.from(writeThreeMf(mesh, label)).equals(Buffer.from(bytes)),
    ).toBe(true);
  });

  it("is listed and tested without error by unzip, when it is on this machine", () => {
    const probe = spawnSync("unzip", ["-v"], { encoding: "utf8" });
    if (probe.error || probe.status === null) return; // no unzip here
    const dir = mkdtempSync(join(tmpdir(), "bindex-3mf-"));
    try {
      const file = join(dir, "insert.3mf");
      writeFileSync(file, bytes);
      const list = spawnSync("unzip", ["-l", file], { encoding: "utf8" });
      expect(list.status, list.stderr).toBe(0);
      for (const name of [
        "[Content_Types].xml",
        "_rels/.rels",
        "3D/3dmodel.model",
      ]) {
        expect(list.stdout).toContain(name);
      }
      expect(list.stdout).toContain("3 files");
      const test = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
      expect(test.status, test.stdout + test.stderr).toBe(0);
      expect(test.stdout).toContain("No errors detected");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("zips any files stored, with names in UTF-8", () => {
    const zip = zipStore([
      { name: "a.txt", data: new TextEncoder().encode("hello") },
      { name: "dir/é.txt", data: new Uint8Array(0) },
    ]);
    const back = readZip(zip);
    expect(back.map((f) => f.name)).toEqual(["a.txt", "dir/é.txt"]);
    expect(decoder.decode(back[0].data)).toBe("hello");
    expect(back[1].data).toHaveLength(0);
  });
});
