import { ChevronLeft } from "lucide-react";
import { BackLink } from "@/components/back/back-link";
import { IconButton } from "@/components/ui";

/**
 * The top of a run's step: Back, the title and "2 of 4", 56 px under the
 * safe-area inset, at every width (the run has no desktop-only layout). On
 * step 1 Back is a link to where the run was opened from; on the others it is
 * a button, because the run goes back through its own history.
 */
export function RunHeader({
  title,
  step,
  backHref,
  backTo,
  onBack,
}: {
  title: string;
  /** 1 to 4. */
  step: number;
  /** A link, on step 1. */
  backHref?: string;
  /** Where that link goes, in words: its name is then "Back to <backTo>". */
  backTo?: string;
  onBack?: () => void;
}) {
  return (
    <header className="box-border flex min-h-14 w-full items-center gap-1 bg-bg pt-[env(safe-area-inset-top)] pr-2 pl-1 text-ink md:pr-4 md:pl-3">
      {backHref !== undefined ? (
        <BackLink
          href={backHref}
          to={backTo ?? ""}
          label={backTo ? `Back to ${backTo}` : "Back"}
        />
      ) : (
        <IconButton icon={ChevronLeft} label="Back" onClick={onBack} />
      )}
      <h1 className="type-h3 m-0 min-w-0 flex-1 truncate">{title}</h1>
      <p className="type-small m-0 flex-none text-muted">
        <span aria-hidden="true">{step} of 4</span>
        <span className="sr-only">Step {step} of 4</span>
      </p>
    </header>
  );
}
