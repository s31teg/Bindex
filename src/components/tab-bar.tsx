import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { TAB_ITEMS, type TabKey } from "./nav-items";

export type TabBarProps = {
  /** The active tab; null on a screen that belongs to none. */
  active: TabKey | null;
  className?: string;
};

/**
 * The phone's bottom tab bar: 64 px plus the bottom safe-area inset. The
 * active tab's icon sits in an ink block (aria-current="page"); Scan is an
 * outlined block while inactive; the other tabs are muted. Position it with
 * the surrounding layout (the app shell fixes it to the bottom).
 */
export function TabBar({ active, className }: TabBarProps) {
  return (
    <nav
      aria-label="Main"
      className={cx(
        "box-border flex w-full border-wall border-t bg-surface pr-[max(0.25rem,env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] pl-[max(0.25rem,env(safe-area-inset-left))]",
        className,
      )}
    >
      {TAB_ITEMS.map((item) => {
        const isActive = item.key === active;
        const isScan = item.key === "scan";
        return (
          <Pressable
            key={item.key}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cx(
              "type-tab flex h-16 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-md no-underline focus-visible:outline-offset-[-2px]",
              isActive || isScan ? "text-ink" : "text-muted",
              isActive && "font-bold",
              !isActive && !isScan && "active:bg-surface-2",
            )}
          >
            <span
              className={cx(
                "box-border flex h-8 w-14 items-center justify-center rounded-md",
                isActive && "bg-inverse text-on-inverse",
                !isActive && isScan && "border border-wall",
              )}
            >
              <Icon icon={item.icon} size={24} />
            </span>
            {item.label}
          </Pressable>
        );
      })}
    </nav>
  );
}
