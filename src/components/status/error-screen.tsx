"use client";

import { RotateCw } from "lucide-react";
import { PageBody, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusScreen } from "./status-screen";

export type ErrorScreenProps = {
  /** What an error boundary is given. Only the digest is shown, never the message or a stack. */
  error: { digest?: string };
  /** Tries the page again. */
  retry: () => void;
  /** Inside the signed-in shell (true) or a page of its own (false). */
  framed: boolean;
  /** Where the second action goes: Inventory when signed in, Sign in otherwise. */
  home: { href: string; label: string };
};

export const ERROR_TITLE = "Something went wrong";
export const ERROR_TEXT =
  "Bindex could not show this page. Try again; if it keeps happening, check that the app and its database are running, and read the app's log (docker compose logs app).";

/**
 * What a crash looks like: what went wrong in plain words, Try again, and a way
 * out. No stack trace and no error message: the server's digest is the
 * reference to look for in the logs.
 */
export function ErrorScreen({ error, retry, framed, home }: ErrorScreenProps) {
  const tryAgain = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button variant="secondary" icon={RotateCw} onClick={() => retry()}>
        Try again
      </Button>
      <Button variant="ghost" href={home.href}>
        {home.label}
      </Button>
    </div>
  );
  if (!framed) {
    return (
      <StatusScreen
        title={ERROR_TITLE}
        reference={error.digest}
        action={tryAgain}
      >
        {ERROR_TEXT}
      </StatusScreen>
    );
  }
  return (
    <>
      <PageHeader title={ERROR_TITLE} />
      <PageBody className="lg:max-w-3xl">
        <div role="alert">
          <EmptyState title={ERROR_TITLE} action={tryAgain}>
            {ERROR_TEXT}
          </EmptyState>
        </div>
        {error.digest && (
          <p className="type-caption m-0 text-center text-muted">
            Reference <span className="type-code">{error.digest}</span>
          </p>
        )}
      </PageBody>
    </>
  );
}
