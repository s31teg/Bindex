import "server-only";
import type {
  AddressChoice,
  SignInCardProps,
  ThisPageView,
} from "@/components/account/sign-in-view";
import type { Database } from "@/server/db/types";
import { requestAddresses } from "./request-addresses";
import {
  type AddressCandidate,
  addressCandidates,
  decideOpen,
  getSignInState,
  type OpenDecision,
  type SignInState,
  turnOffOffer,
} from "./sign-in";

/**
 * Whether a form that makes one of the protected changes should ask for the
 * password now: sign-in is off, or was turned off and the Access settings have
 * changed since (the server still asks). An unreadable state shows no field:
 * the server asks all the same, and its answer brings the field up.
 */
export async function passwordAskedNow(db: Database): Promise<boolean> {
  const state = await getSignInState(db);
  return state.state === "off" || state.state === "mismatch";
}

/**
 * Would this browser be let in again without the password? True only while
 * sign-in is off and this request would open at /enter. Sign out is hidden
 * for such a browser (it would end signed in again) and shown for every other
 * one, which would be asked for the password after it. Any failure is false.
 */
export async function opensWithoutPassword(
  db: Database,
  headers: Headers,
): Promise<boolean> {
  try {
    return (await decideOpen(db, headers)).open;
  } catch {
    return false;
  }
}

/** What this request would get from /enter, in the words the card needs. */
export function describeThisPage(
  decision: OpenDecision,
  candidates: readonly AddressCandidate[],
): ThisPageView {
  if (decision.open) return { reason: "open" };
  switch (decision.reason) {
    case "new-address": {
      const known = candidates.find(
        (candidate) => candidate.address === decision.address,
      );
      return {
        reason: "new-address",
        address: decision.address,
        local: known?.kind === "local",
      };
    }
    case "through-cloudflare":
      return { reason: "through-cloudflare" };
    case "no-access-token":
      return { reason: "no-access-token" };
    default:
      return { reason: "other" };
  }
}

/**
 * Everything the Sign-in card shows, read fresh (nothing caches the state).
 * While sign-in is needed nothing here fetches anything from Cloudflare: the
 * token is checked only when sign-in is off behind Access, to say whether this
 * page's own request would open.
 */
export async function loadSignInCard(
  db: Database,
  headers: Headers,
): Promise<{ props: SignInCardProps; state: SignInState }> {
  const state = await getSignInState(db);
  const offer = turnOffOffer(headers);
  const candidates: AddressChoice[] = await addressCandidates(db, headers);
  const thisPage = requestAddresses(headers) ?? [];
  const labelHost =
    candidates.find((candidate) => candidate.labelAddress)?.address ?? null;
  const base = { offer, candidates, thisPage, labelHost, addresses: [] };

  if (state.state === "off") {
    const decision = await decideOpen(db, headers);
    const props: SignInCardProps = {
      ...base,
      state: "off",
      mode: state.mode,
      since: state.since.toISOString(),
      addresses: state.addresses,
      thisPageView: describeThisPage(decision, candidates),
      ...(state.mode === "access"
        ? { teamDomain: state.access.teamDomain }
        : {}),
    };
    return { props, state };
  }
  const props: SignInCardProps = {
    ...base,
    state: state.state,
    thisPageView: null,
    ...(state.state === "mismatch" ? { mode: state.mode } : {}),
    ...(offer.offer === "access" ? { teamDomain: offer.teamDomain } : {}),
  };
  return { props, state };
}
