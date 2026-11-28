import "server-only";
import type { Database } from "@/server/db/types";
import { getSetting } from "../settings";
import { DEFAULT_STORE_HOST } from "./config";

/** The configured store host: the "storeHost" setting, else the default. */
export async function getStoreHost(db: Database): Promise<string> {
  return (await getSetting(db, "storeHost")) ?? DEFAULT_STORE_HOST;
}
