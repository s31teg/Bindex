import type { ReactNode } from "react";
import { Suspense } from "react";
import { TreeColumn, TreeSkeleton } from "./_tree";

/**
 * Places: from 1024 px the place tree is a 320 px column beside whichever
 * place is open (design/screens.md D2); on a phone the tree is the /places
 * page itself and every place is its own screen. The layout reads nothing
 * from the request: the tree streams in under its own Suspense. The tree
 * column is the window minus the top bar and the 24 px the page keeps at its
 * bottom, so a short page does not scroll the window as well as the tree.
 * On /places itself the page carries `data-places-overview` and the column is
 * not drawn from 1024 px (CSS `:has`, as the tab bar's `data-no-tab-bar`): the
 * page's columns use the width (D16). Next keeps the page it left, hidden with
 * an inline `display: none`, so a mark inside such a wrapper does not count.
 */
export default function PlacesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="group/places lg:flex">
      <aside
        aria-label="Place tree"
        className="hidden w-80 flex-none lg:group-[:has([data-places-overview]):not(:has([style*='display:_none']_[data-places-overview]))]/places:hidden border-wall border-r lg:sticky lg:top-16 lg:block lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto"
      >
        <Suspense fallback={<TreeSkeleton className="p-4" />}>
          <TreeColumn />
        </Suspense>
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
