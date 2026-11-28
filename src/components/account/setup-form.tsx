"use client";

import { useActionState, useRef } from "react";
import { setupAction } from "@/app/(auth)/setup/actions";
import { Button, TextField } from "@/components/ui";
import { FormMessage } from "./form-message";
import { IDLE } from "./form-state";
import { useClearPasswordsWhilePending } from "./use-clear-passwords";

export type SetupFormProps = {
  /** Shortest password the server accepts, for the help line. */
  passwordMin: number;
};

/** First-run: the one-time code, a username, a password and its confirmation. */
export function SetupForm({ passwordMin }: SetupFormProps) {
  const [state, formAction, pending] = useActionState(setupAction, IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  useClearPasswordsWhilePending(formRef, pending);
  const error = state.status === "error" ? state : null;
  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      className="flex flex-col gap-4"
    >
      <TextField
        label="Setup code"
        name="code"
        mono
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        required
        placeholder="ABCD-1234"
        defaultValue={error?.values.code ?? ""}
        error={error?.fields.code}
        help="Eight characters, from the app's log."
      />
      <TextField
        label="Username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        defaultValue={error?.values.username ?? ""}
        error={error?.fields.username}
      />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={passwordMin}
        error={error?.fields.password}
        help={`At least ${passwordMin} characters.`}
      />
      <TextField
        label="Confirm password"
        enterKeyHint="go"
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        required
        error={error?.fields.confirmPassword}
      />
      {error?.message && (
        <FormMessage kind="error">{error.message}</FormMessage>
      )}
      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        busy={pending}
        busyLabel="Creating account…"
      >
        Create account
      </Button>
    </form>
  );
}
