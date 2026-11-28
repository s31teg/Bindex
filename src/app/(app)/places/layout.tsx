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
 */
export default function PlacesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="lg:flex">
      <aside
        aria-label="Place tree"
        className="hidden w-80 flex-none border-wall border-r lg:sticky lg:top-16 lg:block lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto"
      >
        <Suspense fallback={<TreeSkeleton className="p-4" />}>
          <TreeColumn />
        </Suspense>
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
