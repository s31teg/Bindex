// @ts-check
/**
 * A small WebGL viewer for one mesh, written for this page: shaded with
 * smooth normals except across sharp edges, the sharp edges drawn as thin
 * lines, optionally the bin round it as a faint outline. Turn it by dragging,
 * zoom by pinch, wheel, the two buttons or the keys, or jump to a fixed view.
 *
 * `prepareMesh` and the camera maths are plain functions that run in Node too
 * (the tests use them); only `createViewer` touches the page. Axes as in the
 * mesh: X side to side, Y front to back, Z up.
 */

/** @typedef {{ positions: ArrayLike<number>; indices: ArrayLike<number> }} TriangleMesh */

/**
 * @typedef {Object} Prepared
 * @property {Float32Array} positions  Three corners per triangle, x y z each (not shared).
 * @property {Float32Array} normals    One normal per corner.
 * @property {Float32Array} edges      Two ends per sharp edge, x y z each.
 * @property {number} triangleCount
 * @property {number} edgeCount
 * @property {number[]} min
 * @property {number[]} max
 */

/** An edge or a shading seam appears where two faces meet at more than this angle. */
const CREASE_DEGREES = 30;

/**
 * Turn a welded, indexed mesh into what the GPU draws: corners that are not
 * shared, a normal for each corner (the average of the faces round that point
 * that lie within the crease angle of this one, weighted by the angle each
 * has there) and the list of sharp edges.
 *
 * @param {TriangleMesh} mesh
 * @param {number} [creaseDegrees]
 * @returns {Prepared}
 */
export function prepareMesh(mesh, creaseDegrees = CREASE_DEGREES) {
  const pos = mesh.positions;
  const idx = mesh.indices;
  const triangleCount = Math.floor(idx.length / 3);
  const vertexCount = Math.floor(pos.length / 3);
  const cosCrease = Math.cos((creaseDegrees * Math.PI) / 180);

  const face = new Float64Array(triangleCount * 3);
  const angle = new Float64Array(triangleCount * 3);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i + k]);
      max[k] = Math.max(max[k], pos[i + k]);
    }
  }

  // Face normals and the angle of each corner.
  for (let t = 0; t < triangleCount; t++) {
    const a = idx[3 * t] * 3;
    const b = idx[3 * t + 1] * 3;
    const c = idx[3 * t + 2] * 3;
    const corners = [a, b, c];
    const ux = pos[b] - pos[a];
    const uy = pos[b + 1] - pos[a + 1];
    const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a];
    const vy = pos[c + 1] - pos[a + 1];
    const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 0) {
      face[3 * t] = nx / len;
      face[3 * t + 1] = ny / len;
      face[3 * t + 2] = nz / len;
    }
    for (let k = 0; k < 3; k++) {
      const p = corners[k];
      const q = corners[(k + 1) % 3];
      const r = corners[(k + 2) % 3];
      const e1x = pos[q] - pos[p];
      const e1y = pos[q + 1] - pos[p + 1];
      const e1z = pos[q + 2] - pos[p + 2];
      const e2x = pos[r] - pos[p];
      const e2y = pos[r + 1] - pos[p + 1];
      const e2z = pos[r + 2] - pos[p + 2];
      const cross = Math.hypot(
        e1y * e2z - e1z * e2y,
        e1z * e2x - e1x * e2z,
        e1x * e2y - e1y * e2x,
      );
      angle[3 * t + k] = Math.atan2(cross, e1x * e2x + e1y * e2y + e1z * e2z);
    }
  }

  // The corners at each vertex, as a flat list.
  const start = new Uint32Array(vertexCount + 1);
  for (let k = 0; k < idx.length; k++) start[idx[k] + 1]++;
  for (let v = 0; v < vertexCount; v++) start[v + 1] += start[v];
  const fill = start.slice(0, vertexCount);
  const at = new Uint32Array(idx.length);
  for (let k = 0; k < idx.length; k++) at[fill[idx[k]]++] = k;

  const positions = new Float32Array(triangleCount * 9);
  const normals = new Float32Array(triangleCount * 9);
  for (let k = 0; k < triangleCount * 3; k++) {
    const t = Math.floor(k / 3);
    const v = idx[k];
    positions[3 * k] = pos[3 * v];
    positions[3 * k + 1] = pos[3 * v + 1];
    positions[3 * k + 2] = pos[3 * v + 2];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let j = start[v]; j < start[v + 1]; j++) {
      const other = at[j];
      const s = Math.floor(other / 3);
      const dot =
        face[3 * t] * face[3 * s] +
        face[3 * t + 1] * face[3 * s + 1] +
        face[3 * t + 2] * face[3 * s + 2];
      if (dot < cosCrease) continue;
      const w = angle[other];
      sx += face[3 * s] * w;
      sy += face[3 * s + 1] * w;
      sz += face[3 * s + 2] * w;
    }
    const len = Math.hypot(sx, sy, sz);
    if (len > 0) {
      normals[3 * k] = sx / len;
      normals[3 * k + 1] = sy / len;
      normals[3 * k + 2] = sz / len;
    } else {
      normals[3 * k] = face[3 * t];
      normals[3 * k + 1] = face[3 * t + 1];
      normals[3 * k + 2] = face[3 * t + 2];
    }
  }

  // Sharp edges: an edge with a triangle on each side whose normals differ
  // by more than the crease angle.
  /** @type {Map<number, number>} */
  const first = new Map();
  /** @type {number[]} */
  const lines = [];
  for (let t = 0; t < triangleCount; t++) {
    for (let k = 0; k < 3; k++) {
      const a = idx[3 * t + k];
      const b = idx[3 * t + ((k + 1) % 3)];
      const key = Math.min(a, b) * vertexCount + Math.max(a, b);
      const other = first.get(key);
      if (other === undefined) {
        first.set(key, t);
        continue;
      }
      first.delete(key);
      const dot =
        face[3 * t] * face[3 * other] +
        face[3 * t + 1] * face[3 * other + 1] +
        face[3 * t + 2] * face[3 * other + 2];
      if (dot < cosCrease) {
        lines.push(
          pos[3 * a],
          pos[3 * a + 1],
          pos[3 * a + 2],
          pos[3 * b],
          pos[3 * b + 1],
          pos[3 * b + 2],
        );
      }
    }
  }

  return {
    positions,
    normals,
    edges: new Float32Array(lines),
    triangleCount,
    edgeCount: lines.length / 6,
    min,
    max,
  };
}

/**
 * The twelve edges of a box as line ends, x y z each.
 * @param {number} x0 @param {number} x1 @param {number} y0
 * @param {number} y1 @param {number} z0 @param {number} z1
 * @returns {number[]}
 */
function boxEdges(x0, x1, y0, y1, z0, z1) {
  const c = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const pairs = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  return pairs.flatMap(([a, b]) => [...c[a], ...c[b]]);
}

/**
 * The bin round the insert as line ends: the inside of the compartment and
 * the outside of its walls (the top is open, so the walls end at the rim).
 * @param {{ box_in_w: number; box_in_d: number; box_in_h: number; ref_wall: number }} v
 * @returns {Float32Array}
 */
export function binOutline(v) {
  const w = v.ref_wall;
  const hw = v.box_in_w / 2;
  const lines = boxEdges(-hw, hw, 0, v.box_in_d, 0, v.box_in_h);
  if (w > 0) {
    lines.push(
      ...boxEdges(-hw - w, hw + w, -w, v.box_in_d + w, -w, v.box_in_h),
    );
  }
  return new Float32Array(lines);
}

/** The fixed views: the camera's turn about Z and its height angle, in radians. */
export const VIEWS = {
  front: { yaw: (-38 * Math.PI) / 180, pitch: (26 * Math.PI) / 180 },
  back: { yaw: (142 * Math.PI) / 180, pitch: (26 * Math.PI) / 180 },
  top: { yaw: 0, pitch: (89.5 * Math.PI) / 180 },
  side: { yaw: Math.PI / 2, pitch: 0 },
};

/** Vertical field of view, radians. */
const FOV = (32 * Math.PI) / 180;
const MAX_PITCH = (89.5 * Math.PI) / 180;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;

/**
 * Where the camera is, for a turn, a height angle, a distance and a target.
 * Yaw 0 looks at the front wall from the front; a positive yaw moves the
 * camera round to the +X side.
 * @param {number} yaw @param {number} pitch @param {number} distance
 * @param {number[]} target
 * @returns {number[]}
 */
export function cameraPosition(yaw, pitch, distance, target) {
  return [
    target[0] + distance * Math.sin(yaw) * Math.cos(pitch),
    target[1] - distance * Math.cos(yaw) * Math.cos(pitch),
    target[2] + distance * Math.sin(pitch),
  ];
}

/**
 * How far the camera must be for a sphere to fill the view without being cut.
 * @param {number} radius @param {number} aspect  Width over height.
 */
export function fitDistance(radius, aspect) {
  const half = Math.atan(Math.tan(FOV / 2) * Math.min(1, aspect));
  return (radius / Math.sin(half)) * 1.04;
}

/**
 * @param {number} aspect @param {number} near @param {number} far
 * @returns {Float32Array} Column-major.
 */
function perspective(aspect, near, far) {
  const f = 1 / Math.tan(FOV / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

/**
 * @param {number[]} eye @param {number[]} target
 * @returns {Float32Array} Column-major, Z up.
 */
function lookAt(eye, target) {
  const norm = (/** @type {number[]} */ v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (/** @type {number[]} */ a, /** @type {number[]} */ b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const f = norm([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  const s = norm(cross(f, [0, 0, 1]));
  const u = cross(s, f);
  const m = new Float32Array(16);
  m[0] = s[0];
  m[1] = u[0];
  m[2] = -f[0];
  m[4] = s[1];
  m[5] = u[1];
  m[6] = -f[1];
  m[8] = s[2];
  m[9] = u[2];
  m[10] = -f[2];
  m[12] = -(s[0] * eye[0] + s[1] * eye[1] + s[2] * eye[2]);
  m[13] = -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]);
  m[14] = f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2];
  m[15] = 1;
  return m;
}

/**
 * @param {Float32Array} a @param {Float32Array} b
 * @returns {Float32Array} a * b, column-major.
 */
function multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

const MESH_VERTEX = `
attribute vec3 aPos;
attribute vec3 aNor;
uniform mat4 uViewProj;
uniform mat3 uViewRot;
varying vec3 vN;
void main() {
  vN = uViewRot * aNor;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const MESH_FRAGMENT = `
precision mediump float;
uniform vec3 uColor;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  float key = max(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0);
  float fill = max(dot(n, normalize(vec3(0.7, -0.15, 0.45))), 0.0);
  float rim = max(dot(n, vec3(0.0, 0.0, 1.0)), 0.0);
  float light = 0.34 + 0.6 * key + 0.2 * fill + 0.06 * rim;
  gl_FragColor = vec4(uColor * light, 1.0);
}`;

const LINE_VERTEX = `
attribute vec3 aPos;
uniform mat4 uViewProj;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const LINE_FRAGMENT = `
precision mediump float;
uniform vec4 uColor;
void main() {
  gl_FragColor = vec4(uColor.rgb * uColor.a, uColor.a);
}`;

/**
 * @typedef {Object} ViewerColours
 * @property {number[]} solid  The insert, r g b 0 to 1.
 * @property {number[]} edge   Its sharp edges, r g b a.
 * @property {number[]} bin    The bin outline, r g b a.
 */

/**
 * @typedef {Object} Viewer
 * @property {(mesh: TriangleMesh) => void} setMesh
 * @property {(bin: { box_in_w: number; box_in_d: number; box_in_h: number; ref_wall: number } | null) => void} setBin
 * @property {(colours: ViewerColours) => void} setColours
 * @property {(name: keyof typeof VIEWS) => void} setView
 * @property {(factor: number) => void} zoomBy
 * @property {() => string} getView  A view's name, or "custom" once it has been turned or zoomed.
 * @property {(callback: (view: string) => void) => void} onViewChange
 */

/**
 * Start a viewer on a canvas. Returns null when the browser cannot give a
 * WebGL context. `reserveBottom` is a strip along the bottom of the canvas,
 * in CSS pixels, that the picture keeps clear of (the page lays buttons over
 * it).
 * @param {HTMLCanvasElement} canvas
 * @param {{ reserveBottom?: number }} [options]
 * @returns {Viewer | null}
 */
export function createViewer(canvas, options = {}) {
  /** @type {WebGLRenderingContext | null} */
  let gl = null;
  try {
    gl =
      /** @type {WebGLRenderingContext | null} */ (
        canvas.getContext("webgl", {
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
        })
      ) ||
      /** @type {WebGLRenderingContext | null} */ (
        canvas.getContext("experimental-webgl", { preserveDrawingBuffer: true })
      );
  } catch {
    gl = null;
  }
  if (!gl) return null;

  /** @type {Prepared | null} */
  let prepared = null;
  /** @type {Float32Array} */
  let binLines = new Float32Array(0);
  /** @type {ViewerColours} */
  let colours = {
    solid: [0.7, 0.72, 0.76],
    edge: [0.05, 0.06, 0.07, 0.8],
    bin: [0.4, 0.4, 0.45, 0.5],
  };
  let yaw = VIEWS.back.yaw;
  let pitch = VIEWS.back.pitch;
  let zoom = 1;
  let viewName = "back";
  /** @type {(view: string) => void} */
  let notify = () => {};
  let queued = false;

  /** @type {{ mesh: WebGLProgram; line: WebGLProgram; buffers: Record<string, WebGLBuffer> } | null} */
  let gpu = null;

  /**
   * @param {WebGLRenderingContext} g
   * @param {string} vertex @param {string} fragment
   */
  function program(g, vertex, fragment) {
    const make = (/** @type {number} */ type, /** @type {string} */ src) => {
      const shader = /** @type {WebGLShader} */ (g.createShader(type));
      g.shaderSource(shader, src);
      g.compileShader(shader);
      return shader;
    };
    const p = /** @type {WebGLProgram} */ (g.createProgram());
    g.attachShader(p, make(g.VERTEX_SHADER, vertex));
    g.attachShader(p, make(g.FRAGMENT_SHADER, fragment));
    g.linkProgram(p);
    return p;
  }

  function initGpu() {
    const g = /** @type {WebGLRenderingContext} */ (gl);
    const meshProgram = program(g, MESH_VERTEX, MESH_FRAGMENT);
    const lineProgram = program(g, LINE_VERTEX, LINE_FRAGMENT);
    if (
      !g.getProgramParameter(meshProgram, g.LINK_STATUS) ||
      !g.getProgramParameter(lineProgram, g.LINK_STATUS)
    ) {
      gpu = null;
      return;
    }
    const buffers = {
      positions: /** @type {WebGLBuffer} */ (g.createBuffer()),
      normals: /** @type {WebGLBuffer} */ (g.createBuffer()),
      edges: /** @type {WebGLBuffer} */ (g.createBuffer()),
      bin: /** @type {WebGLBuffer} */ (g.createBuffer()),
    };
    gpu = { mesh: meshProgram, line: lineProgram, buffers };
    upload();
  }

  function upload() {
    if (!gpu) return;
    const g = /** @type {WebGLRenderingContext} */ (gl);
    const put = (
      /** @type {WebGLBuffer} */ buffer,
      /** @type {Float32Array} */ data,
    ) => {
      g.bindBuffer(g.ARRAY_BUFFER, buffer);
      g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
    };
    if (prepared) {
      put(gpu.buffers.positions, prepared.positions);
      put(gpu.buffers.normals, prepared.normals);
      put(gpu.buffers.edges, prepared.edges);
    }
    put(gpu.buffers.bin, binLines);
  }

  /** The point the camera looks at and the radius to fit. */
  function framing() {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    /** @param {ArrayLike<number>} data */
    const grow = (data) => {
      for (let i = 0; i < data.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], data[i + k]);
          max[k] = Math.max(max[k], data[i + k]);
        }
      }
    };
    if (prepared) {
      grow(prepared.min);
      grow(prepared.max);
    }
    grow(binLines);
    if (!Number.isFinite(min[0])) return { target: [0, 0, 0], radius: 50 };
    return {
      target: [0, 1, 2].map((k) => (min[k] + max[k]) / 2),
      radius: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
    };
  }

  function size() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function draw() {
    queued = false;
    if (!gl || !gpu) return;
    const g = gl;
    // The WebGL call named useProgram, held in a variable.
    const activate = g.useProgram.bind(g);
    size();
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    // The picture is drawn above the reserved strip, never under the buttons.
    const ratio =
      canvas.clientHeight > 0 ? canvas.height / canvas.clientHeight : 1;
    const strip = Math.min(
      Math.round((options.reserveBottom ?? 0) * ratio),
      Math.floor(canvas.height / 2),
    );
    g.viewport(0, strip, canvas.width, canvas.height - strip);
    const aspect = canvas.width / (canvas.height - strip);
    const { target, radius } = framing();
    const distance = fitDistance(radius, aspect) / zoom;
    const eye = cameraPosition(yaw, pitch, distance, target);
    const view = lookAt(eye, target);
    const proj = perspective(
      aspect,
      Math.max(distance * 0.05, 0.1),
      distance + radius * 4,
    );
    const viewProj = multiply(proj, view);
    const rot = new Float32Array([
      view[0],
      view[1],
      view[2],
      view[4],
      view[5],
      view[6],
      view[8],
      view[9],
      view[10],
    ]);

    g.enable(g.DEPTH_TEST);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);

    if (prepared && prepared.triangleCount > 0) {
      activate(gpu.mesh);
      g.enable(g.POLYGON_OFFSET_FILL);
      g.polygonOffset(1, 1);
      g.uniformMatrix4fv(
        g.getUniformLocation(gpu.mesh, "uViewProj"),
        false,
        viewProj,
      );
      g.uniformMatrix3fv(
        g.getUniformLocation(gpu.mesh, "uViewRot"),
        false,
        rot,
      );
      g.uniform3fv(
        g.getUniformLocation(gpu.mesh, "uColor"),
        colours.solid.slice(0, 3),
      );
      attribute(gpu.mesh, "aPos", gpu.buffers.positions);
      attribute(gpu.mesh, "aNor", gpu.buffers.normals);
      g.drawArrays(g.TRIANGLES, 0, prepared.triangleCount * 3);
      g.disable(g.POLYGON_OFFSET_FILL);
    }

    activate(gpu.line);
    g.uniformMatrix4fv(
      g.getUniformLocation(gpu.line, "uViewProj"),
      false,
      viewProj,
    );
    if (binLines.length > 0) {
      g.uniform4fv(g.getUniformLocation(gpu.line, "uColor"), colours.bin);
      attribute(gpu.line, "aPos", gpu.buffers.bin);
      g.drawArrays(g.LINES, 0, binLines.length / 3);
    }
    if (prepared && prepared.edgeCount > 0) {
      g.uniform4fv(g.getUniformLocation(gpu.line, "uColor"), colours.edge);
      attribute(gpu.line, "aPos", gpu.buffers.edges);
      g.drawArrays(g.LINES, 0, prepared.edgeCount * 2);
    }
  }

  /**
   * @param {WebGLProgram} p @param {string} name @param {WebGLBuffer} buffer
   */
  function attribute(p, name, buffer) {
    const g = /** @type {WebGLRenderingContext} */ (gl);
    const location = g.getAttribLocation(p, name);
    if (location < 0) return;
    g.bindBuffer(g.ARRAY_BUFFER, buffer);
    g.enableVertexAttribArray(location);
    g.vertexAttribPointer(location, 3, g.FLOAT, false, 0, 0);
  }

  function render() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  /** @param {string} name */
  function changed(name) {
    viewName = name;
    notify(name);
    render();
  }

  // Dragging with one pointer turns the insert; two pointers pinch to zoom.
  /** @type {Map<number, { x: number; y: number }>} */
  const pointers = new Map();
  let pinch = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener("pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; nothing to do.
    }
    if (pointers.size === 2) pinch = spread();
  });
  canvas.addEventListener("pointermove", (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      yaw -= dx * 0.009;
      // A finger moving sideways turns the part; the page may scroll upright.
      if (event.pointerType === "mouse" || event.pointerType === "pen") {
        pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch + dy * 0.009));
      }
      changed("custom");
    } else if (pointers.size === 2) {
      const now = spread();
      if (pinch > 0 && now > 0) {
        zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * (now / pinch)));
        changed("custom");
      }
      pinch = now;
    }
  });
  /** @param {PointerEvent} event */
  const release = (event) => {
    pointers.delete(event.pointerId);
    pinch = pointers.size === 2 ? spread() : 0;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      zoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, zoom * Math.exp(-event.deltaY * 0.0015)),
      );
      changed("custom");
    },
    { passive: false },
  );
  canvas.addEventListener("keydown", (event) => {
    const step = 0.12;
    if (event.key === "ArrowLeft") yaw += step;
    else if (event.key === "ArrowRight") yaw -= step;
    else if (event.key === "ArrowUp") pitch = Math.min(MAX_PITCH, pitch + step);
    else if (event.key === "ArrowDown")
      pitch = Math.max(-MAX_PITCH, pitch - step);
    else if (event.key === "+" || event.key === "=")
      zoom = Math.min(MAX_ZOOM, zoom * 1.2);
    else if (event.key === "-" || event.key === "_")
      zoom = Math.max(MIN_ZOOM, zoom / 1.2);
    else return;
    event.preventDefault();
    changed("custom");
  });

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    gpu = null;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    initGpu();
    render();
  });
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(render).observe(canvas);
  }

  initGpu();
  if (!gpu) return null;
  render();

  return {
    setMesh(mesh) {
      prepared = prepareMesh(mesh);
      upload();
      render();
    },
    setBin(bin) {
      binLines = bin ? binOutline(bin) : new Float32Array(0);
      upload();
      render();
    },
    setColours(next) {
      colours = next;
      render();
    },
    setView(name) {
      yaw = VIEWS[name].yaw;
      pitch = VIEWS[name].pitch;
      zoom = 1;
      changed(name);
    },
    zoomBy(factor) {
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
      changed("custom");
    },
    getView: () => viewName,
    onViewChange(callback) {
      notify = callback;
    },
  };
}
