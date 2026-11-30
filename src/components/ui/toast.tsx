"use client";

import type { LucideIcon } from "lucide-react";
import { Check, Info, TriangleAlert, X } from "lucide-react";
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { cx } from "./cx";
import { Icon } from "./icon";
import { IconButton } from "./icon-button";
import {
  createToastController,
  type ToastInput,
  type ToastKind,
  toastRegion,
} from "./toast-controller";

export {
  ACTION_BAR_HEIGHT,
  type ToastInput,
  type ToastKind,
} from "./toast-controller";

export type ToastApi = {
  /** Shows a toast, replacing any current one. Returns its id. */
  show: (input: ToastInput) => number;
  /** Removes the current toast. */
  dismiss: () => void;
};

const ICONS: Record<ToastKind, LucideIcon> = {
  success: Check,
  info: Info,
  error: TriangleAlert,
};

const ToastContext = createContext<ToastApi | null>(null);

/** Shows toasts from any client component under a ToastProvider. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>");
  return api;
}

export type ToastViewProps = {
  message: string;
  kind?: ToastKind;
  action?: { label: string; onAction: () => void };
  /** Shows a dismiss button; used for errors, which do not time out. */
  onDismiss?: () => void;
  className?: string;
};

/**
 * The toast itself: an inverse ink strip (never tinted red; the icon and the
 * words carry an error), 52 px, a 20 px icon, one sentence and an optional
 * action in accent-on-inverse. Exported so it can also be shown in place.
 */
export function ToastView({
  message,
  kind = "success",
  action,
  onDismiss,
  className,
}: ToastViewProps) {
  return (
    <div
      className={cx(
        "type-body box-border flex min-h-13 w-full items-center gap-3 rounded-md bg-inverse py-1 pr-1 pl-4 text-on-inverse",
        className,
      )}
    >
      <Icon icon={ICONS[kind]} size={20} />
      <span className="min-w-0 flex-1">{message}</span>
      {action && (
        <button
          type="button"
          onClick={action.onAction}
          className="type-button h-11 flex-none px-3 text-accent-on-inverse underline underline-offset-[3px]"
        >
          {action.label}
        </button>
      )}
      {onDismiss && (
        <IconButton
          icon={X}
          iconSize={20}
          label="Dismiss"
          onClick={onDismiss}
          className="text-on-inverse active:bg-transparent"
        />
      )}
    </div>
  );
}

export type ToastProviderProps = {
  children: ReactNode;
  /**
   * CSS length from the bottom edge to the top of the tab bar, including the
   * safe-area inset. The toast sits 8 px above it. The signed-in shell passes
   * "calc(4rem + 1px + env(safe-area-inset-bottom))".
   */
  bottomOffset?: string;
  /**
   * The same from 1024 px up, where the tab bar is gone (the shell passes
   * "0px"). Defaults to `bottomOffset`.
   */
  bottomOffsetLg?: string;
};

/**
 * Hosts one toast at a time at the bottom of the screen. Two live regions
 * stay mounted: role="status" (polite) for success and info, role="alert"
 * for errors, so a new toast is announced. The signed-in shell mounts the one
 * provider, above the pages, so a toast (an Undo, say) survives navigation;
 * screens call useToast() and never mount another.
 */
export function ToastProvider({
  children,
  bottomOffset = "env(safe-area-inset-bottom)",
  bottomOffsetLg,
}: ToastProviderProps) {
  const [controller] = useState(createToastController);
  const current = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    () => null,
  );
  const { show, dismiss } = controller;
  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);
  const kind = current?.kind ?? "success";
  const action = current?.action;
  const region = current ? toastRegion(current) : null;

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] pb-[calc(var(--toast-bottom)+var(--toast-extra)+8px)] lg:pb-[calc(var(--toast-bottom-lg)+8px)]"
        style={
          {
            "--toast-bottom": bottomOffset,
            "--toast-bottom-lg": bottomOffsetLg ?? bottomOffset,
            // A fixed ActionBar on the screen publishes its height; the toast
            // sits 8 px above it instead of covering the primary action.
            "--toast-extra": "var(--action-bar-offset, 0px)",
          } as CSSProperties
        }
      >
        {/* data-toast-box: the box a toast takes (no height while none shows), for a screen that keeps a field clear of it (keep-above-toast.ts). */}
        <div data-toast-box="" className="pointer-events-auto w-full max-w-md">
          <output className="block" aria-live="polite" aria-atomic="true">
            {current && region === "status" && (
              <ToastView
                key={current.id}
                message={current.message}
                kind={kind}
                action={
                  action && {
                    label: action.label,
                    // Dismiss first: the action may show a toast of its own ("Restored").
                    onAction: () => {
                      dismiss();
                      action.onAction();
                    },
                  }
                }
                className="animate-toast-in"
              />
            )}
          </output>
          <div role="alert" aria-atomic="true">
            {current && region === "alert" && (
              <ToastView
                key={current.id}
                message={current.message}
                kind="error"
                action={
                  action && {
                    label: action.label,
                    // Dismiss first: the action may show a toast of its own ("Restored").
                    onAction: () => {
                      dismiss();
                      action.onAction();
                    },
                  }
                }
                onDismiss={dismiss}
                className="animate-toast-in"
              />
            )}
          </div>
          {/* A toast that repeats what was just announced: shown, not announced. */}
          {current && region === "none" && (
            <ToastView
              key={current.id}
              message={current.message}
              kind={kind}
              action={
                action && {
                  label: action.label,
                  onAction: () => {
                    dismiss();
                    action.onAction();
                  },
                }
              }
              onDismiss={kind === "error" ? dismiss : undefined}
              className="animate-toast-in"
            />
          )}
        </div>
      </div>
    </ToastContext.Provider>
  );
}
