import { TextField } from "@/components/ui";

/** The sentence under the field, by the form that asks (5.7). */
export const PASSWORD_HINTS = {
  token: "Sign-in is off, so making a token needs your password.",
  printer:
    "Sign-in is off, so changing where Bindex connects needs your password.",
  raw: "Sign-in is off, so sending raw commands to the printer needs your password.",
  label: "Sign-in is off, so changing the label address needs your password.",
} as const;

export type PasswordConfirmForm = keyof typeof PASSWORD_HINTS;

export type PasswordConfirmFieldProps = {
  /** Which form asks, so the hint names its change. */
  form: PasswordConfirmForm;
  /** Sign-in is off (or mismatched): the change needs the password. */
  signInOff: boolean;
  /** The server's answer for the `password` field, when it gave one. */
  error?: string | undefined;
  value: string;
  onChange: (value: string) => void;
};

/**
 * "Your password", for the changes that still need it while sign-in is off.
 * Absent while sign-in is needed, unless the server has just answered with a
 * `password` error (the state changed while the page was open, or could not be
 * read), so the owner can always answer it.
 */
export function PasswordConfirmField({
  form,
  signInOff,
  error,
  value,
  onChange,
}: PasswordConfirmFieldProps) {
  if (!signInOff && !error) return null;
  return (
    <TextField
      label="Your password"
      name="password"
      type="password"
      autoComplete="current-password"
      enterKeyHint="done"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      help={PASSWORD_HINTS[form]}
      error={error}
    />
  );
}
