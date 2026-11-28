import { Check, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/**
 * A line for the whole form: an error (role "alert", danger text, warning
 * icon) or a confirmation (role "status", ink, check icon). The icon and the
 * words carry the meaning, never the colour alone.
 */
export function FormMessage({
  kind,
  children,
  className,
}: {
  kind: "error" | "success";
  children: ReactNode;
  className?: string;
}) {
  const error = kind === "error";
  return (
    <p
      role={error ? "alert" : "status"}
      className={cx(
        "type-small-strong m-0 flex items-start gap-2",
        error ? "text-danger-text" : "text-ink",
        className,
      )}
    >
      <Icon icon={error ? TriangleAlert : Check} size={20} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
