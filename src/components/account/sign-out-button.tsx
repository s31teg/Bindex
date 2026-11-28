"use client";

import { LogOut } from "lucide-react";
import { useFormStatus } from "react-dom";
import { signOutAction } from "@/app/(auth)/sign-out/actions";
import { Button, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

function Submit({ variant }: { variant: "row" | "button" }) {
  const { pending } = useFormStatus();
  if (variant === "button") {
    return (
      <Button
        type="submit"
        variant="secondary"
        icon={LogOut}
        busy={pending}
        busyLabel="Signing out…"
      >
        Sign out
      </Button>
    );
  }
  return (
    <button
      type="submit"
      disabled={pending}
      className={cx(
        "type-body-strong box-border flex min-h-18 w-full items-center gap-3 px-4 text-left text-ink focus-visible:outline-offset-[-2px] active:bg-surface-2",
        "disabled:text-muted",
      )}
    >
      <Icon icon={LogOut} size={24} />
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}

/**
 * Sign out for this device: a form posting to the sign-out action, so it works
 * before the page has hydrated. "row" fills a row of the More menu; "button"
 * is a secondary button for the account page.
 */
export function SignOutButton({
  variant = "button",
}: {
  variant?: "row" | "button";
}) {
  return (
    <form
      action={signOutAction}
      className={variant === "row" ? "flex" : undefined}
    >
      <Submit variant={variant} />
    </form>
  );
}
