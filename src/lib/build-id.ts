/**
 * The id of this build, or null where there is none (unit tests; any
 * environment that did not load next.config.ts). A development server has an
 * id too, and it changes each time that server is restarted.
 * next.config.ts gives each build one id and exposes it to both bundles as
 * process.env.BINDEX_BUILD_ID, which Next replaces with the value when it
 * builds. The access must stay a literal `process.env.BINDEX_BUILD_ID` for
 * that replacement to work.
 */
export function buildId(): string | null {
  const id = process.env.BINDEX_BUILD_ID;
  return typeof id === "string" && id !== "" ? id : null;
}
