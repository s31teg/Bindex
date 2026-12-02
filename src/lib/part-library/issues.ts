import type { z } from "zod";
import { inNameClass } from "./text";

/**
 * A zod issue in the library's words: "<Field name>: <what is wrong>." Shared
 * by the description's step 1 (checks.ts) and the claim's shape check
 * (claim.ts). The schemas check shapes, types and caps only; everything with
 * words of its own is a check.
 */

type Issue = z.core.$ZodIssue;
type Path = readonly PropertyKey[];

export type ShapeProblem = { field: string; text: string };

/** The path as the findings write it: "sizes.3.length". */
export function pathText(path: Path): string {
  return path.map(String).join(".");
}

/** What a person calls the thing at `path`; the field names of the description, the claim's own for anything else. */
export type Namer = (path: Path) => string;

function valueAt(input: unknown, path: Path): unknown {
  let value: unknown = input;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** A key the person wrote, shown with any character outside the name class as itself replaced by "?". */
function shownKey(key: string): string {
  const cut = [...key].slice(0, 40);
  return cut.map((c) => (inNameClass(c) ? c : "?")).join("");
}

function whatIsWrong(issue: Issue, input: unknown, path: Path): string {
  switch (issue.code) {
    case "invalid_type": {
      if (valueAt(input, path) === undefined) return "is required";
      switch (issue.expected) {
        case "string":
          return "must be text";
        case "number":
          return "must be a number";
        case "int":
          return "must be a whole number";
        case "array":
          return "must be a list";
        case "object":
          return "must be an object";
        case "boolean":
          return "must be true or false";
        default:
          return "is not the right kind of value";
      }
    }
    case "too_small": {
      const count = Number(issue.minimum);
      if (issue.origin === "string") {
        return `at least ${count} ${plural(count, "character", "characters")}`;
      }
      if (issue.origin === "array") return `at least ${count}`;
      return `at least ${count}`;
    }
    case "too_big": {
      const count = Number(issue.maximum);
      if (issue.origin === "string") {
        return `at most ${count} ${plural(count, "character", "characters")}`;
      }
      return `at most ${count}`;
    }
    case "invalid_value": {
      const values = issue.values.map(String);
      return values.length === 1
        ? `must be ${values[0]}`
        : `must be one of ${values.join(", ")}`;
    }
    case "invalid_format":
      return "is not written in a form that is accepted";
    default:
      return "is not valid";
  }
}

/** Which of a union's branches the person was writing: a size with a `label` is a plain size, any other a drawn one. */
function branchOf(input: unknown, path: Path, branches: number): number {
  const value = valueAt(input, path);
  if (Array.isArray(value) && value.length > 0) {
    const first = value[0];
    const plain =
      typeof first === "object" && first !== null && "label" in first;
    if (plain && branches > 1) return 1;
  }
  return 0;
}

function collect(
  issues: readonly Issue[],
  input: unknown,
  nameOf: Namer,
  noun: string,
  prefix: Path,
  out: ShapeProblem[],
): void {
  for (const issue of issues) {
    const path = [...prefix, ...issue.path];
    const name = nameOf(path);
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        out.push({
          field: pathText([...path, shownKey(key)]),
          text: `This field is not part of a ${noun}: "${shownKey(key)}".`,
        });
      }
      continue;
    }
    if (issue.code === "invalid_union") {
      const branch = branchOf(input, path, issue.errors.length);
      const nested = issue.errors[branch] ?? issue.errors[0] ?? [];
      if (nested.length === 0) {
        out.push({ field: pathText(path), text: `${name}: is not valid.` });
      } else {
        collect(nested, input, nameOf, noun, path, out);
      }
      continue;
    }
    out.push({
      field: pathText(path),
      text: `${name}: ${whatIsWrong(issue, input, path)}.`,
    });
  }
}

/** The issues of a failed parse, each as a field path and a sentence, in the order zod found them, the same problem once. */
export function shapeProblems(
  error: z.ZodError,
  input: unknown,
  nameOf: Namer,
  noun = "description",
): ShapeProblem[] {
  const out: ShapeProblem[] = [];
  collect(error.issues, input, nameOf, noun, [], out);
  const seen = new Set<string>();
  return out.filter((problem) => {
    const key = `${problem.field}\u0000${problem.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
