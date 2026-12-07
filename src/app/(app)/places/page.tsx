import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { TreeSkeleton, TreeWithActions } from "./_tree";

export const metadata: Metadata = { title: "Places" };

/**
 * /places. On a phone the tree with its two add actions; from 1024 px the same
 * actions and one column per top-level place (design/screens.md D16). The mark
 * `data-places-overview` tells the layout to leave out its tree column
 * (amendment 55).
 */
export default function Page() {
  return (
    <>
      <PageHeader title="Places" />
      <PageBody>
        <div data-places-overview="">
          <Suspense fallback={<TreeSkeleton columns />}>
            <TreeWithActions columns />
          </Suspense>
        </div>
      </PageBody>
    </>
  );
}
