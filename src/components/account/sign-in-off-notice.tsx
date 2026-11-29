import { ShieldOff } from "lucide-react";
import { Icon } from "@/components/ui";

/** Why this page asks for the password although sign-in is off. */
export type SignInOffDecision =
  | { reason: "needed" }
  | { reason: "access-changed" }
  | { reason: "through-cloudflare" }
  | { reason: "no-access-token" }
  | { reason: "new-address"; address: string };

/** The words of the notice for a decision, or null when there is none (5.8). */
export function signInOffNoticeText(
  decision: SignInOffDecision,
): string | null {
  switch (decision.reason) {
    case "new-address": {
      const address = decision.address;
      return `Sign-in is off for this Bindex, but this address is new to it: ${address}. Sign in only if ${address} is an address you set up for Bindex. To open it here without a password, add it in Settings > Account after you sign in.`;
    }
    case "through-cloudflare":
      return "Sign-in is off for this Bindex on your home network only, so a page that comes through Cloudflare asks for the password.";
    case "no-access-token":
      return "Sign-in is off for this Bindex behind Cloudflare Access, but this page did not carry a valid Access token, so Bindex asks for the password here.";
    case "access-changed":
      return "Sign-in is off for this Bindex, but its Cloudflare Access settings have changed since, so Bindex asks for the password. Turn sign-in on, and off again if you want it, in Settings > Account.";
    default:
      return null;
  }
}

/**
 * A line above the sign-in form for a browser that already knows this Bindex
 * and finds sign-in off elsewhere but not here. The login page shows it only
 * to a browser holding a valid known-device cookie; everyone else sees the
 * plain form.
 */
export function SignInOffNotice({ decision }: { decision: SignInOffDecision }) {
  const text = signInOffNoticeText(decision);
  if (!text) return null;
  return (
    <p
      role="note"
      className="type-small m-0 flex items-start gap-2 rounded-md border border-wall bg-surface-2 p-3 text-ink"
    >
      <Icon icon={ShieldOff} size={20} className="flex-none" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}
