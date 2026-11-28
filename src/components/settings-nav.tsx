import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { SETTINGS_ITEMS, type SettingsKey } from "./nav-items";

export type SettingsNavProps = {
  active: SettingsKey | null;
  className?: string;
};

/**
 * The settings sections as a vertical list of links (72 px rows on a phone,
 * 44 px in the desktop column): Printer, Labels,
 * API & MCP, Account. The active one is ink-filled with aria-current="page".
 */
export function SettingsNav({ active, className }: SettingsNavProps) {
  return (
    <nav aria-label="Settings" className={className}>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {SETTINGS_ITEMS.map((item) => {
          const isActive = item.key === active;
          return (
            <li key={item.key} className="m-0">
              <Pressable
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cx(
                  "flex min-h-18 items-center rounded-md px-3 no-underline lg:h-11 lg:min-h-0",
                  isActive
                    ? "type-body-strong bg-inverse text-on-inverse"
                    : "type-body text-ink hover:bg-surface-2",
                )}
              >
                {item.label}
              </Pressable>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
