"use client";

import { usePathname, useSearchParams } from "next/navigation";
import {
  hideTabBarForPath,
  settingsForPath,
  sidebarForPath,
  tabForPath,
  topBarAddVariantForPath,
  topBarSearchForPath,
} from "@/components/nav-items";
import { SettingsNav } from "@/components/settings-nav";
import { Sidebar } from "@/components/sidebar";
import { TabBar } from "@/components/tab-bar";
import { TopBar } from "@/components/top-bar";

/**
 * The navigation components know nothing about the URL; these small
 * Client Components read the pathname and pass the active key down. The shell
 * wraps each in <Suspense> with the same bar and nothing active, so the
 * layout itself stays static.
 */
export function ActiveTabBar() {
  const pathname = usePathname();
  // Full-screen flows have their own action bar. The marker lets the frame
  // give back the tab bar's padding and the toasts their lower position.
  if (hideTabBarForPath(pathname)) return <span data-no-tab-bar="" hidden />;
  return <TabBar active={tabForPath(pathname)} />;
}

export function ActiveSidebar() {
  return <Sidebar active={sidebarForPath(usePathname())} />;
}

export function ActiveTopBar() {
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <TopBar
      addVariant={topBarAddVariantForPath(pathname, search)}
      {...topBarSearchForPath(pathname, search)}
    />
  );
}

export function ActiveSettingsNav({ className }: { className?: string }) {
  return (
    <SettingsNav
      active={settingsForPath(usePathname())}
      className={className}
    />
  );
}
