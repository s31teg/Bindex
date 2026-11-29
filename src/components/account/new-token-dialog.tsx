"use client";

import { TriangleAlert } from "lucide-react";
import { type FormEvent, useId, useState, useTransition } from "react";
import { createTokenAction } from "@/app/(app)/settings/api/actions";
import type { NewTokenResult } from "@/app/(app)/settings/api/handlers";
import {
  Button,
  Checkbox,
  CodeBlock,
  Dialog,
  Icon,
  Select,
  TextField,
} from "@/components/ui";
import { FormMessage } from "./form-message";
import { PasswordConfirmField } from "./password-confirm-field";

/** What each scope allows, in one line. */
export const SCOPE_CHOICES = [
  {
    scope: "read",
    help: "Search and look things up. Nothing can change.",
  },
  {
    scope: "write",
    help: "Also record usage and receipts, move stock and add items.",
  },
  { scope: "print", help: "Print labels." },
  { scope: "admin", help: "Everything above. Not needed for Claude." },
] as const;

const EXPIRY_LABELS = [
  ["never", "No expiry"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["365", "1 year"],
] as const;

/** The warning above a token that is shown once. */
export function OnceNotice() {
  return (
    <p
      role="note"
      className="type-small-strong m-0 flex items-start gap-2 rounded-md border border-wall bg-surface-2 p-3 text-ink"
    >
      <Icon icon={TriangleAlert} size={20} />
      <span>
        This token will not be shown again. Copy it now and keep it somewhere
        safe: anyone who holds it can use the scopes you gave it.
      </span>
    </p>
  );
}

type FormError = { message?: string; fields: Record<string, string> };

/**
 * "New token": name, scopes with a line each on what they allow, an optional
 * expiry. After it is created the same dialog shows the token once, with a
 * Copy button and a warning. Closing the dialog drops the token from memory.
 */
export function NewTokenDialog({
  open,
  onClose,
  signInOff = false,
}: {
  open: boolean;
  onClose: () => void;
  /** Sign-in is off: making a token needs the password. */
  signInOff?: boolean;
}) {
  const formId = useId();
  const [created, setCreated] = useState<NewTokenResult | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const [pending, startTransition] = useTransition();
  const [password, setPassword] = useState("");
  // A new key remounts the form, so the next time it opens it is blank.
  const [round, setRound] = useState(0);

  function close() {
    onClose();
    setCreated(null);
    setError(null);
    setPassword("");
    setRound((value) => value + 1);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name") ?? ""),
      scopes: form.getAll("scopes").map(String),
      expires: String(form.get("expires") ?? "never"),
      password,
    };
    startTransition(async () => {
      const result = await createTokenAction(input);
      setPassword("");
      if (result.ok) {
        setError(null);
        setCreated(result.data);
      } else {
        setError({
          message:
            result.error.fields === undefined
              ? result.error.message
              : undefined,
          fields: result.error.fields ?? {},
        });
      }
    });
  }

  if (created) {
    return (
      <Dialog
        open={open}
        onClose={close}
        dismissOnBackdrop={false}
        title="Copy your token"
        footer={
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <OnceNotice />
          <CodeBlock code={created.token} title={created.name} wrap />
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="New token"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            busy={pending}
            busyLabel="Creating…"
          >
            Create token
          </Button>
        </>
      }
    >
      <form
        key={round}
        id={formId}
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        <TextField
          label="Name"
          name="name"
          required
          maxLength={80}
          autoComplete="off"
          placeholder="Claude Code on the laptop"
          error={error?.fields.name}
        />
        <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="type-small-strong mb-1 p-0">Scopes</legend>
          {SCOPE_CHOICES.map(({ scope, help }) => (
            <Checkbox
              key={scope}
              name="scopes"
              value={scope}
              defaultChecked={scope === "read"}
              className="items-start py-1"
            >
              <span className="flex min-w-0 flex-col">
                <span className="type-body-strong">{scope}</span>
                <span className="type-caption text-muted">{help}</span>
              </span>
            </Checkbox>
          ))}
          {error?.fields.scopes && (
            <FormMessage kind="error">{error.fields.scopes}</FormMessage>
          )}
        </fieldset>
        <Select
          label="Expires"
          name="expires"
          defaultValue="never"
          help="Optional. Without an expiry a token works until you revoke it."
          error={error?.fields.expires}
        >
          {EXPIRY_LABELS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <PasswordConfirmField
          form="token"
          signInOff={signInOff}
          value={password}
          onChange={setPassword}
          error={error?.fields.password}
        />
        {error?.message && (
          <FormMessage kind="error">{error.message}</FormMessage>
        )}
      </form>
    </Dialog>
  );
}
