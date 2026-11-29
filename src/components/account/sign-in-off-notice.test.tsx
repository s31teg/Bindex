import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignInOffNotice, signInOffNoticeText } from "./sign-in-off-notice";

const render = (decision: Parameters<typeof SignInOffNotice>[0]["decision"]) =>
  renderToStaticMarkup(<SignInOffNotice decision={decision} />);

describe("SignInOffNotice (5.8)", () => {
  it("a new address names the address and says to add it after signing in", () => {
    const html = render({ reason: "new-address", address: "bindex.local" });
    expect(html).toContain(
      "Sign-in is off for this Bindex, but this address is new to it: bindex.local. Sign in only if bindex.local is an address you set up for Bindex. To open it here without a password, add it in Settings &gt; Account after you sign in.",
    );
    expect(html).toContain("lucide-shield-off");
    expect(html).toContain('role="note"');
  });

  it("an address that could not be read reads this address", () => {
    expect(
      signInOffNoticeText({ reason: "new-address", address: "this address" }),
    ).toContain("this address is new to it: this address.");
  });

  it("through Cloudflare on a home network", () => {
    expect(render({ reason: "through-cloudflare" })).toContain(
      "Sign-in is off for this Bindex on your home network only, so a page that comes through Cloudflare asks for the password.",
    );
  });

  it("no valid Access token", () => {
    expect(render({ reason: "no-access-token" })).toContain(
      "Sign-in is off for this Bindex behind Cloudflare Access, but this page did not carry a valid Access token, so Bindex asks for the password here.",
    );
  });

  it("mismatch", () => {
    expect(render({ reason: "access-changed" })).toContain(
      "Sign-in is off for this Bindex, but its Cloudflare Access settings have changed since, so Bindex asks for the password. Turn sign-in on, and off again if you want it, in Settings &gt; Account.",
    );
  });

  it("shows nothing for needed", () => {
    expect(render({ reason: "needed" })).toBe("");
    expect(signInOffNoticeText({ reason: "needed" })).toBeNull();
  });
});
