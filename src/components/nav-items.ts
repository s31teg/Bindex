import {
  ClipboardCheck,
  Ellipsis,
  LayoutGrid,
  type LucideIcon,
  Package,
  ScanLine,
  Settings,
  ShoppingCart,
  Tag,
} from "lucide-react";
import { parseCategoryParam } from "@/lib/category";
import { parseThreadSize } from "@/lib/spec";

export type TabKey = "inventory" | "places" | "scan" | "check" | "more";
export type SidebarKey =
  | "inventory"
  | "places"
  | "check"
  | "labels"
  | "reorder"
  | "settings";
export type SettingsKey = "printer" | "labels" | "reorder" | "api" | "account";

export type NavItem<K extends string> = {
  key: K;
  label: string;
  href: string;
  icon: LucideIcon;
};

/** The phone's five destinations. Scan sits in the centre and is emphasised. */
export const TAB_ITEMS: readonly NavItem<TabKey>[] = [
  { key: "inventory", label: "Inventory", href: "/inventory", icon: Package },
  { key: "places", label: "Places", href: "/places", icon: LayoutGrid },
  { key: "scan", label: "Scan", href: "/scan", icon: ScanLine },
  { key: "check", label: "Check", href: "/check", icon: ClipboardCheck },
  { key: "more", label: "More", href: "/more", icon: Ellipsis },
];

/** The desktop sidebar's destinations, in order. */
export const SIDEBAR_ITEMS: readonly NavItem<SidebarKey>[] = [
  { key: "inventory", label: "Inventory", href: "/inventory", icon: Package },
  { key: "places", label: "Places", href: "/places", icon: LayoutGrid },
  { key: "check", label: "Stock check", href: "/check", icon: ClipboardCheck },
  { key: "labels", label: "Labels", href: "/labels", icon: Tag },
  { key: "reorder", label: "Reorder", href: "/reorder", icon: ShoppingCart },
  { key: "settings", label: "Settings", href: "/settings", icon: Settings },
];

export const SETTINGS_ITEMS: readonly {
  key: SettingsKey;
  label: string;
  href: string;
}[] = [
  { key: "printer", label: "Printer", href: "/settings/printer" },
  { key: "labels", label: "Label settings", href: "/settings/labels" },
  { key: "reorder", label: "Reorder settings", href: "/settings/reorder" },
  { key: "api", label: "API & MCP", href: "/settings/api" },
  { key: "account", label: "Account", href: "/settings/account" },
];

const startsWith = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

/** Which phone tab a path belongs to (an item page, /i/<code>, is Inventory's); Labels, Reorder and Settings live under More. */
export function tabForPath(pathname: string): TabKey | null {
  if (startsWith(pathname, "/inventory") || startsWith(pathname, "/i")) {
    return "inventory";
  }
  if (startsWith(pathname, "/places")) return "places";
  if (startsWith(pathname, "/scan")) return "scan";
  if (startsWith(pathname, "/check")) return "check";
  if (
    ["/more", "/labels", "/reorder", "/settings"].some((base) =>
      startsWith(pathname, base),
    )
  ) {
    return "more";
  }
  return null;
}

/** Which sidebar item a path belongs to. */
export function sidebarForPath(pathname: string): SidebarKey | null {
  // An item's page (/i/<code>, where its label points) belongs to Inventory.
  if (startsWith(pathname, "/i")) return "inventory";
  for (const item of SIDEBAR_ITEMS) {
    if (startsWith(pathname, item.href)) return item.key;
  }
  return null;
}

/** Which settings section a path belongs to. */
export function settingsForPath(pathname: string): SettingsKey | null {
  for (const item of SETTINGS_ITEMS) {
    if (startsWith(pathname, item.href)) return item.key;
  }
  return null;
}

/**
 * Whether the top bar's "Add item" is the screen's one primary action: on the
 * Inventory list only, with or without a row's detail panel open (the panel's
 * Print label is secondary there). Everywhere else the page owns the primary
 * (Save, Print label): the add form has Save.
 */
export function topBarAddVariantForPath(
  pathname: string,
  _search?: { get(name: string): string | null } | null,
): "primary" | "secondary" {
  if (pathname === "/inventory/new") return "secondary";
  // A run (and its done page) owns its primary, so Add item is never a second Index Blue one.
  if (isRunPath(pathname)) return "secondary";
  if (!startsWith(pathname, "/inventory")) return "secondary";
  return "primary";
}

/** The paths of a run of sizes and of its done page. */
function isRunPath(pathname: string): boolean {
  return /^\/inventory\/run(?:\/done)?\/?$/.test(pathname);
}

/**
 * Whether the phone tab bar is left out. The full-screen flows (the stock-check
 * session and its review, add part from a photo, a run of sizes with its done
 * page, and the grid page of an organiser box and Arrange bins of a drawer) carry their own action bar in
 * its place, so the tab bar is not rendered, rather than covered, which keeps
 * it out of the tab order and away from screen readers.
 */
export function hideTabBarForPath(pathname: string): boolean {
  const check = /^\/check\/([^/]+)(?:\/review)?\/?$/.exec(pathname);
  if (check) return check[1] !== "start";
  if (isRunPath(pathname)) return true;
  // The grid pages of a place (merge and split in an organiser box, arrange the
  // bins of a drawer) carry their own action bar.
  if (/^\/places\/[^/]+\/(?:grid|bins)\/?$/.test(pathname)) return true;
  return /^\/add\/[^/]+\/?$/.test(pathname);
}

/**
 * What the top bar's search box holds: on the Inventory list the search that
 * is showing (`q`) with its filter, size and category, so the bar and the list
 * never disagree; empty everywhere else.
 */
export function topBarSearchForPath(
  pathname: string,
  search?: { get(name: string): string | null } | null,
): { query: string; filter?: string; size?: string; category?: string } {
  if (pathname !== "/inventory") return { query: "" };
  const filter = search?.get("filter");
  const size = parseThreadSize(search?.get("size"));
  const category = parseCategoryParam(search?.get("category"));
  return {
    query: (search?.get("q") ?? "").trim().slice(0, 200),
    ...(filter && filter !== "all" ? { filter } : {}),
    ...(size ? { size } : {}),
    ...(category ? { category } : {}),
  };
}
