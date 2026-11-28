import { TextField, type TextFieldProps } from "./text-field";

/**
 * Text fields whose content a phone keyboard must leave exactly as typed.
 * iOS otherwise capitalises, autocorrects or completes "M3", "AB012" or a host
 * name. One component per kind keeps every screen on the same attributes.
 */

type TypedFieldProps = Omit<
  TextFieldProps,
  "mono" | "autoCapitalize" | "autoCorrect" | "spellCheck" | "autoComplete"
>;

/** A size such as M3×5×4: monospaced, upper-case keys, no autocorrect or spellcheck. */
export function SpecField(props: TypedFieldProps) {
  return (
    <TextField
      enterKeyHint="next"
      {...props}
      mono
      autoComplete="off"
      autoCapitalize="characters"
      autoCorrect="off"
      spellCheck={false}
    />
  );
}

/** A product or short code: the same keyboard as a spec. */
export function CodeField(props: TypedFieldProps) {
  return <SpecField {...props} />;
}

/** A web or host address: lower case, no autocorrect or spellcheck, the URL keyboard. */
export function AddressField({
  mono = false,
  ...props
}: TypedFieldProps & { mono?: boolean }) {
  return (
    <TextField
      inputMode="url"
      enterKeyHint="next"
      {...props}
      mono={mono}
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
    />
  );
}
