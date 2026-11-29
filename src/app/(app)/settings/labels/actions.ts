"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { runAction } from "@/server/actions";
import { readPasswordContext } from "@/server/auth/password-context";
import { COPIES_COOKIE } from "./copies";
import {
  saveAfterPrintHandler,
  saveBaseUrlHandler,
  saveCopiesHandler,
  saveLargeLabelsHandler,
} from "./handlers";
import {
  saveAfterPrintSchema,
  saveBaseUrlSchema,
  saveCopiesSchema,
  saveLargeLabelsSchema,
} from "./schemas";

export async function saveBaseUrlAction(input: unknown) {
  const result = await runAction(saveBaseUrlSchema, input, async (data, ctx) =>
    saveBaseUrlHandler(data, ctx, await readPasswordContext()),
  );
  if (result.ok) refresh();
  return result;
}

/** Copies are a per-device default, kept in a cookie. */
export async function saveCopiesAction(input: unknown) {
  const result = await runAction(saveCopiesSchema, input, (data) =>
    saveCopiesHandler(data, async (copies) => {
      (await cookies()).set(COPIES_COOKIE, String(copies), {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
      });
    }),
  );
  if (result.ok) refresh();
  return result;
}

/** "Print 50 × 40 mm labels too": an instance-wide setting. */
export async function saveLargeLabelsAction(input: unknown) {
  const result = await runAction(
    saveLargeLabelsSchema,
    input,
    saveLargeLabelsHandler,
  );
  if (result.ok) refresh();
  return result;
}

/** "After printing": close the popup, or keep it open. An instance-wide setting. */
export async function saveAfterPrintAction(input: unknown) {
  const result = await runAction(
    saveAfterPrintSchema,
    input,
    saveAfterPrintHandler,
  );
  if (result.ok) refresh();
  return result;
}
