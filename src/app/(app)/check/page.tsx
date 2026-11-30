import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LabelledSection } from "@/components/labelled-section";
import { PageBody, PageHeader } from "@/components/page-header";
import { RowList } from "@/components/row-list";
import {
  NoPastChecks,
  NothingToCount,
  OpenCheckCard,
  PastCheckRow,
} from "@/components/stock-check/check-lists";
import { Card, Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getTree } from "@/server/services/locations";
import { listChecks } from "@/server/services/stock-checks";
import { checkEntries, placesToCheck } from "./list-data";
import { StartCheckForm } from "./start-form";

export const metadata: Metadata = { title: "Stock check" };

export default function Page() {
  return (
    <>
      <PageHeader title="Stock check" />
      <PageBody className="lg:max-w-3xl">
        <Suspense fallback={<ChecksSkeleton />}>
          <Checks />
        </Suspense>
      </PageBody>
    </>
  );
}

function ChecksSkeleton() {
  return (
    <>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-32 w-full" />
    </>
  );
}

async function Checks() {
  await connection();
  await requireUserOrRedirect();
  const db = getDb();
  const [open, recent, tree] = await Promise.all([
    listChecks(db, { status: "open", limit: 100 }),
    listChecks(db, { limit: 50 }),
    getTree(db),
  ]);
  const inProgress = checkEntries(open.checks);
  const past = checkEntries(
    recent.checks.filter((check) => check.status !== "open"),
  ).slice(0, 20);
  const places = placesToCheck(
    tree,
    new Set(open.checks.map((c) => c.scopeLocationId)),
  );

  const now = new Date();

  return (
    <>
      {inProgress.length > 0 && (
        <LabelledSection heading="In progress">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {inProgress.map((check) => (
              <OpenCheckCard key={check.id} check={check} now={now} />
            ))}
          </ul>
        </LabelledSection>
      )}

      {places.length > 0 ? (
        <Card eyebrow="Start a check">
          <StartCheckForm places={places} />
        </Card>
      ) : (
        <LabelledSection heading="Start a check">
          <NothingToCount />
        </LabelledSection>
      )}

      <LabelledSection heading="Past checks">
        {past.length > 0 ? (
          <RowList label="Past checks">
            {past.map((check) => (
              <PastCheckRow key={check.id} check={check} now={now} />
            ))}
          </RowList>
        ) : (
          <NoPastChecks />
        )}
      </LabelledSection>
    </>
  );
}
