import type { ReactNode } from "react";
import { Lockup } from "@/components/ui/lockup";

export type StatusScreenProps = {
  title: string;
  /** One sentence saying what happened and what to do. */
  children: ReactNode;
  /** The one button or link. */
  action: ReactNode;
  /** A short reference for the logs, in small type. */
  reference?: string;
  /**
   * The screen sits inside a page that already has its `main` landmark (the
   * signed-in shell's), so its own content is a `div`, not a second `main`.
   */
  nested?: boolean;
};

/**
 * A whole page of its own, outside the signed-in shell: the lockup, a title,
 * one sentence and one action. The not-found page, the sign-in error page and
 * the last-resort error page all use it, so they cannot drift apart.
 */
export function StatusScreen({
  title,
  children,
  action,
  reference,
  nested = false,
}: StatusScreenProps) {
  const Content = nested ? "div" : "main";
  return (
    <div className="flex min-h-dvh flex-col items-center bg-bg px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-ink sm:justify-center">
      <Content className="flex w-full max-w-sm flex-col gap-6">
        <Lockup height={40} />
        <section className="flex flex-col gap-3 rounded-lg border border-wall bg-surface p-6">
          <h1 className="type-h2 m-0">{title}</h1>
          <p className="type-body m-0 text-muted">{children}</p>
          <div className="pt-1">{action}</div>
          {reference && (
            <p className="type-caption m-0 text-muted">
              Reference <span className="type-code">{reference}</span>
            </p>
          )}
        </section>
      </Content>
    </div>
  );
}
