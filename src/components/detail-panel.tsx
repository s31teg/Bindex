import { X } from "lucide-react";
import { type ReactNode, useId } from "react";
import { BackLink } from "@/components/back/back-link";
import { DockBehaviour } from "@/components/dock-behaviour";
import { IconButton } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export type DetailPanelProps = {
  /** The small caps line above the title, for example "Part · 7K2Q9X". */
  eyebrow?: string;
  /** The panel's title, used as its accessible name. */
  title: string;
  /** Close as a link (works in a Server Component): it goes back to the list when that is the entry before, else it replaces the entry and keeps the list's scroll. */
  closeHref?: string;
  /** Close as a button, from a Client Component. */
  onClose?: () => void;
  children: ReactNode;
  className?: string;
};

/**
 * The desktop right panel, 400 px wide with a 1 px wall left border: an
 * eyebrow and a close button, then the content. It is a flex column that
 * scrolls (it is `relative` so that an absolutely positioned child, such as
 * a link's larger touch target, is clipped and scrolled with it instead of
 * lengthening the page when the panel is overlaid); every direct child keeps its size, so the stepper stays 52 px and
 * the buttons 44 px in a short window.
 */
export function DetailPanel({
  eyebrow,
  title,
  closeHref,
  onClose,
  children,
  className,
}: DetailPanelProps) {
  const titleId = useId();
  return (
    <aside
      aria-labelledby={titleId}
      className={cx(
        "relative box-border flex w-[400px] max-w-full flex-none flex-col gap-4 overflow-y-auto border-wall border-l bg-surface p-4 text-ink *:flex-none",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="type-caps-label text-muted">
          {eyebrow ?? "Details"}
        </span>
        {closeHref ? (
          // Goes back to the list when the list is the entry before; otherwise replaces this entry and leaves the list where it is.
          <BackLink
            variant="close"
            href={closeHref}
            to="the list"
            label="Close details"
            replace
            scroll={false}
          />
        ) : (
          <IconButton icon={X} label="Close details" onClick={onClose} />
        )}
      </div>
      <h2 id={titleId} className="type-h2 m-0">
        {title}
      </h2>
      {children}
    </aside>
  );
}

export type DetailDockProps = {
  children: ReactNode;
  className?: string;
};

/**
 * Where a DetailPanel sits in a desktop shell. From 1440 px it is docked: a
 * 400 px column beside the content. Below that it overlays from the right
 * edge of the nearest positioned ancestor (make the shell `relative`), on the
 * scrim, so the table keeps its width, and there it is a modal: the table is
 * inert behind it, focus stays in it, Escape or Close ends it and focus goes
 * back to the row (see DockBehaviour). The docked layout is not modal. The
 * shell around it carries `data-detail-shell`, the content beside it
 * `data-detail-main`.
 *
 * Overlaid, the scrim and the panel reach 1.5 rem below the shell (`-bottom-6`,
 * the foot `main` keeps under it), so both run to the bottom edge of the window
 * and no strip of page background shows under them; the document keeps its
 * height. Docked, the column is 400 px wide and as tall as the shell, but the panel in
 * it is laid over that column (absolute, all four edges) so that its own height
 * never sets the shell's: a panel taller than the window scrolls inside itself
 * (the design: "the panel scrolls") and the page is not made taller by it.
 */
export function DetailDock({ children, className }: DetailDockProps) {
  return (
    <>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -bottom-6 z-20 bg-scrim min-[90rem]:hidden"
      />
      <div
        tabIndex={-1}
        className={cx(
          "absolute top-0 -bottom-6 right-0 z-30 flex max-w-full outline-none min-[90rem]:relative min-[90rem]:inset-auto min-[90rem]:z-auto min-[90rem]:w-[400px] min-[90rem]:flex-none min-[90rem]:*:absolute min-[90rem]:*:inset-0",
          className,
        )}
      >
        {children}
        <DockBehaviour />
      </div>
    </>
  );
}
