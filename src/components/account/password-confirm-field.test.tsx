import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PASSWORD_HINTS, PasswordConfirmField } from "./password-confirm-field";

const render = (props: {
  form: keyof typeof PASSWORD_HINTS;
  signInOff: boolean;
  error?: string;
}) =>
  renderToStaticMarkup(
    <PasswordConfirmField {...props} value="" onChange={() => {}} />,
  );

describe("PasswordConfirmField", () => {
  it("is absent while sign-in is needed", () => {
    for (const form of Object.keys(
      PASSWORD_HINTS,
    ) as (keyof typeof PASSWORD_HINTS)[]) {
      expect(render({ form, signInOff: false })).toBe("");
    }
  });

  it("is present while sign-in is off, with each form's hint, raw ZPL included", () => {
    expect(PASSWORD_HINTS).toEqual({
      token: "Sign-in is off, so making a token needs your password.",
      printer:
        "Sign-in is off, so changing where Bindex connects needs your password.",
      raw: "Sign-in is off, so sending raw commands to the printer needs your password.",
      label:
        "Sign-in is off, so changing the label address needs your password.",
    });
    for (const form of Object.keys(
      PASSWORD_HINTS,
    ) as (keyof typeof PASSWORD_HINTS)[]) {
      const html = render({ form, signInOff: true });
      expect(html).toContain("Your password");
      expect(html).toContain('type="password"');
      expect(html).toContain('autoComplete="current-password"');
      expect(html).toContain(PASSWORD_HINTS[form]);
    }
  });

  it("is present after a password field error while sign-in is needed, with the error", () => {
    const html = render({
      form: "token",
      signInOff: false,
      error: "Enter your password: sign-in is off, so this change needs it.",
    });
    expect(html).toContain("Your password");
    expect(html).toContain(
      "Enter your password: sign-in is off, so this change needs it.",
    );
    expect(html).toContain('aria-invalid="true"');
  });

  it("is a 16 px password input of 48 px, so the phone does not zoom", () => {
    const html = render({ form: "raw", signInOff: true });
    expect(html).toContain("h-12");
    expect(html).toContain("type-body");
  });
});
