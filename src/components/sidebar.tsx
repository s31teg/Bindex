import { Icon, Lockup } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { SIDEBAR_ITEMS, type SidebarKey } from "./nav-items";

export type SidebarProps = {
  /** The active destination; null on a screen that belongs to none. */
  active: SidebarKey | null;
  className?: string;
};

/**
 * The desktop sidebar, 240 px: the lockup, then 44 px links in the order
 * Inventory, Places, Stock check, Labels, Reorder, Settings. The active item
 * is ink-filled with aria-current="page". The printer chip lives in the top
 * bar, not here.
 */
export function Sidebar({ active, className }: SidebarProps) {
  return (
    <div
      className={cx(
        "box-border flex h-full w-60 flex-none flex-col gap-6 border-wall border-r bg-surface px-4 py-6",
        className,
      )}
    >
      <Pressable
        href="/inventory"
        aria-label="Bindex, inventory"
        className="flex h-11 items-center rounded-md px-2"
      >
        <Lockup height={28} />
      </Pressable>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {SIDEBAR_ITEMS.map((item) => {
          const isActive = item.key === active;
          return (
            <Pressable
              key={item.key}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cx(
                "flex h-11 items-center gap-3 rounded-md px-3 no-underline",
                isActive
                  ? "type-body-strong bg-inverse text-on-inverse"
                  : "type-body text-ink hover:bg-surface-2",
              )}
            >
              <Icon icon={item.icon} size={20} />
              {item.label}
            </Pressable>
          );
        })}
      </nav>
    </div>
  );
}
