"use client";

import { ShieldOff } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { forgetAddressAction } from "@/app/(app)/settings/account/actions";
import { Button, Card, Icon, useToast } from "@/components/ui";
import {
  AddAddressDialog,
  TurnOffDialog,
  TurnOnDialog,
} from "./sign-in-dialogs";
import {
  addressHint,
  cardVersion,
  formatSince,
  type SignInCardProps,
  type SignInViewMode,
  type ThisPageView,
} from "./sign-in-view";

export type SignInCardViewProps = SignInCardProps & {
  onTurnOff?: () => void;
  onTurnOn?: () => void;
  onAdd?: () => void;
  onForget?: (address: string) => void;
  /** The address being forgotten, if any. */
  forgetting?: string | null;
};

/** The card's lead line. Focusable by script (not by Tab) so focus has a place to land after a change. */
const Strong = ({ children }: { children: ReactNode }) => (
  <p
    tabIndex={-1}
    data-sign-in-lead=""
    className="type-body-strong m-0 flex items-center gap-2"
  >
    {children}
  </p>
);

/** "Sign-in off" with its icon: the words and the shield carry it, never colour. */
const OffStrong = ({ children }: { children: ReactNode }) => (
  <Strong>
    <Icon icon={ShieldOff} size={24} className="flex-none" />
    {children}
  </Strong>
);

const Body = ({ children }: { children: ReactNode }) => (
  <p className="type-body m-0">{children}</p>
);

const Muted = ({ children }: { children: ReactNode }) => (
  <p className="type-small m-0 text-muted">{children}</p>
);

function NeededBody({ offer }: Pick<SignInCardProps, "offer">) {
  return (
    <>
      <Strong>Sign-in needed</Strong>
      <Body>Every browser and phone signs in with your password.</Body>
      <Muted>
        You can turn it off behind Cloudflare Access, where Bindex checks
        Access's sign-in itself, or on a home network where you trust every
        device. A sign-in page in front of Bindex keeps asking on its own
        schedule.
      </Muted>
      {offer.offer === "none" && offer.why === "through-cloudflare" && (
        <Body>
          This page came through Cloudflare. To turn sign-in off behind
          Cloudflare Access, set BINDEX_ACCESS_TEAM_DOMAIN and BINDEX_ACCESS_AUD
          for Bindex and restart it (see Sign-in off in docs/deployment.md). For
          a home network, turn it off from a device at home instead.
        </Body>
      )}
      {offer.offer === "none" && offer.why === "access-needs-tunnel" && (
        <Body>
          Cloudflare Access is set up for this Bindex, so sign-in can only be
          turned off from a page that came through Access. Open Bindex at its
          Cloudflare address.
        </Body>
      )}
      {offer.offer === "access" && (
        <Body>
          Cloudflare Access is set up for this Bindex ({offer.teamDomain}).
        </Body>
      )}
    </>
  );
}

function modeWords(mode: SignInViewMode, teamDomain: string | undefined) {
  return mode === "access"
    ? `behind Cloudflare Access (${teamDomain ?? ""})`
    : "for a home network";
}

function ThisPageLines({
  view,
  onAdd,
}: {
  view: ThisPageView | null;
  onAdd: (() => void) | undefined;
}) {
  if (!view) return null;
  if (view.reason === "new-address") {
    const named = view.address !== "this address";
    return (
      <div className="flex flex-col items-start gap-2">
        <Body>
          {named ? (
            <>This address, {view.address}, still asks for the password.</>
          ) : (
            <>This address still asks for the password.</>
          )}
        </Body>
        {named && (
          <Button variant="secondary" onClick={onAdd}>
            Open here without a password
          </Button>
        )}
      </div>
    );
  }
  if (view.reason === "through-cloudflare") {
    return (
      <Body>
        This page came through Cloudflare, so it keeps asking for the password:
        sign-in is off for your home network only.
      </Body>
    );
  }
  if (view.reason === "no-access-token") {
    return (
      <Body>
        This page did not carry a valid Cloudflare Access token, so this browser
        would be asked for the password.
      </Body>
    );
  }
  return null;
}

function OffBody({
  props,
  onAdd,
  onForget,
  forgetting,
}: {
  props: SignInCardProps;
  onAdd: (() => void) | undefined;
  onForget: ((address: string) => void) | undefined;
  forgetting: string | null | undefined;
}) {
  const { mode = "network", teamDomain, since, addresses } = props;
  const date = since ? formatSince(since) : "";
  return (
    <>
      <OffStrong>Sign-in off</OffStrong>
      {mode === "access" ? (
        <Body>
          Since {date}, {modeWords(mode, teamDomain)}. Anyone who passes Access
          and opens Bindex at these addresses can see and change everything in
          it without Bindex's password:
        </Body>
      ) : (
        <Body>
          Since {date}, {modeWords(mode, teamDomain)}. Anything that can reach
          Bindex, such as any device on your network, can see and change
          everything in it without a password. Browsers get in at these
          addresses:
        </Body>
      )}
      {addresses.length === 0 ? (
        <Body>
          No address opens without a password now, so every new browser signs
          in. Add this address, or turn sign-in on.
        </Body>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {addresses.map((address) => {
              const hint = addressHint({
                thisPage: props.thisPage.includes(address),
                labelAddress: props.labelHost === address,
              });
              return (
                <li
                  key={address}
                  className="m-0 flex min-h-14 items-center gap-3 py-1"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="type-code break-all">{address}</span>
                    {hint && (
                      <span className="type-caption text-muted">{hint}</span>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    aria-label={`Forget ${address}`}
                    busy={forgetting === address}
                    busyLabel="Forgetting…"
                    disabled={forgetting != null && forgetting !== address}
                    onClick={() => onForget?.(address)}
                  >
                    Forget
                  </Button>
                </li>
              );
            })}
          </ul>
          <Muted>
            Forgetting an address stops new browsers there. Browsers already
            open keep working until you sign them out under Browsers with Bindex
            open, or turn sign-in on.
          </Muted>
        </>
      )}
      <ThisPageLines view={props.thisPageView} onAdd={onAdd} />
      <Muted>
        Other addresses show the sign-in page. A sign-in page in front of
        Bindex, such as Cloudflare Access, keeps asking on its own schedule.
      </Muted>
    </>
  );
}

/**
 * The Sign-in card as a pure function of what the server knows, so it renders
 * on the server (and in tests). The five states have their own words
 * (design-spec amendment 34); the buttons are wired by `SignInCard`.
 */
export function SignInCardView({
  onTurnOff,
  onTurnOn,
  onAdd,
  onForget,
  forgetting,
  ...props
}: SignInCardViewProps) {
  const { state, offer } = props;
  return (
    <Card eyebrow="Sign-in">
      {state === "needed" && <NeededBody offer={offer} />}
      {state === "needed" &&
        (offer.offer === "access" || offer.offer === "network") && (
          <div>
            <Button variant="secondary" onClick={onTurnOff}>
              Turn off sign-in
            </Button>
          </div>
        )}
      {state === "off" && (
        <OffBody
          props={props}
          onAdd={onAdd}
          onForget={onForget}
          forgetting={forgetting}
        />
      )}
      {state === "mismatch" && (
        <>
          <OffStrong>Sign-in off, but closed</OffStrong>
          <Body>
            {props.mode === "access"
              ? "Sign-in was turned off behind Cloudflare Access, but Bindex's Cloudflare Access settings have changed since, so no browser gets in without a password."
              : "Sign-in was turned off for a home network, but Cloudflare Access is set up for Bindex now, so no browser gets in without a password."}{" "}
            Browsers already open keep working. Turn sign-in on, then off again
            if you want it.
          </Body>
        </>
      )}
      {(state === "off" || state === "mismatch") && (
        <div>
          <Button variant="secondary" onClick={onTurnOn}>
            Turn on sign-in
          </Button>
        </div>
      )}
      {state === "forced" && (
        <>
          <Strong>Sign-in always needed</Strong>
          <Body>
            This server's settings keep sign-in on (BINDEX_SIGN_IN), so it
            cannot be turned off here.
          </Body>
        </>
      )}
      {state === "unknown" && (
        <>
          <Strong>Sign-in setting unavailable</Strong>
          <Body>
            Bindex could not read this setting just now, so every new browser is
            asked for the password. Reload the page to try again.
          </Body>
        </>
      )}
    </Card>
  );
}

/** The card with its three dialogs and the Forget button wired to the server. */
export function SignInCard(props: SignInCardProps) {
  const toast = useToast();
  const [dialog, setDialog] = useState<"off" | "on" | "add" | null>(null);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const { offer, thisPageView, mode } = props;
  const root = useRef<HTMLDivElement>(null);
  // The card as it was when a dialog succeeded; set until the page's answer
  // changes it. Then the button that opened the dialog is gone and focus would
  // fall to the top of the page, so it goes to the card's lead line instead.
  const [waitingFrom, setWaitingFrom] = useState<string | null>(null);
  const version = cardVersion(props);

  useEffect(() => {
    if (waitingFrom === null || waitingFrom === version) return;
    setWaitingFrom(null);
    const active = document.activeElement;
    if (active && active !== document.body) return;
    root.current?.querySelector<HTMLElement>("[data-sign-in-lead]")?.focus();
  }, [waitingFrom, version]);

  function forget(address: string) {
    setForgetting(address);
    startTransition(async () => {
      const result = await forgetAddressAction({ address });
      setForgetting(null);
      toast.show(
        result.ok
          ? {
              message: `Forgot ${address}. Browsers already open there keep working until you sign them out.`,
            }
          : { message: result.error.message, kind: "error" },
      );
    });
  }

  const announce = (message: string) => {
    toast.show({ message });
    setWaitingFrom(version);
  };
  const close = () => setDialog(null);
  const adding = thisPageView?.reason === "new-address" ? thisPageView : null;

  return (
    <div ref={root} className="contents">
      <SignInCardView
        {...props}
        forgetting={forgetting}
        onForget={forget}
        onTurnOff={() => setDialog("off")}
        onTurnOn={() => setDialog("on")}
        onAdd={() => setDialog("add")}
      />
      {(offer.offer === "access" || offer.offer === "network") && (
        <TurnOffDialog
          open={dialog === "off"}
          onClose={close}
          offer={offer}
          candidates={props.candidates}
          onDone={announce}
        />
      )}
      <TurnOnDialog open={dialog === "on"} onClose={close} onDone={announce} />
      {adding && (
        <AddAddressDialog
          open={dialog === "add"}
          onClose={close}
          mode={mode ?? "network"}
          address={adding.address}
          local={adding.local}
          onDone={announce}
        />
      )}
    </div>
  );
}
