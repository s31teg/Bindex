"use client";

import { useActionState, useRef } from "react";
import { loginAction } from "@/app/(auth)/login/actions";
import { Button, TextField } from "@/components/ui";
import { FormMessage } from "./form-message";
import { IDLE } from "./form-state";
import { useClearPasswordsWhilePending } from "./use-clear-passwords";

/** The sign-in form: username, password, one primary button. `next` is already a safe path. */
export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(loginAction, IDLE);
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
      <input type="hidden" name="next" value={next} />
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
        enterKeyHint="go"
        autoComplete="current-password"
        required
        error={error?.fields.password}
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
        busyLabel="Signing in…"
      >
        Sign in
      </Button>
    </form>
  );
}
