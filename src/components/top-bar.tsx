import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { LiveSearchField } from "@/components/inventory/live-search";
import { Button } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export type TopBarProps = {
  /** The printer status chip (PrinterChip). Leave out when the status is not known yet. */
  printer?: ReactNode;
  /** Where the search form goes (GET, parameter "q"). */
  searchAction?: string;
  /** Where "Add item" goes. */
  addHref?: string;
  /**
   * "Add item" is the screen's one primary action only on Inventory; on every
   * other screen it is secondary, so a page's own primary (Save, Print label)
   * is never the second blue button. Defaults to "secondary".
   */
  addVariant?: "primary" | "secondary";
  /** What the search box holds: the list's `q` on Inventory, so the bar reflects the search. */
  query?: string;
  /** The Inventory filter the search keeps (parts, tools, low, out). */
  filter?: string;
  /** The Inventory size the search keeps ("M3"). */
  size?: string;
  /** The Inventory category the search keeps (a key, or "_none"). */
  category?: string;
  className?: string;
};

/**
 * The desktop top bar, 64 px: search at the left (up to 480 px), then the
 * printer status chip slot and "Add item" (primary on Inventory only, see
 * `addVariant`).
 */
export function TopBar({
  printer,
  searchAction = "/inventory",
  addHref = "/inventory/new",
  addVariant = "secondary",
  query = "",
  filter,
  size,
  category,
  className,
}: TopBarProps) {
  return (
    <div
      className={cx(
        "relative box-border flex h-16 w-full items-center gap-4 border-line border-b bg-surface px-6 min-[90rem]:px-8",
        className,
      )}
    >
      <search className="min-w-0 flex-1 basis-0" style={{ maxWidth: 480 }}>
        <form action={searchAction} method="get" className="w-full">
          {filter && <input type="hidden" name="filter" value={filter} />}
          {size && <input type="hidden" name="size" value={size} />}
          {category && <input type="hidden" name="category" value={category} />}
          <LiveSearchField
            label="Search inventory"
            query={query}
            filter={filter}
            size={size}
            category={category}
          />
        </form>
      </search>
      <div className="ml-auto flex flex-none items-center gap-3">
        {printer}
        <Button href={addHref} variant={addVariant} icon={Plus}>
          Add item
        </Button>
      </div>
    </div>
  );
}
