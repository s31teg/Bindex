// @ts-check
/**
 * A 3MF package: a zip, stored without compression, of three small files
 * ([Content_Types].xml, _rels/.rels and 3D/3dmodel.model). Millimetres. The
 * zip is written by hand (with the CRC-32 of each file). No imports: this runs
 * in the page and in Node.
 */

/** @typedef {{ positions: ArrayLike<number>; indices: ArrayLike<number> }} TriangleMesh */

const encoder = new TextEncoder();

/** @type {Uint32Array | null} */
let crcTable = null;

/**
 * CRC-32 (the zip one, polynomial 0xEDB88320) of some bytes.
 * @param {Uint8Array} data
 * @returns {number}  An unsigned 32-bit number.
 */
export function crc32(data) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * A zip archive with every file stored (no compression). Names are written as
 * UTF-8. The time stamps are fixed (1 January 1980), so the same files always
 * give the same bytes.
 * @param {{ name: string; data: Uint8Array }[]} files
 * @returns {Uint8Array}
 */
export function zipStore(files) {
  const entries = files.map((file) => ({
    name: encoder.encode(file.name),
    data: file.data,
    crc: crc32(file.data),
    offset: 0,
  }));
  let size = 22;
  for (const e of entries)
    size += 30 + e.name.length + e.data.length + 46 + e.name.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  const FLAGS = 0x0800; // names are UTF-8

  for (const e of entries) {
    e.offset = at;
    view.setUint32(at, 0x04034b50, true); // local file header
    view.setUint16(at + 4, 20, true); // version needed
    view.setUint16(at + 6, FLAGS, true);
    view.setUint16(at + 8, 0, true); // stored
    view.setUint16(at + 10, DOS_TIME, true);
    view.setUint16(at + 12, DOS_DATE, true);
    view.setUint32(at + 14, e.crc, true);
    view.setUint32(at + 18, e.data.length, true); // compressed size
    view.setUint32(at + 22, e.data.length, true); // uncompressed size
    view.setUint16(at + 26, e.name.length, true);
    view.setUint16(at + 28, 0, true); // no extra field
    out.set(e.name, at + 30);
    out.set(e.data, at + 30 + e.name.length);
    at += 30 + e.name.length + e.data.length;
  }
  const directoryStart = at;
  for (const e of entries) {
    view.setUint32(at, 0x02014b50, true); // central directory header
    view.setUint16(at + 4, 20, true); // made by
    view.setUint16(at + 6, 20, true); // version needed
    view.setUint16(at + 8, FLAGS, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, DOS_TIME, true);
    view.setUint16(at + 14, DOS_DATE, true);
    view.setUint32(at + 16, e.crc, true);
    view.setUint32(at + 20, e.data.length, true);
    view.setUint32(at + 24, e.data.length, true);
    view.setUint16(at + 28, e.name.length, true);
    view.setUint16(at + 30, 0, true); // extra field
    view.setUint16(at + 32, 0, true); // comment
    view.setUint16(at + 34, 0, true); // disk number
    view.setUint16(at + 36, 0, true); // internal attributes
    view.setUint32(at + 38, 0, true); // external attributes
    view.setUint32(at + 42, e.offset, true);
    out.set(e.name, at + 46);
    at += 46 + e.name.length;
  }
  view.setUint32(at, 0x06054b50, true); // end of central directory
  view.setUint16(at + 4, 0, true);
  view.setUint16(at + 6, 0, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - directoryStart, true);
  view.setUint32(at + 16, directoryStart, true);
  view.setUint16(at + 20, 0, true); // no comment
  return out;
}

/** @param {string} text */
function escapeXml(text) {
  return text.replace(/[<>&"']/g, (ch) => {
    switch (ch) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });
}

/**
 * A coordinate as text: six decimals at most, no trailing zeros.
 * @param {number} n
 */
function num(n) {
  const text = n.toFixed(6);
  const trimmed = text.replace(/\.?0+$/, "");
  return trimmed === "-0" || trimmed === "" ? "0" : trimmed;
}

/**
 * The size of a mesh's bounding box as words, such as "53.4 x 36.6 x 39.5 mm".
 * @param {TriangleMesh} mesh
 */
function sizeOf(mesh) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], mesh.positions[i + k]);
      hi[k] = Math.max(hi[k], mesh.positions[i + k]);
    }
  }
  const words = [0, 1, 2].map((k) =>
    String(Math.round((hi[k] - lo[k]) * 100) / 100),
  );
  return `${words.join(" x ")} mm`;
}

/**
 * The text of 3D/3dmodel.model.
 * @param {TriangleMesh} mesh
 * @param {string} name  The object's name.
 */
function modelXml(mesh, name) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    `<metadata name="Title">${escapeXml(name)}</metadata>`,
    '<metadata name="Application">Bindex scoop insert generator</metadata>',
    "<resources>",
    `<object id="1" type="model" name="${escapeXml(name)}">`,
    "<mesh>",
    "<vertices>",
  ];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    lines.push(
      `<vertex x="${num(p[i])}" y="${num(p[i + 1])}" z="${num(p[i + 2])}"/>`,
    );
  }
  lines.push("</vertices>", "<triangles>");
  const ix = mesh.indices;
  for (let t = 0; t < ix.length; t += 3) {
    lines.push(`<triangle v1="${ix[t]}" v2="${ix[t + 1]}" v3="${ix[t + 2]}"/>`);
  }
  lines.push(
    "</triangles>",
    "</mesh>",
    "</object>",
    "</resources>",
    '<build><item objectid="1"/></build>',
    "</model>",
    "",
  );
  return lines.join("\n");
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;

/**
 * Write a mesh as a 3MF package (a zip, stored without compression, of
 * [Content_Types].xml, _rels/.rels and 3D/3dmodel.model), in millimetres.
 *
 * The object is named after its size. Pass `label` to name the size yourself,
 * such as "53.4 x 36.6 x 39.5 mm"; otherwise it is the mesh's bounding box.
 *
 * @param {TriangleMesh} mesh
 * @param {string} [label]
 * @returns {Uint8Array}
 */
export function writeThreeMf(mesh, label) {
  const name = `Scoop insert ${label ?? sizeOf(mesh)}`;
  return zipStore([
    { name: "[Content_Types].xml", data: encoder.encode(CONTENT_TYPES) },
    { name: "_rels/.rels", data: encoder.encode(ROOT_RELS) },
    { name: "3D/3dmodel.model", data: encoder.encode(modelXml(mesh, name)) },
  ]);
}
