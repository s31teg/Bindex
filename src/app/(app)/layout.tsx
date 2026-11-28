import type { ReactNode } from "react";
import { Suspense } from "react";
import { NoScriptNotice } from "@/components/no-script-notice";
import { TopBarWithPrinter } from "@/components/printing/top-bar-with-printer";
import { Sidebar } from "@/components/sidebar";
import { TabBar } from "@/components/tab-bar";
import { TopBar } from "@/components/top-bar";
import { ToastProvider } from "@/components/ui";
import { ACTION_BAR_HEIGHT } from "@/components/ui/toast-controller";
import { ActiveSidebar, ActiveTabBar } from "./_components/active-nav";
import { AppFrame } from "./_components/app-frame";
import { PrinterChip, PrinterChipSkeleton } from "./_components/printer-chip";

/**
 * A screen that hides the tab bar leaves a marker in its place (see
 * ActiveTabBar); toasts then sit on the bottom edge instead of above it.
 */
const NO_TAB_BAR_CSS =
  ":root:has([data-no-tab-bar]){--tab-bar-offset:env(safe-area-inset-bottom)}" +
  // A fixed ActionBar (phone only) measures itself and overrides this; the
  // value is what applies before scripts have run.
  `@media (max-width:1023.98px){:root:has([data-action-bar]){--action-bar-offset:${ACTION_BAR_HEIGHT}}}`;

/**
 * The signed-in shell. It reads no cookies and no database, so it prerenders
 * under Cache Components; pages put request-dependent content under
 * <Suspense> with a Skeleton fallback.
 *
 * Below 1024 px the page fills the screen and the tab bar is fixed to the
 * bottom (content is padded so nothing hides behind it, safe-area insets
 * included). From 1024 px a 240 px sidebar and a 64 px top bar sit beside and
 * above the content.
 *
 * It also hosts the one ToastProvider, so any screen can call useToast() and
 * an Undo toast survives navigation. Toasts sit 8 px above the tab bar (64 px
 * plus its 1 px border plus the safe-area inset) and, from 1024 px where there
 * is no tab bar, 8 px above the bottom edge. A fixed ActionBar on a phone
 * publishes its height as `--action-bar-offset`; the toast and the page's
 * bottom padding both clear it.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ToastProvider
      bottomOffset="var(--tab-bar-offset, calc(4rem + 1px + env(safe-area-inset-bottom)))"
      bottomOffsetLg="0px"
    >
      <style>{NO_TAB_BAR_CSS}</style>
      <NoScriptNotice />
      <AppFrame
        sidebar={
          <Suspense fallback={<Sidebar active={null} />}>
            <ActiveSidebar />
          </Suspense>
        }
        topBar={
          <Suspense fallback={<TopBar />}>
            <TopBarWithPrinter
              printer={
                <Suspense fallback={<PrinterChipSkeleton />}>
                  <PrinterChip />
                </Suspense>
              }
            />
          </Suspense>
        }
        tabBar={
          <Suspense fallback={<TabBar active={null} />}>
            <ActiveTabBar />
          </Suspense>
        }
      >
        {children}
      </AppFrame>
    </ToastProvider>
  );
}
