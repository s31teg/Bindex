import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { ReorderSettingsPage } from "./reorder-settings-page";

export const metadata: Metadata = { title: "Reorder settings" };

export default function Page() {
  return (
    <Suspense fallback={<ReorderSettingsSkeleton />}>
      <ReorderSettingsPage />
    </Suspense>
  );
}

function ReorderSettingsSkeleton() {
  return (
    <>
      <PageHeader
        title="Reorder settings"
        back={{ href: "/settings", to: "Settings", desktop: false }}
      />
      <PageBody>
        <Skeleton className="h-72 w-full" />
      </PageBody>
    </>
  );
}
