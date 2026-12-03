import type { Metadata } from "next";
import { Suspense } from "react";
import { RunBuilder } from "@/components/run/run-builder";
import { RunHeader } from "@/components/run/run-header";
import { Skeleton } from "@/components/ui";
import { parseRunParams } from "@/lib/item-run";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { runSetup } from "@/server/services/item-runs";

export const metadata: Metadata = { title: "Add a run" };

type SearchParams = PageProps<"/inventory/run">["searchParams"];

async function RunPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUserOrRedirect();
  const params = parseRunParams(await searchParams);
  const setup = await runSetup(getDb(), params);
  return <RunBuilder setup={setup} />;
}

function RunSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col lg:pt-2">
      <RunHeader
        title="Add a run"
        step={1}
        backHref="/inventory"
        backTo="Inventory"
      />
      <div className="flex flex-col gap-4 px-4 pt-2 md:px-6">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    </div>
  );
}

export default function Page({ searchParams }: PageProps<"/inventory/run">) {
  return (
    <Suspense fallback={<RunSkeleton />}>
      <RunPage searchParams={searchParams} />
    </Suspense>
  );
}
