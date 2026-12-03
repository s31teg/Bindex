import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { PageBody, PageHeader } from "@/components/page-header";
import { PageNotFoundScreen } from "@/components/status/not-found-screens";
import { CheckSession } from "@/components/stock-check/check-session";
import { CheckSummary } from "@/components/stock-check/check-summary";
import { openingLine } from "@/components/stock-check/logic";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { NotFoundError } from "@/server/errors";
import { loadCheckView } from "../view";

export const metadata: Metadata = { title: "Stock check" };

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export default function Page({
  params,
  searchParams,
}: PageProps<"/check/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader
            title="Stock check"
            back={{ href: "/check", to: "Stock checks" }}
          />
          <PageBody>
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-72 w-full" />
          </PageBody>
        </>
      }
    >
      <Check params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Check({
  params,
  searchParams,
}: {
  params: PageProps<"/check/[id]">["params"];
  searchParams: PageProps<"/check/[id]">["searchParams"];
}) {
  await connection();
  await requireUserOrRedirect();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return <PageNotFoundScreen insideShell />;
  }
  const query = await searchParams;

  let view: Awaited<ReturnType<typeof loadCheckView>>;
  try {
    view = await loadCheckView(getDb(), id);
  } catch (error) {
    if (error instanceof NotFoundError) {
      return <PageNotFoundScreen insideShell />;
    }
    throw error;
  }

  if (view.status !== "open") {
    return <CheckSummary view={view} now={new Date()} />;
  }
  const line = first(query.line) ?? null;
  const place = first(query.place) ?? null;
  const opening = openingLine(view.lines, { line, place });
  return (
    <CheckSession
      key={`${view.id}:${opening?.key ?? ""}`}
      view={view}
      initialKey={opening?.key ?? null}
    />
  );
}
