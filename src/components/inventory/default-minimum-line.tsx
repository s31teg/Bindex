import { Button } from "@/components/ui";
import { defaultMinimumLine, SET_OWN_MINIMUM } from "@/lib/default-minimum";

/**
 * The first row of the Reorder card of a part that is low only because of the
 * default minimum: why, and a 44 px link to its edit form, where an own
 * minimum (0: never low) is set. A link, not a write: no toast, no focus rule.
 * The caller draws it from the server's state, never from a live count.
 */
export function DefaultMinimumLine({
  value,
  editHref,
}: {
  /** The default minimum in force. */
  value: number;
  /** The part's edit page. */
  editHref: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="type-small m-0">{defaultMinimumLine(value)}</p>
      <Button href={editHref} variant="secondary">
        {SET_OWN_MINIMUM}
      </Button>
    </div>
  );
}
