"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import {
  errorState,
  type FormState,
  formString,
} from "@/components/account/form-state";
import { type ActionResult, runAction } from "@/server/actions";
import { getCurrentSession } from "@/server/auth/guards";
import { readPasswordContext } from "@/server/auth/password-context";
import type { SignInMode } from "@/server/auth/sign-in";
import {
  addAddressHandler,
  addAddressSchema,
  changePasswordForUser,
  changePasswordSchema,
  forgetAddressHandler,
  forgetAddressSchema,
  revokeOthersSchema,
  revokeSessionSchema,
  signOutDevice,
  signOutOtherDevices,
  turnOffSchema,
  turnOnSchema,
  turnSignInOffHandler,
  turnSignInOnHandler,
} from "./handlers";

const currentSessionId = async () =>
  (await getCurrentSession())?.session.id ?? null;

/** The change-password form. This device stays signed in; the others are signed out. */
export async function changePasswordAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await runAction(
    changePasswordSchema,
    {
      currentPassword: formString(formData, "currentPassword"),
      newPassword: formString(formData, "newPassword"),
      confirmPassword: formString(formData, "confirmPassword"),
    },
    async (data, { db, user }) =>
      changePasswordForUser(
        db,
        user.id,
        await currentSessionId(),
        data,
        await readPasswordContext(),
      ),
  );
  if (!result.ok) return errorState(result, {});
  refresh();
  const { revokedSessions } = result.data;
  return {
    status: "success",
    message:
      revokedSessions === 0
        ? "Password changed."
        : `Password changed. Signed out ${revokedSessions} other ${revokedSessions === 1 ? "device" : "devices"}.`,
  };
}

/** Signs out one other device. */
export async function signOutDeviceAction(
  input: unknown,
): Promise<ActionResult<null>> {
  const result = await runAction(
    revokeSessionSchema,
    input,
    async (data, { db, user }) => {
      await signOutDevice(db, user.id, await currentSessionId(), data);
      return null;
    },
  );
  if (result.ok) refresh();
  return result;
}

/** Signs out every other device. */
export async function signOutOtherDevicesAction(): Promise<
  ActionResult<{ count: number }>
> {
  const result = await runAction(
    revokeOthersSchema,
    {},
    async (_data, { db, user }) =>
      signOutOtherDevices(db, user.id, await currentSessionId()),
  );
  if (result.ok) refresh();
  return result;
}

/** Turns sign-in off, with the password, at the addresses the owner ticked. */
export async function turnSignInOffAction(
  input: unknown,
): Promise<ActionResult<{ addresses: string[]; mode: SignInMode }>> {
  const result = await runAction(
    turnOffSchema,
    input,
    async (data, { db, user }) =>
      turnSignInOffHandler(
        db,
        user,
        await currentSessionId(),
        data,
        await headers(),
        await readPasswordContext(),
      ),
  );
  if (result.ok) refresh();
  return result;
}

/** Turns sign-in on, with the password; every other browser is signed out. */
export async function turnSignInOnAction(
  input: unknown,
): Promise<ActionResult<{ revokedSessions: number }>> {
  const result = await runAction(
    turnOnSchema,
    input,
    async (data, { db, user }) =>
      turnSignInOnHandler(
        db,
        user,
        await currentSessionId(),
        data,
        await headers(),
        await readPasswordContext(),
      ),
  );
  if (result.ok) refresh();
  return result;
}

/** Lets browsers at this page's address in without a password (the password first). */
export async function addAddressAction(
  input: unknown,
): Promise<ActionResult<{ addresses: string[] }>> {
  const result = await runAction(
    addAddressSchema,
    input,
    async (data, { db, user }) =>
      addAddressHandler(
        db,
        user,
        await currentSessionId(),
        data,
        await headers(),
        await readPasswordContext(),
      ),
  );
  if (result.ok) refresh();
  return result;
}

/** Forgets an address; no password, it only takes access away. */
export async function forgetAddressAction(
  input: unknown,
): Promise<ActionResult<{ addresses: string[] }>> {
  const result = await runAction(
    forgetAddressSchema,
    input,
    async (data, { db, user }) =>
      forgetAddressHandler(
        db,
        user,
        await currentSessionId(),
        data,
        await headers(),
        await readPasswordContext(),
      ),
  );
  if (result.ok) refresh();
  return result;
}
