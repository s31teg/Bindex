import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Scanner } from "@/components/scan/scanner";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Scan" };

async function SignedInScanner({
  searchParams,
}: {
  searchParams: PageProps<"/scan">["searchParams"];
}) {
  await connection();
  await requireUserOrRedirect();
  const { mode } = await searchParams;
  return <Scanner mode={Array.isArray(mode) ? mode[0] : mode} />;
}

export default function Page({ searchParams }: PageProps<"/scan">) {
  return (
    <Suspense
      fallback={
        <div
          data-scan-screen=""
          className="max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] lg:mx-auto lg:my-6 lg:max-w-xl"
        >
          <Skeleton className="h-full min-h-96 w-full rounded-none lg:rounded-lg" />
        </div>
      }
    >
      <SignedInScanner searchParams={searchParams} />
    </Suspense>
  );
}
