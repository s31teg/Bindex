// @ts-check
/**
 * Binary STL: an 80-byte header, a 32-bit triangle count, then 50 bytes per
 * triangle (a normal, three corners as 32-bit floats, a two-byte attribute of
 * zero). Millimetres. No imports: this runs in the page and in Node.
 */

/** @typedef {{ positions: ArrayLike<number>; indices: ArrayLike<number> }} TriangleMesh */

/** Bytes in the header. */
export const STL_HEADER_BYTES = 80;
/** Bytes per triangle. */
export const STL_TRIANGLE_BYTES = 50;

/**
 * The size of the six numbers a mesh's bounding box gives, as words for the
 * header: "53.4 x 36.6 x 39.5 mm".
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
 * Write a mesh as a binary STL.
 *
 * The header says what the file is and its size (it never starts with the
 * word "solid", which some programs take for a text file). Pass `label` to
 * name the size yourself, such as "53.4 x 36.6 x 39.5 mm"; otherwise it is
 * the mesh's bounding box. Normals are worked out from the corners.
 *
 * @param {TriangleMesh} mesh
 * @param {string} [label]
 * @returns {Uint8Array}
 */
export function writeStl(mesh, label) {
  const count = mesh.indices.length / 3;
  const bytes = new Uint8Array(
    STL_HEADER_BYTES + 4 + count * STL_TRIANGLE_BYTES,
  );
  const view = new DataView(bytes.buffer);

  const text = `Bindex scoop insert, ${label ?? sizeOf(mesh)}, binary STL in mm`;
  for (let i = 0; i < Math.min(text.length, STL_HEADER_BYTES); i++) {
    const code = text.charCodeAt(i);
    bytes[i] = code < 128 ? code : 63; // ASCII only
  }
  view.setUint32(STL_HEADER_BYTES, count, true);

  const p = mesh.positions;
  let at = STL_HEADER_BYTES + 4;
  for (let t = 0; t < count; t++) {
    const a = mesh.indices[3 * t] * 3;
    const b = mesh.indices[3 * t + 1] * 3;
    const c = mesh.indices[3 * t + 2] * 3;
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length > 0) {
      nx /= length;
      ny /= length;
      nz /= length;
    }
    for (const value of [
      nx,
      ny,
      nz,
      p[a],
      p[a + 1],
      p[a + 2],
      p[b],
      p[b + 1],
      p[b + 2],
      p[c],
      p[c + 1],
      p[c + 2],
    ]) {
      view.setFloat32(at, value, true);
      at += 4;
    }
    at += 2; // the attribute bytes stay zero
  }
  return bytes;
}
