import {
  ChevronRight,
  KeyRound,
  type LucideIcon,
  Printer,
  ShoppingCart,
  Tag,
  User,
} from "lucide-react";
import { SETTINGS_ITEMS, type SettingsKey } from "@/components/nav-items";
import { RowList } from "@/components/row-list";
import { Icon } from "@/components/ui";
import { Pressable } from "@/components/ui/pressable";

export const SETTINGS_ICONS: Record<SettingsKey, LucideIcon> = {
  printer: Printer,
  labels: Tag,
  reorder: ShoppingCart,
  api: KeyRound,
  account: User,
};

/** One destination as a phone row: icon, label, an optional hint and a chevron, 72 px. */
export function MoreRow({
  href,
  icon,
  label,
  hint,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  hint?: string;
}) {
  return (
    <li className="m-0 flex">
      <Pressable
        href={href}
        className="box-border flex min-h-18 flex-1 items-center gap-3 px-4 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2"
      >
        <Icon icon={icon} size={24} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-body-strong">{label}</span>
          {hint && <span className="type-caption text-muted">{hint}</span>}
        </span>
        <Icon icon={ChevronRight} size={20} className="text-muted" />
      </Pressable>
    </li>
  );
}

/** The settings destinations as rows. /more and the phone's /settings show the same list. */
export function SettingsRows({ className }: { className?: string }) {
  return (
    <RowList label="Settings sections" className={className}>
      {SETTINGS_ITEMS.map((item) => (
        <MoreRow
          key={item.key}
          href={item.href}
          icon={SETTINGS_ICONS[item.key]}
          label={item.label}
        />
      ))}
    </RowList>
  );
}
