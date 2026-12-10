// @ts-check
/**
 * The Gridfinity page's own script: builds the form from the parameters,
 * checks the values as they are typed, shows the bin or the problems, keeps
 * the values in the address and makes the two files. Nothing leaves the
 * browser.
 */
import { writeStl } from "../insert/stl.js";
import { writeThreeMf } from "../insert/threemf.js";
import { createViewer } from "../insert/viewer.js";
import { buildAssembled, buildPlate } from "./geometry.js";
import {
  checkValues,
  DERIVED,
  deriveValues,
  dimensionsText,
  fileStem,
  fmt,
  millimetresText,
  PARAMETERS,
  readAddress,
  writeAddress,
} from "./params.js";

/** The groups of the form, in the order a person thinks about them. */
const GROUPS = [
  {
    title: "The grid",
    note: "The size of the bin in Gridfinity units.",
    names: ["grid_x", "grid_y", "height_u", "lip", "wall"],
  },
  {
    title: "The label",
    note: "The edge the label goes on, where it is along that edge, how wide its shelf is, and the label's size.",
    names: [
      "label_edge",
      "label_align",
      "shelf_width",
      "label_w",
      "label_d",
      "label_margin",
    ],
  },
  {
    title: "Under the label",
    note: "A slope, an overhang or a scoop. The radius is the scoop's; the thickness is the slope's and the overhang's.",
    names: ["label_style", "scoop_r", "shelf_thick"],
  },
  {
    title: "The pocket",
    note: "A shallow pocket in the shelf for the label to sit in, or a flat shelf.",
    names: ["label_pocket", "pocket_clear", "pocket_depth", "pocket_r"],
  },
  {
    title: "Dividers",
    note: "Grooves on the inside walls at the grid lines, and dividers that slide into them and slot through each other where they cross. A line that would meet the label's shelf gets none.",
    names: ["grooves", "divider_thick", "groove_fit"],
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
const caption = byId("caption");
const statusBox = byId("status");
const stlButton = /** @type {HTMLButtonElement} */ (byId("download-stl"));
const threeMfButton = /** @type {HTMLButtonElement} */ (byId("download-3mf"));
const downloadNote = byId("download-note");
const downloadDone = byId("download-done");

/** @type {Record<string, HTMLInputElement | HTMLSelectElement>} */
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
    const typed = name in fromAddress ? fromAddress[name] : String(p.default);
    /** @type {HTMLInputElement | HTMLSelectElement} */
    let input;
    if (p.kind === "choice") {
      const select = document.createElement("select");
      for (const option of p.options) {
        const element = document.createElement("option");
        element.value = option.value;
        element.textContent = option.label;
        select.append(element);
      }
      // A link may name a choice the page does not have: show it, so that
      // the problem's sentence has a field to stand beside.
      if (!p.options.some((o) => o.value === typed)) {
        const element = document.createElement("option");
        element.value = typed;
        element.textContent = typed;
        select.append(element);
      }
      select.value = typed;
      control.append(select);
      input = select;
    } else {
      const field = document.createElement("input");
      // Text, not type=number: a browser's number field drops a decimal comma
      // as it is typed ("0,5" becomes "05"), and the checker reads the comma.
      field.type = "text";
      field.inputMode = p.whole ? "numeric" : "decimal";
      field.pattern = p.whole ? "[0-9]*" : "[0-9]*[.,]?[0-9]*";
      field.autocomplete = "off";
      field.value = typed;
      const unit = document.createElement("span");
      unit.className = "unit";
      unit.textContent = p.unit;
      unit.setAttribute("aria-hidden", "true");
      control.append(field, unit);
      input = field;
    }
    input.id = `f-${name}`;
    input.name = name;
    input.setAttribute("aria-describedby", `hint-${name} error-${name}`);

    const hint = document.createElement("p");
    hint.className = "hint";
    hint.id = `hint-${name}`;
    hint.textContent =
      p.kind === "choice"
        ? `${p.meaning}.`
        : `${p.meaning}. Default ${fmt(p.default)}, from ${fmt(p.min)} to ${fmt(p.max)}${p.unit === "mm" ? " mm" : ""}.`;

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
} else {
  stage.classList.add("is-nogl");
  noGlNote.hidden = false;
  viewsBar.hidden = true;
  byId("preview-help").hidden = true;
}

/**
 * The last valid state: its values, the mesh for the files (the bin, and its
 * dividers lying beside it) and the typed text it came from.
 * @type {{ values: import("./params.js").BinValues; mesh: import("./geometry.js").Mesh; key: string } | null}
 */
let current = null;
/** Whether the form as typed is valid. */
let valid = false;

/** @param {import("./params.js").BinValues} values */
function showDerived(values) {
  const d = /** @type {Record<string, number>} */ (
    /** @type {unknown} */ (deriveValues(values))
  );
  for (const { name } of DERIVED) {
    for (const element of document.querySelectorAll(
      `[data-derived="${name}"]`,
    )) {
      element.textContent = fmt(d[name]);
    }
  }
}

function clearDerived() {
  for (const element of document.querySelectorAll("[data-derived]")) {
    element.textContent = "-";
  }
}

/** The words for where the label is and what is under it. @param {import("./params.js").BinValues} v */
function shelfWords(v) {
  const under = {
    slope: "a slope from the shelf's edge down to the wall",
    overhang: "the bin open under it",
    scoop:
      "a solid block that drops straight from the shelf's edge and curves forward into the floor",
  }[v.label_style];
  const where =
    v.label_align === "middle" ? "in the middle" : `at the ${v.label_align}`;
  const shelf =
    v.shelf_width === "full"
      ? `a flat shelf along the whole ${v.label_edge} edge, with the label ${where}`
      : `a flat shelf only as wide as the label, ${where} of the ${v.label_edge} edge, with the bin open beside it`;
  return `${shelf}${
    v.label_pocket === "yes" ? ", with a shallow pocket for the label" : ""
  }, and under it ${under}`;
}

/** The words for the grooves and the dividers. @param {import("./params.js").BinValues} v */
function dividerWords(v) {
  if (v.grooves !== "yes") return "";
  const d = deriveValues(v);
  const n = d.grooves_along.length + d.grooves_away.length;
  if (n === 0)
    return "No grid line is clear of the label, so there are no grooves.";
  const cells = (d.grooves_along.length + 1) * (d.grooves_away.length + 1);
  return `${n === 1 ? "1 divider stands" : `${n} dividers stand`} in grooves on the grid lines, making ${cells} compartments.`;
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
      current = { values: result.values, mesh: buildPlate(result.values), key };
      // The preview shows the dividers standing in their grooves.
      viewer?.setMesh(buildAssembled(result.values));
    }
    showDerived(result.values);
    const size = `${dimensionsText(result.values)}, ${millimetresText(result.values)}`;
    caption.textContent = `Bin ${size} (width x depth x height)`;
    canvas.setAttribute(
      "aria-label",
      `3D preview of the bin, ${size}, width by depth by height. An open box on Gridfinity feet${result.values.lip === "yes" ? " with a stacking lip" : ""}, and ${shelfWords(result.values)}.${dividerWords(result.values) ? ` ${dividerWords(result.values)}` : ""}`,
    );
    stage.classList.remove("is-stale", "is-empty");
    staleNote.hidden = true;
    emptyNote.hidden = true;
    statusBox.classList.remove("has-problems");
    statusBox.textContent = "The values fit together.";
    stlButton.disabled = false;
    threeMfButton.disabled = false;
    const grooves = deriveValues(result.values);
    const dividers = grooves.grooves_along.length + grooves.grooves_away.length;
    downloadNote.textContent =
      result.values.grooves !== "yes"
        ? "The files are made in this browser, from the values above."
        : dividers === 0
          ? "No grid line is clear of the label, so this bin has no grooves and the files hold the bin alone. A larger bin or a shelf only as wide as the label frees a line."
          : `The files hold the bin and ${dividers === 1 ? "its divider" : `its ${dividers} dividers`}, lying flat beside it ready to print. The preview shows them in place.`;
  } else {
    valid = false;
    showProblems(result.problems);
    clearDerived();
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
      caption.textContent = `Last valid bin ${dimensionsText(current.values)}`;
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

/** @param {import("./params.js").BinValues} values */
function dividerCount(values) {
  const d = deriveValues(values);
  const n = d.grooves_along.length + d.grooves_away.length;
  return n === 0 ? "" : n === 1 ? " with 1 divider" : ` with ${n} dividers`;
}

/** @param {"stl" | "3mf"} kind */
function download(kind) {
  window.clearTimeout(timer);
  update();
  if (!valid || !current) return;
  const { values, mesh } = current;
  const label = `Gridfinity bin ${dimensionsText(values)}`;
  const name = `${fileStem(values)}.${kind}`;
  const bytes =
    kind === "stl" ? writeStl(mesh, label) : writeThreeMf(mesh, label);
  save(bytes, kind === "stl" ? "model/stl" : "model/3mf", name);
  downloadDone.textContent = `Made ${name} (${(bytes.length / 1024).toFixed(0)} KB), a bin of ${dimensionsText(values)}${dividerCount(values)}. Look in your downloads.`;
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
