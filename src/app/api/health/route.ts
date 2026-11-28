import { connection } from "next/server";
import { checkHealth } from "@/server/services/health";
import pkg from "../../../../package.json";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/** Liveness, configuration and database readiness. Public, never cached. */
export async function GET() {
  // Opt out of prerendering: the answer must reflect the database right now.
  await connection();

  // The reason for a failure is logged by the service; the response only says
  // which kind it is: "degraded" (database down) or "misconfigured" (a setting
  // is invalid, the database was not tried).
  const { status, db } = await checkHealth();

  return Response.json(
    { status, version: pkg.version, db },
    { status: status === "ok" ? 200 : 503, headers: NO_STORE },
  );
}
