/**
 * What the Account page tells the Sign-in card, as plain data (it crosses from
 * the server to the browser). The shapes match the server's `SignInMode`,
 * `TurnOffOffer` and `AddressCandidate` (src/server/auth/sign-in.ts) without
 * importing server code, and the words live here so the card, the dialogs and
 * their tests say the same thing.
 */

import { MONTHS_SHORT } from "@/lib/months";

export type SignInViewMode = "access" | "network";

export type SignInViewOffer =
  | { offer: "access"; teamDomain: string }
  | { offer: "network" }
  | {
      offer: "none";
      why:
        | "through-cloudflare"
        | "access-needs-tunnel"
        | "access-invalid"
        | "forced";
    };

export type AddressChoice = {
  address: string;
  thisPage: boolean;
  labelAddress: boolean;
  /** local: localhost, a loopback literal, or a name with no dot. */
  kind: "name" | "ip" | "local";
  /** The default state of its box in the turn-off dialog. */
  ticked: boolean;
};

/** What this very request would get from /enter, for the list's last lines. */
export type ThisPageView =
  | { reason: "open" }
  | { reason: "new-address"; address: string; local: boolean }
  | { reason: "through-cloudflare" }
  | { reason: "no-access-token" }
  | { reason: "other" };

/**
 * True when this very request would be let in again without the password:
 * Sign out is hidden for that browser (it would end signed in again) and
 * shown for every other one, because after it the password is asked.
 */
export function reopensWithoutPassword(view: ThisPageView | null): boolean {
  return view?.reason === "open";
}

/**
 * What the card shows, as one string: it changes when the state, the list of
 * addresses or what this page would get changes. After a change the owner made
 * the button that opened the dialog is gone, so the card moves keyboard focus
 * to its lead line once this value is new.
 */
export function cardVersion(props: SignInCardProps): string {
  return JSON.stringify([
    props.state,
    props.mode ?? null,
    props.addresses,
    props.thisPageView?.reason ?? null,
  ]);
}

export type SignInCardState =
  | "needed"
  | "off"
  | "forced"
  | "unknown"
  | "mismatch";

export type SignInCardProps = {
  state: SignInCardState;
  /** The mode of the stored row (off and mismatch). */
  mode?: SignInViewMode;
  /** Behind Access: the team domain of the row (off) or of the offer. */
  teamDomain?: string;
  /** When it was turned off, an ISO time. */
  since?: string;
  /** The addresses at which a browser opens without a password. */
  addresses: string[];
  /** The label address's host, when there is one. */
  labelHost: string | null;
  /** This request's own addresses (Host and X-Forwarded-Host). */
  thisPage: string[];
  thisPageView: ThisPageView | null;
  offer: SignInViewOffer;
  candidates: AddressChoice[];
};

/**
 * "29 Nov 2026", the UTC day: the getters and the month names (`MONTHS_SHORT`)
 * are the same on every machine, so the server and a phone write the same text
 * in the first render of the sign-in card.
 */
export function formatSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** The hint under an address: this page's address, the label address, or both. */
export function addressHint(input: {
  thisPage: boolean;
  labelAddress: boolean;
}): string | null {
  const parts: string[] = [];
  if (input.thisPage) parts.push("This page's address");
  if (input.labelAddress) parts.push("Label address");
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The hint under a box of the turn-off dialog (5.2). */
export function candidateHint(input: {
  thisPage: boolean;
  labelAddress: boolean;
}): string | null {
  if (input.thisPage && input.labelAddress) {
    return "This page's address and the label address";
  }
  if (input.thisPage) return "This page's address";
  if (input.labelAddress) return "Label address";
  return null;
}

export const LOCAL_ADDRESS_WARNING =
  "A reverse proxy on this computer may send this name on every request, and ticking it would open Bindex to every request through that proxy. Tick it only if you open Bindex at this name yourself.";

/** The same warning for the "Open here without a password?" dialog, which has no box to tick. */
export const LOCAL_ADDRESS_ADD_WARNING =
  "A reverse proxy on this computer may send this name on every request, and opening it here would open Bindex to every request through that proxy. Open it only if you open Bindex at this name yourself.";

export const PASSWORD_SENTENCE =
  "Your password is still needed to turn sign-in back on, to change the password, to make an API token, to add an address, to change a printer's address or the label address, and to send raw ZPL to a printer.";

export const SCRIPT_SENTENCE_ACCESS =
  "A script that passes Access (with a service token, for example) can use the parts of the API the screens use, including the full export. Claude (MCP), and the API's settings, printer and token endpoints, keep needing an API token.";

export const SCRIPT_SENTENCE_NETWORK =
  "A script that can reach Bindex can do the same through the parts of the API the screens use, including the full export. Claude (MCP), and the API's settings, printer and token endpoints, keep needing an API token.";

export const NETWORK_CALLOUT =
  "This is for a home network where you trust every device. The addresses below do not keep anyone out: any phone, computer or smart device on your network, and any program on this computer, can name them and get in without a password. They only stop a website that points a name of its own at Bindex. Requests that come through Cloudflare keep asking for the password. Never use this when Bindex can be reached from the internet through a forwarded port, a public IP address or a proxy other than Cloudflare.";
