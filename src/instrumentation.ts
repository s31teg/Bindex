/**
 * Runs once when a Next.js server instance starts. Start-up work lives in
 * src/server/boot.ts; this file only decides whether to run it.
 *
 * - Not on the Edge runtime: boot needs Node (database, crypto).
 * - Not during `next build`: the build has no database and must not print a
 *   setup code or open connections.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { boot } = await import("./server/boot");
  await boot();
}
