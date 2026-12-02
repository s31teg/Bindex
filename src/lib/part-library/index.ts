/**
 * The parts library's format. The library site copies this
 * folder with the engine, and uses these exports and nothing else from it:
 * the interface between the two repositories, fixed on purpose. A later change
 * that needs another export changes Bindex and syncs again. index.test.ts
 * lists every name, so adding or dropping one is a decision.
 */
export type { CheckContext, Finding, LivePart } from "./checks";
export {
  checkPart,
  checkSummary,
  isBlocking,
  normaliseSummary,
} from "./checks";
export { CLAIM_FORMAT, checkClaimShape, claimSchema } from "./claim";
export { DENIED_NAMES } from "./denied";
export type {
  CategoryLabel,
  DrawnSize,
  PartDescription,
  PlainSize,
} from "./family";
export {
  CATEGORY_LABELS,
  normaliseDescription,
  PART_FORMAT,
  partDescriptionJsonSchema,
  partDescriptionSchema,
} from "./family";
export type { MaterialEntry } from "./materials";
export { MATERIALS, materialByName } from "./materials";
export type { SizeField, SizeGrammar } from "./sizes";
export {
  sheetValuesOf,
  sizeFieldsOf,
  sizeGrammar,
  sizeLabel,
  sizeStepProblem,
} from "./sizes";
export { starterParts } from "./start";
export { hasHiddenCharacter, inNameClass, inSourcesClass } from "./text";
