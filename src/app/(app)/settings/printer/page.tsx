import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { PrinterPage } from "./printer-page";

export const metadata: Metadata = { title: "Printer" };

/** The one printer id a query may name; anything else is the default printer. */
function requested(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  return (
    <Suspense fallback={<PrinterSkeleton />}>
      <Loaded searchParams={searchParams} />
    </Suspense>
  );
}

async function Loaded({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { printer } = await searchParams;
  return <PrinterPage requestedId={requested(printer)} />;
}

function PrinterSkeleton() {
  return (
    <>
      <PageHeader
        title="Printer"
        back={{ href: "/settings", to: "Settings", desktop: false }}
      />
      <PageBody>
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-72 w-full" />
      </PageBody>
    </>
  );
}
