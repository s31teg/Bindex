import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui";
import { TreeSkeleton, TreeWithActions } from "./_tree";

export const metadata: Metadata = { title: "Places" };

/**
 * /places. On a phone: the tree with its two add actions. From 1024 px the
 * tree is already in the layout's column, so this side says what to do next.
 */
export default function Page() {
  return (
    <>
      <PageHeader title="Places" />
      <PageBody>
        <div className="lg:hidden">
          <Suspense fallback={<TreeSkeleton />}>
            <TreeWithActions />
          </Suspense>
        </div>
        <div className="hidden lg:block">
          <EmptyState title="Choose a place">
            Pick a room, cabinet or organiser box from the list to see what is
            in it, or add a new one.
          </EmptyState>
        </div>
      </PageBody>
    </>
  );
}
