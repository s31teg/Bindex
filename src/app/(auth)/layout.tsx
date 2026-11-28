import type { ReactNode } from "react";
import { NoScriptReveal } from "@/components/no-script-notice";
import { Lockup } from "@/components/ui";

/**
 * Without scripts the form streams in as separate pieces after this layout,
 * outside `main`: first the heading (and any text), then the form itself.
 * Let the shell shrink to its content, give the pieces the width and gutters
 * `main` would, and draw the heading as plain text above a card that holds the
 * form, so the page reads as one.
 */
const NO_SCRIPT_CSS = [
  "[data-auth-shell]{min-height:0!important;padding-bottom:0!important}",
  'div[hidden][id^="S:"]{box-sizing:border-box;width:100%;max-width:26rem;margin:0 auto;padding:0 1rem}',
  'div[hidden][id^="S:"]>section{margin-top:1.5rem;padding:0 0 1rem;border:0;background:none}',
  'div[hidden][id^="S:"]>form{padding:1.5rem;margin-bottom:2rem;border:1px solid var(--color-wall);border-radius:var(--radius-lg);background:var(--color-surface)}',
].join("");

/**
 * The layout of /setup and /login, outside the signed-in shell: the lockup and
 * one card, nothing else. Top-aligned on a phone so the keyboard does not push
 * the form off screen; centred from 640 px up.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div
      data-auth-shell=""
      className="flex min-h-dvh flex-col items-center bg-bg px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-ink sm:justify-center"
    >
      <main className="flex w-full max-w-sm flex-col gap-6">
        <Lockup height={40} />
        {children}
      </main>
      <NoScriptReveal css={NO_SCRIPT_CSS} />
    </div>
  );
}
