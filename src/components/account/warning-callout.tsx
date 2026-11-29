import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";

/**
 * The warning callout of the token dialog (design-spec 7.30 and amendment 34):
 * a neutral surface with a wall border, a warning icon and the words, never
 * colour alone. The words are in regular weight here: the callout is a
 * paragraph, not one line.
 */
export function WarningCallout({ children }: { children: ReactNode }) {
  return (
    <p
      role="note"
      className="type-small m-0 flex items-start gap-2 rounded-md border border-wall bg-surface-2 p-3 text-ink"
    >
      <Icon icon={TriangleAlert} size={20} className="flex-none" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
