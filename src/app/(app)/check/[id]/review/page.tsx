import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { PageBody, PageHeader } from "@/components/page-header";
import { PageNotFoundScreen } from "@/components/status/not-found-screens";
import { Review } from "@/components/stock-check/review";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { loadCheckView } from "../../view";

export const metadata: Metadata = { title: "Review stock check" };

export default function Page({ params }: PageProps<"/check/[id]/review">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader
            title="Review"
            back={{ href: "/check", to: "Stock checks" }}
          />
          <PageBody>
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-48 w-full" />
          </PageBody>
        </>
      }
    >
      <ReviewContent params={params} />
    </Suspense>
  );
}

async function ReviewContent({
  params,
}: {
  params: PageProps<"/check/[id]/review">["params"];
}) {
  await connection();
  await requireUserOrRedirect();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return <PageNotFoundScreen insideShell />;
  }
  let view: Awaited<ReturnType<typeof loadCheckView>>;
  try {
    view = await loadCheckView(getDb(), id);
  } catch (error) {
    if (error instanceof NotFoundError) {
      return <PageNotFoundScreen insideShell />;
    }
    throw error;
  }
  // A finished or abandoned check has nothing left to review: show its summary.
  if (view.status !== "open") redirect(`/check/${id}` as Route);
  return (
    <div className="bg-bg">
      <PageHeader
        title="Review"
        subtitle={view.scopeName}
        back={{
          href: `/check/${id}`,
          to: "Counting",
          label: "Back to counting",
        }}
      />
      <PageBody className="lg:max-w-3xl">
        <Review view={view} />
      </PageBody>
    </div>
  );
}
