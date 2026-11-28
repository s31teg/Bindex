"use client";

import { useActionState } from "react";
import { changePasswordAction } from "@/app/(app)/settings/account/actions";
import { Button, TextField } from "@/components/ui";
import { FormMessage } from "./form-message";
import { IDLE } from "./form-state";

export type ChangePasswordFormProps = {
  /** Shortest password the server accepts, for the help line. */
  passwordMin: number;
};

/** Current password, new password and its confirmation. Other devices are signed out; this one stays. */
export function ChangePasswordForm({ passwordMin }: ChangePasswordFormProps) {
  const [state, formAction, pending] = useActionState(
    changePasswordAction,
    IDLE,
  );
  const error = state.status === "error" ? state : null;
  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <TextField
        label="Current password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        required
        error={error?.fields.currentPassword}
      />
      <TextField
        label="New password"
        name="newPassword"
        type="password"
        autoComplete="new-password"
        required
        minLength={passwordMin}
        error={error?.fields.newPassword}
        help={`At least ${passwordMin} characters. Your other devices are signed out.`}
      />
      <TextField
        label="Confirm new password"
        enterKeyHint="done"
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        required
        error={error?.fields.confirmPassword}
      />
      {error?.message && (
        <FormMessage kind="error">{error.message}</FormMessage>
      )}
      {state.status === "success" && (
        <FormMessage kind="success">{state.message}</FormMessage>
      )}
      <div>
        <Button
          type="submit"
          variant="primary"
          busy={pending}
          busyLabel="Changing…"
        >
          Change password
        </Button>
      </div>
    </form>
  );
}
