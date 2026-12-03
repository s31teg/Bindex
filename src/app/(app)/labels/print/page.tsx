import type { Metadata, Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { PrintSheet } from "@/components/printing/print-sheet";
import { Button, EmptyState, Skeleton } from "@/components/ui";
import { readFrom, withFrom } from "@/lib/navigation/from";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { backFor } from "./back-for";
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
    <Suspense
      fallback={
        <Screen back={{ href: "/labels", to: "Labels" }}>
          <PageBody>
            <Skeleton className="h-24 w-full" />
          </PageBody>
        </Screen>
      }
    >
      <Loaded searchParams={searchParams} />
    </Suspense>
  );
}

function Screen({
  back,
  children,
}: {
  back: { href: string; to: string };
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader title="Print labels" back={back} />
      {children}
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
  const from = readFrom(params.from);
  const back = await backFor(db, from, request);
  const plan = await planPrint(db, request);
  const { labels, problems, drawn } = await drawPlan(db, plan);

  // Nothing named to print is not a failure: say what to do, as every empty screen does.
  if (problems.length === 1 && problems[0] === NOTHING_CHOSEN) {
    return (
      <Screen back={back}>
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
      </Screen>
    );
  }

  return (
    <Screen back={back}>
      <PageBody className="lg:gap-6">
        {labels.length > 0 && (
          <PrintToolbar
            back={back}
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
                    href: withFrom(
                      `/labels/print?jobs=${encodeURIComponent(request.jobs ?? "")}&size=${plan.other.size}`,
                      from,
                    ),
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
                  href={withFrom("/settings/labels", from) as Route}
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
    </Screen>
  );
}
