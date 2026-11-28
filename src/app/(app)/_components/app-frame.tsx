import { type ReactNode, useId } from "react";

/**
 * What `main` reserves at the bottom of a phone screen: the tab bar (when it is
 * there), the bottom inset, a fixed ActionBar (it publishes its height as
 * --action-bar-offset) and 16 px. Nothing a screen scrolls to is ever under a
 * bar. At the sides it keeps clear of the sensor housing in landscape.
 */
export const MAIN_CLASS =
  "min-w-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom)+1rem+var(--action-bar-offset,0px))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] outline-none group-has-[[data-no-tab-bar]]/frame:pb-[calc(env(safe-area-inset-bottom)+1rem+var(--action-bar-offset,0px))] lg:pr-0 lg:pl-0 lg:pb-6";

export type AppFrameProps = {
  /** The sidebar, shown from 1024 px. */
  sidebar: ReactNode;
  /** The top bar, shown from 1024 px. */
  topBar: ReactNode;
  /** The phone tab bar, hidden from 1024 px. */
  tabBar: ReactNode;
  children: ReactNode;
};

/**
 * The signed-in shell's frame: the skip link, the sidebar and top bar from
 * 1024 px, the one `main` landmark and the phone tab bar. The skip link's
 * target id comes from useId (amendment 13: never a fixed id), which is why
 * the link and the landmark live in one component. `main` takes programmatic
 * focus (tabIndex -1) so the link moves the reading position, not only the
 * scroll.
 */
export function AppFrame({ sidebar, topBar, tabBar, children }: AppFrameProps) {
  const mainId = useId();
  return (
    <div className="group/frame min-h-dvh bg-bg text-ink lg:flex">
      <a
        href={`#${mainId}`}
        className="type-button sr-only z-50 rounded-md bg-inverse text-on-inverse focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:inline-flex focus:min-h-11 focus:min-w-11 focus:items-center focus:px-4 focus:py-3"
      >
        Skip to content
      </a>
      <div className="hidden lg:sticky lg:top-0 lg:block lg:h-dvh lg:flex-none lg:self-start">
        {sidebar}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="z-10 hidden lg:sticky lg:top-0 lg:block">{topBar}</div>
        <main id={mainId} tabIndex={-1} className={MAIN_CLASS}>
          {children}
        </main>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 lg:hidden">{tabBar}</div>
    </div>
  );
}
