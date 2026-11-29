"use client";

import { Check, Laptop, Smartphone } from "lucide-react";
import { useState, useTransition } from "react";
import {
  signOutDeviceAction,
  signOutOtherDevicesAction,
} from "@/app/(app)/settings/account/actions";
import { Button, Icon, useToast } from "@/components/ui";
import { sortDevices } from "./device";

export type DeviceRow = {
  id: string;
  /** "Safari on iPhone". */
  name: string;
  current: boolean;
  /** When it was last used, already formatted ("Today 14:02"). */
  lastUsed: string;
  /** For the <time> element. */
  lastUsedIso: string;
};

/** The "This device" tag: words and a check, in the neutral chip fill. */
function ThisDeviceTag() {
  return (
    <span className="type-chip inline-flex h-6 flex-none items-center gap-1 rounded-sm bg-surface-2 px-2 text-ink">
      <Icon icon={Check} size={16} />
      This device
    </span>
  );
}

/** The words that name what the list holds: devices while sign-in is needed, browsers while it is off. */
export function deviceWords(browsers: boolean) {
  const noun = browsers ? "browser" : "device";
  return {
    signOutAll: `Sign out all other ${noun}s`,
    none: browsers
      ? "No other browsers have Bindex open."
      : "No other devices are signed in.",
    one: `Signed out that ${noun}.`,
    others: (count: number) =>
      count === 1
        ? `Signed out 1 other ${noun}.`
        : `Signed out ${count} other ${noun}s.`,
  };
}

export type DeviceListViewProps = {
  devices: readonly DeviceRow[];
  /** While sign-in is off the list holds browsers, and the words say so. */
  browsers?: boolean;
  /** A sentence above the list (while sign-in is off, what the list now is). */
  intro?: string | undefined;
  /** Id of the device being signed out, if any. */
  busyId?: string | null;
  allBusy?: boolean;
  onSignOut?: (id: string) => void;
  onSignOutOthers?: () => void;
};

/** The presentational list: this device marked, a Sign out per other device, and Sign out all others. */
export function DeviceListView({
  devices: unsorted,
  browsers = false,
  intro,
  busyId = null,
  allBusy = false,
  onSignOut,
  onSignOutOthers,
}: DeviceListViewProps) {
  const devices = sortDevices(unsorted);
  const others = devices.filter((device) => !device.current);
  const words = deviceWords(browsers);
  return (
    <div className="flex flex-col gap-3">
      {intro && <p className="type-small m-0 text-muted">{intro}</p>}
      <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
        {devices.map((device) => (
          <li
            key={device.id}
            className="m-0 flex min-h-16 items-center gap-3 py-2"
          >
            <Icon
              icon={
                /iPhone|Android|iPad/.test(device.name) ? Smartphone : Laptop
              }
              size={24}
              className="text-muted"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="type-body-strong flex flex-wrap items-center gap-x-2 gap-y-1">
                {device.name}
                {device.current && <ThisDeviceTag />}
              </span>
              <span className="type-caption text-muted">
                Last used{" "}
                <time dateTime={device.lastUsedIso}>{device.lastUsed}</time>
              </span>
            </div>
            {!device.current && (
              <Button
                variant="secondary"
                busy={busyId === device.id}
                busyLabel="Signing out…"
                disabled={allBusy || (busyId !== null && busyId !== device.id)}
                aria-label={`Sign out ${device.name}, last used ${device.lastUsed}`}
                onClick={() => onSignOut?.(device.id)}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      {others.length > 0 ? (
        <div>
          <Button
            variant="secondary"
            busy={allBusy}
            busyLabel="Signing out…"
            disabled={busyId !== null}
            onClick={() => onSignOutOthers?.()}
          >
            {words.signOutAll}
          </Button>
        </div>
      ) : (
        <p className="type-small m-0 text-muted">{words.none}</p>
      )}
    </div>
  );
}

/** The signed-in devices with their actions wired to the server. */
export function DeviceList({
  devices,
  intro,
  browsers = false,
}: {
  devices: readonly DeviceRow[];
  intro?: string | undefined;
  browsers?: boolean;
}) {
  const words = deviceWords(browsers);
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [allBusy, setAllBusy] = useState(false);

  function signOut(id: string) {
    setBusyId(id);
    startTransition(async () => {
      const result = await signOutDeviceAction({ sessionId: id });
      setBusyId(null);
      toast.show(
        result.ok
          ? { message: words.one }
          : { message: result.error.message, kind: "error" },
      );
    });
  }

  function signOutOthers() {
    setAllBusy(true);
    startTransition(async () => {
      const result = await signOutOtherDevicesAction();
      setAllBusy(false);
      toast.show(
        result.ok
          ? {
              message: words.others(result.data.count),
            }
          : { message: result.error.message, kind: "error" },
      );
    });
  }

  return (
    <DeviceListView
      devices={devices}
      browsers={browsers}
      intro={intro}
      busyId={busyId}
      allBusy={allBusy}
      onSignOut={signOut}
      onSignOutOthers={signOutOthers}
    />
  );
}
