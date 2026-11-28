import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";

/**
 * A label card that starts closed: a 56 px row with a caps title and a
 * chevron, native <details> so it works without script. For the settings
 * nobody needs on a normal day (fine tuning, raw commands).
 */
export function CollapsibleCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="group box-border w-full rounded-lg border border-wall bg-surface text-ink">
      <summary className="type-caps-label flex min-h-14 cursor-pointer list-none items-center justify-between px-4 text-muted [&::-webkit-details-marker]:hidden">
        {title}
        <Icon
          icon={ChevronDown}
          className="transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="flex flex-col gap-4 px-4 pb-4">{children}</div>
    </details>
  );
}
