import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { LabelsSettingsPage } from "./labels-settings-page";

export const metadata: Metadata = { title: "Label settings" };

export default function Page({ searchParams }: PageProps<"/settings/labels">) {
  return (
    <Suspense fallback={<LabelsSettingsSkeleton />}>
      <LabelsSettingsPage searchParams={searchParams} />
    </Suspense>
  );
}

function LabelsSettingsSkeleton() {
  return (
    <>
      <PageHeader
        title="Label settings"
        back={{ href: "/settings", to: "Settings", desktop: false }}
      />
      <PageBody>
        <Skeleton className="h-96 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </PageBody>
    </>
  );
}
