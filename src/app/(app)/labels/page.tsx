import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { LabelsPage } from "./labels-page";

export const metadata: Metadata = { title: "Labels" };

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LabelsSkeleton />}>
      <Loaded searchParams={searchParams} />
    </Suspense>
  );
}

async function Loaded({ searchParams }: { searchParams: SearchParams }) {
  const { before } = await searchParams;
  const cursor = typeof before === "string" ? Number.parseInt(before, 10) : NaN;
  return <LabelsPage before={Number.isInteger(cursor) ? cursor : null} />;
}

function LabelsSkeleton() {
  return (
    <>
      <PageHeader
        title="Labels"
        back={{ href: "/more", to: "More", desktop: false }}
      />
      <PageBody>
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </PageBody>
    </>
  );
}
