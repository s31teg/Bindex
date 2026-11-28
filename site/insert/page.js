// @ts-check
/**
 * The page's own script: builds the form from the parameters, checks the
 * values as they are typed, shows the insert or the problems, keeps the values
 * in the address and makes the two files. Nothing leaves the browser.
 */
import { fileStem, readAddress, writeAddress } from "./address.js";
import { buildMesh } from "./geometry.js";
import {
  checkValues,
  DERIVED,
  deriveValues,
  dimensionsText,
  fmt,
  PARAMETERS,
} from "./params.js";
import { writeStl } from "./stl.js";
import { writeThreeMf } from "./threemf.js";
import { createViewer } from "./viewer.js";

/** The four groups of the form, in the order a person thinks about them. */
const GROUPS = [
  {
    title: "The bin",
    note: "Measure the inside of the one compartment the insert goes in.",
    names: ["box_in_w", "box_in_d", "box_in_h", "ref_wall"],
  },
  {
    title: "The fit",
    note: "How the insert sits in the bin.",
    names: ["fit_clear", "top_drop"],
  },
  {
    title: "The label",
    note: "The label that goes in the pocket on top.",
    names: [
      "label_w",
      "label_h",
      "label_clear",
      "label_margin",
      "label_recess",
      "label_corner_r",
    ],
  },
  {
    title: "The shape",
    note: "The scoop and the rounding of the edges. Zero means none.",
    names: ["scoop_r", "corner_r", "base_chamfer", "top_fillet"],
  },
];

/** @param {string} id */
function byId(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no element #${id}.`);
  return element;
}

const form = byId("values");
const groupsHost = byId("groups");
const stage = byId("stage");
const canvas = /** @type {HTMLCanvasElement} */ (byId("preview"));
const staleNote = byId("stage-stale");
const emptyNote = byId("stage-empty");
const noGlNote = byId("stage-nogl");
const viewsBar = byId("views");
const showBin = /** @type {HTMLInputElement} */ (byId("show-bin"));
const caption = byId("caption");
const statusBox = byId("status");
const stlButton = /** @type {HTMLButtonElement} */ (byId("download-stl"));
const threeMfButton = /** @type {HTMLButtonElement} */ (byId("download-3mf"));
const downloadNote = byId("download-note");
const downloadDone = byId("download-done");

/** @type {Record<string, HTMLInputElement>} */
const inputs = {};
/** @type {Record<string, HTMLElement>} */
const errors = {};

/** The typed text of the address, over the defaults. */
const fromAddress = readAddress(window.location.search);

for (const group of GROUPS) {
  const fieldset = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = group.title;
  const note = document.createElement("p");
  note.className = "small quiet group-note";
  note.textContent = group.note;
  const fields = document.createElement("div");
  fields.className = "fields";
  fieldset.append(legend, note, fields);

  for (const name of group.names) {
    const p = PARAMETERS.find((candidate) => candidate.name === name);
    if (!p) throw new Error(`No parameter ${name}.`);
    const field = document.createElement("div");
    field.className = "field";
    field.dataset.field = name;

    const label = document.createElement("label");
    label.htmlFor = `f-${name}`;
    label.append(`${p.label} `);
    const code = document.createElement("code");
    code.textContent = name;
    label.append(code);

    const control = document.createElement("div");
    control.className = "control";
    const input = document.createElement("input");
    input.id = `f-${name}`;
    input.name = name;
    // Text, not type=number: a browser's number field drops a decimal comma
    // as it is typed ("0,5" becomes "05"), and the checker reads the comma.
    input.type = "text";
    input.inputMode = "decimal";
    input.pattern = "[0-9]*[.,]?[0-9]*";
    input.autocomplete = "off";
    input.value = name in fromAddress ? fromAddress[name] : String(p.default);
    input.setAttribute("aria-describedby", `hint-${name} error-${name}`);
    const unit = document.createElement("span");
    unit.className = "unit";
    unit.textContent = p.unit;
    unit.setAttribute("aria-hidden", "true");
    control.append(input, unit);

    const hint = document.createElement("p");
    hint.className = "hint";
    hint.id = `hint-${name}`;
    hint.textContent = `${p.meaning}. Default ${fmt(p.default)} mm, from ${fmt(p.min)} to ${fmt(p.max)}.`;

    const error = document.createElement("p");
    error.className = "error";
    error.id = `error-${name}`;
    error.hidden = true;

    field.append(label, control, hint, error);
    fields.append(field);
    inputs[name] = input;
    errors[name] = error;
  }
  groupsHost.append(fieldset);
}

/** The text typed in every field. */
function texts() {
  return Object.fromEntries(
    PARAMETERS.map((p) => [p.name, inputs[p.name].value]),
  );
}

/** @param {string} value */
function colour(value) {
  const hex = value.trim().replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return [0.5, 0.5, 0.5];
  return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
}

// The zoom buttons sit in the stage's bottom corner (44 px and an 8 px margin);
// the picture keeps clear of that strip.
const viewer = createViewer(canvas, { reserveBottom: 56 });

function applyColours() {
  if (!viewer) return;
  const style = getComputedStyle(document.documentElement);
  const pick = (/** @type {string} */ name) => style.getPropertyValue(name);
  viewer.setColours({
    solid: colour(pick("--view-solid")),
    edge: [...colour(pick("--view-edge")), 0.85],
    bin: [...colour(pick("--view-bin")), 0.55],
  });
}

if (viewer) {
  applyColours();
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", applyColours);
  canvas.dataset.view = viewer.getView();
  viewer.onViewChange((name) => {
    canvas.dataset.view = name;
    for (const button of viewsBar.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.view === name));
    }
  });
  for (const button of viewsBar.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      viewer.setView(
        /** @type {"front" | "back" | "top" | "side"} */ (button.dataset.view),
      );
    });
  }
  byId("zoom-in").addEventListener("click", () => viewer.zoomBy(1.25));
  byId("zoom-out").addEventListener("click", () => viewer.zoomBy(0.8));
  showBin.addEventListener("change", () => showBinOutline());
} else {
  stage.classList.add("is-nogl");
  noGlNote.hidden = false;
  viewsBar.hidden = true;
  showBin.closest("label")?.setAttribute("hidden", "");
  byId("preview-help").hidden = true;
}

/**
 * The last valid state: its values, the mesh made from them and the typed
 * text it came from.
 * @type {{ values: import("./params.js").CleanValues; mesh: import("./geometry.js").Mesh; key: string } | null}
 */
let current = null;
/** Whether the form as typed is valid. */
let valid = false;

function showBinOutline() {
  if (!viewer) return;
  viewer.setBin(current && showBin.checked ? current.values : null);
}

/** @param {{ ins_w: number; ins_h: number; shelf_d: number }} d @param {number} scoop */
function showDerived(d, scoop) {
  const set = (/** @type {string} */ name, /** @type {string} */ text) => {
    for (const element of document.querySelectorAll(
      `[data-derived="${name}"]`,
    )) {
      element.textContent = text;
    }
  };
  set("ins_w", fmt(d.ins_w));
  set("ins_h", fmt(d.ins_h));
  set("shelf_d", fmt(d.shelf_d));
  set("depth", fmt(d.shelf_d + scoop));
}

function clearDerived() {
  for (const element of document.querySelectorAll("[data-derived]")) {
    element.textContent = "-";
  }
}

/** The derived sizes from what is typed, when every field is a number. */
function derivedFromTyped() {
  const typed = texts();
  /** @type {Record<string, number>} */
  const numbers = {};
  for (const p of PARAMETERS) {
    const raw = typed[p.name].trim().replace(",", ".");
    const n = raw === "" ? Number.NaN : Number(raw);
    if (!Number.isFinite(n)) return null;
    numbers[p.name] = n;
  }
  const v = /** @type {import("./params.js").InsertValues} */ (
    /** @type {unknown} */ (numbers)
  );
  return { derived: deriveValues(v), scoop: v.scoop_r };
}

/**
 * Show the checker's problems beside the fields and in the summary.
 * @param {import("./params.js").Problem[]} problems
 */
function showProblems(problems) {
  /** @type {Record<string, string[]>} */
  const byField = {};
  for (const problem of problems) {
    const list = byField[problem.field] ?? [];
    list.push(problem.message);
    byField[problem.field] = list;
  }
  for (const p of PARAMETERS) {
    const messages = byField[p.name] ?? [];
    const error = errors[p.name];
    error.textContent = messages.join(" ");
    error.hidden = messages.length === 0;
    if (messages.length > 0)
      inputs[p.name].setAttribute("aria-invalid", "true");
    else inputs[p.name].removeAttribute("aria-invalid");
  }
}

function clearProblems() {
  showProblems([]);
}

/** Make the form, the preview and the downloads agree with what is typed. */
function update() {
  const typed = texts();
  const result = checkValues(typed);
  rememberAddress(typed);

  if (result.ok) {
    valid = true;
    clearProblems();
    const key = JSON.stringify(result.values);
    if (!current || current.key !== key) {
      const mesh = buildMesh(result.values);
      current = { values: result.values, mesh, key };
      viewer?.setMesh(mesh);
      showBinOutline();
    }
    const d = deriveValues(result.values);
    showDerived(d, result.values.scoop_r);
    const size = dimensionsText(result.values);
    caption.textContent = `Insert ${size} (width x depth x height)`;
    canvas.setAttribute(
      "aria-label",
      `3D preview of the insert, ${size}, width by depth by height. A block with a flat label shelf on top with a pocket for the label, a straight drop behind it and a curved scoop running down to the floor.`,
    );
    stage.classList.remove("is-stale", "is-empty");
    staleNote.hidden = true;
    emptyNote.hidden = true;
    statusBox.classList.remove("has-problems");
    statusBox.textContent = "The values fit together.";
    stlButton.disabled = false;
    threeMfButton.disabled = false;
    downloadNote.textContent =
      "The files are made in this browser, from the values above.";
  } else {
    valid = false;
    showProblems(result.problems);
    const typedDerived = derivedFromTyped();
    if (typedDerived) showDerived(typedDerived.derived, typedDerived.scoop);
    else clearDerived();
    const n = result.problems.length;
    statusBox.classList.add("has-problems");
    statusBox.replaceChildren();
    const title = document.createElement("p");
    title.className = "problem-title";
    title.textContent =
      n === 1 ? "1 value needs changing:" : `${n} values need changing:`;
    const list = document.createElement("ul");
    for (const problem of result.problems) {
      const item = document.createElement("li");
      item.textContent = problem.message;
      list.append(item);
    }
    statusBox.append(title, list);
    stlButton.disabled = true;
    threeMfButton.disabled = true;
    downloadNote.textContent = `The downloads are off until ${n === 1 ? "that value is" : "those values are"} fixed.`;
    if (current) {
      stage.classList.add("is-stale");
      staleNote.hidden = false;
      caption.textContent = `Last valid insert ${dimensionsText(current.values)}`;
    } else {
      stage.classList.add("is-empty");
      emptyNote.hidden = false;
      caption.textContent = "";
    }
  }
  downloadDone.textContent = "";
}

/** @param {Record<string, string>} typed */
function rememberAddress(typed) {
  try {
    const next = `${window.location.pathname}${writeAddress(typed)}${window.location.hash}`;
    window.history.replaceState(null, "", next);
  } catch {
    // Some previews do not let a page change its address; the form still works.
  }
}

/** @type {number | undefined} */
let timer;
form.addEventListener("input", () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(update, 180);
});
form.addEventListener("change", () => {
  window.clearTimeout(timer);
  update();
});
form.addEventListener("submit", (event) => event.preventDefault());

byId("reset").addEventListener("click", () => {
  for (const p of PARAMETERS) inputs[p.name].value = String(p.default);
  window.clearTimeout(timer);
  update();
});

/**
 * Hand the browser a file to save.
 * @param {Uint8Array} bytes @param {string} type @param {string} name
 */
function save(bytes, type, name) {
  const blob = new Blob([/** @type {BlobPart} */ (bytes)], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** @param {"stl" | "3mf"} kind */
function download(kind) {
  window.clearTimeout(timer);
  update();
  if (!valid || !current) return;
  const { values, mesh } = current;
  const label = dimensionsText(values);
  const name = `${fileStem(values)}.${kind}`;
  const bytes =
    kind === "stl" ? writeStl(mesh, label) : writeThreeMf(mesh, label);
  save(bytes, kind === "stl" ? "model/stl" : "model/3mf", name);
  downloadDone.textContent = `Made ${name} (${(bytes.length / 1048576).toFixed(1)} MB) for the bin ${fmt(values.box_in_w)} x ${fmt(values.box_in_d)} x ${fmt(values.box_in_h)} mm. Look in your downloads.`;
}

stlButton.addEventListener("click", () => download("stl"));
threeMfButton.addEventListener("click", () => download("3mf"));

// The derived names the page shows are the ones the parameters module lists.
for (const d of DERIVED) {
  if (!document.querySelector(`[data-derived="${d.name}"]`)) {
    throw new Error(`The page does not show ${d.name}.`);
  }
}

update();
