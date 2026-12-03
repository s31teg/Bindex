import type { ReactNode } from "react";
import { BackLink } from "@/components/back/back-link";
import { cx } from "@/components/ui/cx";
import { backLabel, PhoneHeader, type PhoneHeaderProps } from "./phone-header";

export type PageHeaderProps = PhoneHeaderProps & {
  /** Actions shown beside the title from 1024 px up. */
  desktopActions?: ReactNode;
};

/**
 * One title for every width: the PhoneHeader below 1024 px, and from 1024 px
 * an h1 in the page's content area (the sidebar and top bar carry no title).
 */
export function PageHeader({ desktopActions, ...header }: PageHeaderProps) {
  const { back } = header;
  // The desktop Back is a row above the title: the words of where it goes.
  const desktopBack = back && back.desktop !== false ? back : null;
  return (
    <>
      <PhoneHeader {...header} />
      <div
        className={cx(
          "hidden items-center justify-between gap-4 px-6 pb-4 lg:flex min-[90rem]:px-8",
          desktopBack ? "pt-4" : "pt-6",
        )}
      >
        <div className="min-w-0">
          {desktopBack && (
            <BackLink
              variant="text"
              href={desktopBack.href}
              to={desktopBack.to}
              label={backLabel(desktopBack)}
              replace={desktopBack.replace}
              className="mb-1"
            />
          )}
          <h1 className="type-h1 m-0">{header.title}</h1>
          {header.subtitle && (
            <p className="type-small m-0 text-muted">{header.subtitle}</p>
          )}
        </div>
        {desktopActions && (
          <div className="flex flex-none items-center gap-2">
            {desktopActions}
          </div>
        )}
      </div>
    </>
  );
}

/** The content gutter: 16 px on phone, 24 px from 768 px (tablet), 32 px from 1440 px. */
export function PageBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex flex-col gap-4 px-4 pb-4 md:px-6 min-[90rem]:px-8",
        className,
      )}
    >
      {children}
    </div>
  );
}
