"use server";

import { refresh } from "next/cache";
import {
  errorState,
  type FormState,
  formString,
} from "@/components/account/form-state";
import { type ActionResult, runAction } from "@/server/actions";
import { getCurrentSession } from "@/server/auth/guards";
import {
  changePasswordForUser,
  changePasswordSchema,
  revokeOthersSchema,
  revokeSessionSchema,
  signOutDevice,
  signOutOtherDevices,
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
      changePasswordForUser(db, user.id, await currentSessionId(), data),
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
