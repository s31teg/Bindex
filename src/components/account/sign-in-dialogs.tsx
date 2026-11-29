"use client";

import { type FormEvent, useId, useState, useTransition } from "react";
import {
  addAddressAction,
  turnSignInOffAction,
  turnSignInOnAction,
} from "@/app/(app)/settings/account/actions";
import { Button, Checkbox, Dialog, TextField } from "@/components/ui";
import { FormMessage } from "./form-message";
import { errorState } from "./form-state";
import {
  type AddressChoice,
  candidateHint,
  LOCAL_ADDRESS_ADD_WARNING,
  LOCAL_ADDRESS_WARNING,
  NETWORK_CALLOUT,
  PASSWORD_SENTENCE,
  SCRIPT_SENTENCE_ACCESS,
  SCRIPT_SENTENCE_NETWORK,
  type SignInViewOffer,
} from "./sign-in-view";
import { WarningCallout } from "./warning-callout";

type FormError = { message?: string; fields: Record<string, string> };

/** What every dialog here does with the password and its answer. */
function useDialogForm(onClose: () => void) {
  const [error, setError] = useState<FormError | null>(null);
  const [password, setPassword] = useState("");
  const [pending, startTransition] = useTransition();
  // A new key remounts the form, so the next time it opens it is blank.
  const [round, setRound] = useState(0);

  function close() {
    onClose();
    setError(null);
    setPassword("");
    setRound((value) => value + 1);
  }

  return {
    error,
    setError,
    password,
    setPassword,
    pending,
    startTransition,
    round,
    close,
  };
}

function PasswordField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
}) {
  return (
    <TextField
      label="Your password"
      name="password"
      type="password"
      autoComplete="current-password"
      enterKeyHint="done"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={error}
    />
  );
}

export type TurnOffDialogProps = {
  open: boolean;
  onClose: () => void;
  offer: Extract<SignInViewOffer, { offer: "access" | "network" }>;
  candidates: readonly AddressChoice[];
  /** Called once sign-in is off, with the words to announce. */
  onDone: (message: string) => void;
};

/** "Turn off sign-in?": what the mode in force does and does not do, the addresses, the password. */
export function TurnOffDialog({
  open,
  onClose,
  offer,
  candidates,
  onDone,
}: TurnOffDialogProps) {
  const formId = useId();
  const form = useDialogForm(onClose);
  const { error } = form;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const addresses = data.getAll("addresses").map(String);
    form.startTransition(async () => {
      const result = await turnSignInOffAction({
        password: form.password,
        addresses,
      });
      if (result.ok) {
        form.close();
        onDone("Sign-in is off.");
      } else {
        form.setPassword("");
        form.setError(errorState(result, {}));
      }
    });
  }

  return (
    <Dialog
      open={open}
      onClose={form.close}
      title="Turn off sign-in?"
      footer={
        <>
          <Button variant="secondary" onClick={form.close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="danger"
            busy={form.pending}
            busyLabel="Turning off…"
          >
            Turn off sign-in
          </Button>
        </>
      }
    >
      <form
        key={form.round}
        id={formId}
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-4"
      >
        {offer.offer === "access" ? (
          <>
            <p className="type-body m-0">
              Anyone who passes Cloudflare Access and opens Bindex at the
              addresses you choose below will be able to see and change
              everything in it without Bindex's password: parts, places, stock,
              photos, labels and the printer queue, and have photos read with
              your Anthropic key. Their changes will be recorded as yours.
            </p>
            <p className="type-body m-0">
              Bindex checks Cloudflare Access's token itself before it lets a
              browser in, so a device on your network that reaches Bindex
              directly, without Access, still gets the sign-in page.
            </p>
            <p className="type-body m-0">{SCRIPT_SENTENCE_ACCESS}</p>
          </>
        ) : (
          <>
            <p className="type-body m-0">
              Anyone who can reach Bindex at the addresses you choose below will
              be able to see and change everything in it without a password:
              parts, places, stock, photos, labels and the printer queue, and
              have photos read with your Anthropic key. Their changes will be
              recorded as yours.
            </p>
            <WarningCallout>{NETWORK_CALLOUT}</WarningCallout>
            <p className="type-body m-0">{SCRIPT_SENTENCE_NETWORK}</p>
          </>
        )}
        <p className="type-body m-0">{PASSWORD_SENTENCE}</p>
        {offer.offer === "access" && (
          <p className="type-body m-0">
            Bindex checks this page's Cloudflare Access token when you press
            Turn off sign-in.
          </p>
        )}
        <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="type-small-strong mb-1 p-0">
            Open without a password at
          </legend>
          {candidates.map((candidate) => {
            const hint = candidateHint(candidate);
            return (
              <Checkbox
                key={candidate.address}
                name="addresses"
                value={candidate.address}
                defaultChecked={candidate.ticked}
                className="items-start py-1"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="type-code break-all">
                    {candidate.address}
                  </span>
                  {hint && (
                    <span className="type-caption text-muted">{hint}</span>
                  )}
                  {candidate.kind === "local" && (
                    <span className="type-caption text-muted">
                      {LOCAL_ADDRESS_WARNING}
                    </span>
                  )}
                </span>
              </Checkbox>
            );
          })}
          {error?.fields.addresses && (
            <FormMessage kind="error">{error.fields.addresses}</FormMessage>
          )}
        </fieldset>
        <PasswordField
          value={form.password}
          onChange={form.setPassword}
          error={error?.fields.password}
        />
        {error?.message && (
          <FormMessage kind="error">{error.message}</FormMessage>
        )}
      </form>
    </Dialog>
  );
}

export type TurnOnDialogProps = {
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
};

/** "Turn on sign-in?": every other browser is signed out. */
export function TurnOnDialog({ open, onClose, onDone }: TurnOnDialogProps) {
  const formId = useId();
  const form = useDialogForm(onClose);
  const { error } = form;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    form.startTransition(async () => {
      const result = await turnSignInOnAction({ password: form.password });
      if (result.ok) {
        const count = result.data.revokedSessions;
        form.close();
        onDone(
          count === 0
            ? "Sign-in is on."
            : `Sign-in is on. Signed out ${count} other ${count === 1 ? "browser" : "browsers"}.`,
        );
      } else {
        form.setPassword("");
        form.setError(errorState(result, {}));
      }
    });
  }

  return (
    <Dialog
      open={open}
      onClose={form.close}
      title="Turn on sign-in?"
      footer={
        <>
          <Button variant="secondary" onClick={form.close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            busy={form.pending}
            busyLabel="Turning on…"
          >
            Turn on sign-in
          </Button>
        </>
      }
    >
      <form
        key={form.round}
        id={formId}
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-4"
      >
        <p className="type-body m-0">
          Every browser and phone will need your password again. All of them
          except this one are signed out now. (On an iPhone, Safari and Bindex
          on the Home Screen count as two.)
        </p>
        <PasswordField
          value={form.password}
          onChange={form.setPassword}
          error={error?.fields.password}
        />
        {error?.message && (
          <FormMessage kind="error">{error.message}</FormMessage>
        )}
      </form>
    </Dialog>
  );
}

export type AddAddressDialogProps = {
  open: boolean;
  onClose: () => void;
  mode: "access" | "network";
  /** The address this page was opened at, which is not listed. */
  address: string;
  /** A local name: the proxy warning is added. */
  local: boolean;
  onDone: (message: string) => void;
};

/** "Open here without a password?": adds this page's address to the list. */
export function AddAddressDialog({
  open,
  onClose,
  mode,
  address,
  local,
  onDone,
}: AddAddressDialogProps) {
  const formId = useId();
  const form = useDialogForm(onClose);
  const { error } = form;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    form.startTransition(async () => {
      const result = await addAddressAction({ password: form.password });
      if (result.ok) {
        form.close();
        onDone("Bindex now opens here without a password.");
      } else {
        form.setPassword("");
        form.setError(errorState(result, {}));
      }
    });
  }

  return (
    <Dialog
      open={open}
      onClose={form.close}
      title="Open here without a password?"
      footer={
        <>
          <Button variant="secondary" onClick={form.close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            busy={form.pending}
            busyLabel="Opening…"
          >
            Open here
          </Button>
        </>
      }
    >
      <form
        key={form.round}
        id={formId}
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-4"
      >
        {mode === "access" ? (
          <p className="type-body m-0">
            Anyone who passes Cloudflare Access and opens Bindex at {address}{" "}
            will be able to see and change everything in it without Bindex's
            password.
          </p>
        ) : (
          <p className="type-body m-0">
            Anything that can reach Bindex can already name this address.
            Opening it here lets browsers at {address} in without a password.
          </p>
        )}
        {local && <p className="type-body m-0">{LOCAL_ADDRESS_ADD_WARNING}</p>}
        <PasswordField
          value={form.password}
          onChange={form.setPassword}
          error={error?.fields.password}
        />
        {error?.message && (
          <FormMessage kind="error">{error.message}</FormMessage>
        )}
        {error?.fields.addresses && (
          <FormMessage kind="error">{error.fields.addresses}</FormMessage>
        )}
      </form>
    </Dialog>
  );
}
