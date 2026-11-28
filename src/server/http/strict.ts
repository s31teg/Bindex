import "server-only";
import { z } from "zod";

/**
 * Returns a copy of a zod schema in which every object, however deeply nested
 * inside optional, nullable, default and array wrappers, rejects unknown keys.
 * Services export schemas that silently drop unknown fields; the API refuses
 * them instead, so a misspelt field is an error and not a quiet no-op.
 *
 * The copy keeps each object's refinements and every wrapper's checks (array
 * length limits and so on). Anything it does not recognise (unions,
 * pipes and transforms) is left as it is.
 */
export function strictDeep<T extends z.ZodType>(schema: T): T {
  const def = schema._zod.def as unknown as {
    type: string;
    shape?: Record<string, z.ZodType>;
    innerType?: z.ZodType;
    element?: z.ZodType;
  };
  switch (def.type) {
    case "object": {
      const shape: Record<string, z.ZodType> = {};
      for (const [key, value] of Object.entries(def.shape ?? {})) {
        shape[key] = strictDeep(value);
      }
      return z.core.clone(schema, {
        ...def,
        shape,
        catchall: z.never(),
      } as never) as T;
    }
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
      return def.innerType
        ? (z.core.clone(schema, {
            ...def,
            innerType: strictDeep(def.innerType),
          } as never) as T)
        : schema;
    case "array":
      return def.element
        ? (z.core.clone(schema, {
            ...def,
            element: strictDeep(def.element),
          } as never) as T)
        : schema;
    default:
      return schema;
  }
}
