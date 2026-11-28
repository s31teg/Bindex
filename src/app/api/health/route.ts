import { connection } from "next/server";
import { buildId } from "@/lib/build-id";
import { checkHealth } from "@/server/services/health";
import pkg from "../../../../package.json";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/**
 * Liveness, configuration and database readiness. Public, never cached.
 * `build` is the id of the running build (null where there is none); an open
 * page compares it with its own to learn that it is out of date.
 */
export async function GET() {
  // Opt out of prerendering: the answer must reflect the database right now.
  await connection();

  // The reason for a failure is logged by the service; the response only says
  // which kind it is: "degraded" (database down) or "misconfigured" (a setting
  // is invalid, the database was not tried).
  const { status, db } = await checkHealth();

  return Response.json(
    { status, version: pkg.version, db, build: buildId() },
    { status: status === "ok" ? 200 : 503, headers: NO_STORE },
  );
}
