"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { runAction } from "@/server/actions";
import { COPIES_COOKIE } from "./copies";
import { saveBaseUrlHandler, saveCopiesHandler } from "./handlers";
import { saveBaseUrlSchema, saveCopiesSchema } from "./schemas";

export async function saveBaseUrlAction(input: unknown) {
  const result = await runAction(saveBaseUrlSchema, input, saveBaseUrlHandler);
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
