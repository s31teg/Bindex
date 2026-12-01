import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { formatMovementWhen, MovementRow } from "@/components/movement-row";
import { PageBody, PageHeader } from "@/components/page-header";
import { RowList } from "@/components/row-list";
import { ItemNotFoundScreen } from "@/components/status/not-found-screens";
import { EmptyState, Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { listMovements, type MovementView } from "@/server/services/stock";
import { loadItemPage, resolveTarget, summariseMovements } from "../item-data";

export const metadata: Metadata = { title: "Movements" };

const PAGE_SIZE = 30;
const MAX_PAGES = 20;

export default function Page({
  params,
  searchParams,
}: PageProps<"/i/[code]/movements">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Movements" back={{ href: "/inventory" }} />
          <PageBody className="lg:max-w-3xl">
            <Skeleton className="h-64 w-full" />
          </PageBody>
        </>
      }
    >
      <Movements params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Movements newest first, as many pages as asked for, read by following the cursor. */
async function loadMovements(db: Database, itemId: string, pages: number) {
  const movements: MovementView[] = [];
  let cursor: string | undefined;
  let hasMore = false;
  while (movements.length < PAGE_SIZE * pages) {
    const page = await listMovements(db, {
      itemId,
      limit: Math.min(100, PAGE_SIZE * pages - movements.length),
      cursor,
    });
    movements.push(...page.movements);
    hasMore = page.nextCursor !== null;
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return { movements, hasMore };
}

async function Movements({
  params,
  searchParams,
}: {
  params: PageProps<"/i/[code]/movements">["params"];
  searchParams: PageProps<"/i/[code]/movements">["searchParams"];
}) {
  await requireUserOrRedirect();
  const { code } = await params;
  const raw = (await searchParams).pages;
  const parsed = Number.parseInt(
    Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? ""),
    10,
  );
  const pages = Number.isInteger(parsed)
    ? Math.min(Math.max(parsed, 1), MAX_PAGES)
    : 1;

  const db = getDb();
  const target = await resolveTarget(db, code);
  if (target?.type !== "item") return <ItemNotFoundScreen />;
  const { item, places } = await loadItemPage(db, target.itemId);
  const address = item.code ?? item.id;
  const { movements, hasMore } = await loadMovements(db, item.id, pages);
  const rows = summariseMovements(movements, places, { showPlace: true });
  const now = new Date();

  return (
    <>
      <PageHeader
        title="Movements"
        subtitle={item.spec ? `${item.name} · ${item.spec}` : item.name}
        back={{ href: `/i/${address}` }}
      />
      <PageBody className="lg:max-w-3xl">
        {rows.length === 0 ? (
          <EmptyState title="No movements yet">
            Stock added, used, counted or moved will be listed here.
          </EmptyState>
        ) : (
          <RowList label="Movements">
            {rows.map((row) => (
              <MovementRow
                key={row.id}
                reason={row.reason}
                delta={row.delta}
                counted={row.reason === "count" ? row.counted : undefined}
                detail={row.detail}
                when={formatMovementWhen(row.createdAt, now)}
                dateTime={row.createdAt.toISOString()}
              />
            ))}
          </RowList>
        )}
        {hasMore && (
          <div className="flex justify-center">
            <Link
              href={`/i/${address}/movements?pages=${pages + 1}` as Route}
              scroll={false}
              className="type-button inline-flex h-11 min-w-11 items-center justify-center rounded-md border border-wall bg-surface px-4 text-ink active:bg-surface-2"
            >
              Load more
            </Link>
          </div>
        )}
      </PageBody>
    </>
  );
}
