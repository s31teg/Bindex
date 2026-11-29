import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { PrintSheet } from "@/components/printing/print-sheet";
import { Button, EmptyState, Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { PrintToolbar } from "./print-toolbar";
import {
  drawPlan,
  NOTHING_CHOSEN,
  otherSizeWords,
  type PrintRequest,
  planPrint,
} from "./resolve";

export const metadata: Metadata = { title: "Print labels" };

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const first = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : undefined;

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Print labels" back={{ href: "/labels" }} />
      <Suspense
        fallback={
          <PageBody>
            <Skeleton className="h-24 w-full" />
          </PageBody>
        }
      >
        <Loaded searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Loaded({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  await requireUserOrRedirect();
  const params = await searchParams;
  const request: PrintRequest = {
    item: first(params.item),
    place: first(params.place),
    jobs: first(params.jobs),
    copies: first(params.copies),
    size: first(params.size),
  };
  const db = getDb();
  const plan = await planPrint(db, request);
  const { labels, problems, drawn } = await drawPlan(db, plan);

  // Nothing named to print is not a failure: say what to do, as every empty screen does.
  if (problems.length === 1 && problems[0] === NOTHING_CHOSEN) {
    return (
      <PageBody className="lg:max-w-3xl">
        <EmptyState
          title="Nothing to print"
          action={
            <Button href="/labels" variant="secondary">
              Open Labels
            </Button>
          }
        >
          Choose a label to print from an item, a place or Labels.
        </EmptyState>
      </PageBody>
    );
  }

  return (
    <PageBody className="lg:gap-6">
      {labels.length > 0 && (
        <PrintToolbar
          count={labels.length}
          size={plan.size}
          labels={drawn.map(({ target, copies, size }) => ({
            target,
            copies,
            size,
          }))}
          other={
            plan.other
              ? {
                  words: otherSizeWords(plan.other),
                  href: `/labels/print?jobs=${encodeURIComponent(request.jobs ?? "")}&size=${plan.other.size}`,
                }
              : null
          }
          jobIds={drawn.flatMap((entry) =>
            entry.jobId === null ? [] : [entry.jobId],
          )}
        />
      )}
      {problems.length > 0 && (
        <div role="alert" className="flex flex-col gap-1">
          {problems.map((problem) => (
            <p
              key={problem}
              className="type-small font-semibold text-danger-text"
            >
              {problem}
            </p>
          ))}
          {problems.some((problem) => /address/i.test(problem)) && (
            <p className="type-small">
              <Link
                href="/settings/labels"
                className="text-accent underline underline-offset-2"
              >
                Label address settings
              </Link>
            </p>
          )}
        </div>
      )}
      {labels.length > 0 && <PrintSheet labels={labels} size={plan.size} />}
    </PageBody>
  );
}
