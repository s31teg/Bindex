import { Camera, ChevronRight } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DetailDock } from "@/components/detail-panel";
import { AddMenu } from "@/components/inventory/add-menu";
import {
  InventoryPhoneList,
  InventoryTable,
} from "@/components/inventory/inventory-list";
import { LiveSearchField } from "@/components/inventory/live-search";
import { PageBody, PageHeader } from "@/components/page-header";
import {
  Button,
  Card,
  EmptyState,
  FilterChips,
  Icon,
  Skeleton,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import type { StateCounts } from "@/server/services/items";
import { ItemPanel, ItemPanelSkeleton } from "./item-panel";
import {
  type Filter,
  type InventoryQuery,
  inventoryHref,
  parseInventoryQuery,
} from "./query";
import { loadChipCounts, loadPlaceCounts, loadResults } from "./results";

export const metadata: Metadata = { title: "Inventory" };

/**
 * `main` keeps 1.5rem at its foot (lg:pb-6), under the shell. A docked panel
 * (from 1440 px) is a column of the shell, so it would stop that far above the
 * bottom of the window and leave a strip of page background under its surface.
 * The column takes the same 1.5rem as a negative bottom margin instead: its
 * box, and the panel laid over it, reach the window's bottom edge while the
 * shell and the document keep their height (the page does not scroll when its
 * content is shorter than the window).
 */
const DOCK_TO_BOTTOM = "min-[90rem]:-mb-6";

export default function Page({ searchParams }: PageProps<"/inventory">) {
  return (
    <>
      <PageHeader
        title="Inventory"
        actions={<AddMenu />}
        desktopActions={
          <Button href="/add" variant="secondary" icon={Camera}>
            From a packaging photo
          </Button>
        }
      />
      <Suspense fallback={<InventorySkeleton />}>
        <InventoryContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function InventorySkeleton() {
  return (
    <PageBody>
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-11 w-full" />
      <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-wall">
        {[0, 1, 2, 3, 4].map((n) => (
          <Skeleton key={n} className="h-20 w-full rounded-none" />
        ))}
      </div>
    </PageBody>
  );
}

function chipItems(query: InventoryQuery, counts: StateCounts) {
  const items: { value: Filter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "parts", label: "Parts" },
    { value: "tools", label: "Tools" },
    { value: "low", label: `Low ${counts.low}` },
    { value: "out", label: `Out ${counts.out}` },
  ];
  return items.map((item) => ({
    ...item,
    href: inventoryHref(query, { filter: item.value, pages: 1, item: null }),
  }));
}

async function InventoryContent({
  searchParams,
}: {
  searchParams: PageProps<"/inventory">["searchParams"];
}) {
  await requireUserOrRedirect();
  const query = parseInventoryQuery(await searchParams);
  const db = getDb();
  const [counts, results] = await Promise.all([
    loadChipCounts(db, query),
    loadResults(db, query),
  ]);

  if (counts.all === 0 && !query.q && query.filter === "all") {
    return (
      <PageBody className="lg:max-w-3xl">
        <GettingStarted />
      </PageBody>
    );
  }

  const searching = query.q !== "" || query.filter !== "all";
  const closeHref = inventoryHref(query, { item: null });
  const placeCounts = await loadPlaceCounts(
    db,
    results.items.map((item) => item.id),
  );
  const entries = results.items.map((item) => ({
    id: item.id,
    code: item.code,
    kind: item.kind,
    name: item.name,
    spec: item.spec,
    material: item.material,
    quantity: item.quantity,
    minQty: item.minQty,
    state: item.state,
    locationPath: item.locationPath,
    placeCount: placeCounts.get(item.id) ?? 1,
  }));

  return (
    // From 1024 px the shell is at least as tall as what is left of the window,
    // so a docked panel runs to the bottom. That is the window less everything
    // around the shell: the 4rem top bar, the 5.25rem title row (24 px above,
    // 44 px of the Add button, 16 px below) and the 1.5rem `main` keeps at its
    // foot (lg:pb-6). Any less and the document is taller than the window and
    // scrolls; e2e/22-polish.spec.ts measures it.
    <div
      data-detail-shell=""
      className="relative min-[90rem]:flex min-[90rem]:items-stretch lg:min-h-[calc(100dvh-10.75rem)]"
    >
      <div data-detail-main="" className="min-w-0 flex-1">
        <PageBody>
          {/* From 1024 px the top bar's search holds the query; this one is the phone's. */}
          <search className="lg:hidden">
            <form
              action="/inventory"
              method="get"
              className="flex flex-col gap-3"
            >
              {query.filter !== "all" && (
                <input type="hidden" name="filter" value={query.filter} />
              )}
              <LiveSearchField
                label="Search inventory"
                query={query.q}
                filter={query.filter}
                enterKeyHint="search"
                resultCount={`${results.total} ${results.total === 1 ? "result" : "results"}`}
              />
            </form>
          </search>
          <p className="type-code m-0 hidden text-muted lg:block">
            {results.total} {results.total === 1 ? "result" : "results"}
          </p>
          <FilterChips
            label="Filter inventory"
            value={query.filter}
            items={chipItems(query, counts)}
          />

          {entries.length === 0 ? (
            <NoResults query={query} />
          ) : (
            <>
              <div className="lg:hidden">
                <InventoryPhoneList
                  entries={entries}
                  selected={query.item}
                  from={inventoryHref(query, { item: null })}
                />
              </div>
              <div className="hidden lg:block">
                <InventoryTable
                  entries={entries}
                  selected={query.item}
                  hrefFor={(entry) =>
                    inventoryHref(query, { item: entry.code })
                  }
                />
              </div>
              {results.hasMore && (
                <LoadMore
                  href={inventoryHref(query, { pages: query.pages + 1 })}
                  shown={entries.length}
                  total={results.total}
                />
              )}
              {!searching && !results.hasMore && (
                <p className="type-small m-0 text-center text-muted">
                  {results.total} {results.total === 1 ? "item" : "items"}
                </p>
              )}
            </>
          )}
        </PageBody>
      </div>
      {query.item && (
        <div className="hidden lg:contents">
          <DetailDock className={DOCK_TO_BOTTOM}>
            <Suspense fallback={<ItemPanelSkeleton closeHref={closeHref} />}>
              <ItemPanel code={query.item} closeHref={closeHref} />
            </Suspense>
          </DetailDock>
        </div>
      )}
    </div>
  );
}

/** A link that reads like a secondary button and keeps the scroll position. */
function LoadMore({
  href,
  shown,
  total,
}: {
  href: string;
  shown: number;
  total: number;
}) {
  return (
    <div className="flex flex-col items-center gap-2">
      <p className="type-small m-0 text-muted">
        Showing {shown} of {total}
      </p>
      <Link
        href={href as Route}
        scroll={false}
        className={cx(
          "type-button inline-flex h-11 min-w-11 items-center justify-center rounded-md border border-wall bg-surface px-4 text-ink active:bg-surface-2",
        )}
      >
        Load more
      </Link>
    </div>
  );
}

function NoResults({ query }: { query: InventoryQuery }) {
  const clear = query.q
    ? inventoryHref(query, { q: "", pages: 1, item: null })
    : inventoryHref(query, { filter: "all", pages: 1, item: null });
  return (
    <EmptyState
      title={query.q ? `No results for “${query.q}”` : "Nothing here"}
      action={
        <Button href={clear} variant="secondary">
          {query.q ? "Clear search" : "Show everything"}
        </Button>
      }
    >
      {query.q
        ? "Check the spelling, or search by size, code or supplier code."
        : "No item matches this filter."}
    </EmptyState>
  );
}

/** What an empty database shows: the three things to do first. */
function GettingStarted() {
  const steps = [
    {
      href: "/settings/labels",
      title: "Set the address printed on labels",
      text: "Labels carry a web address. Settle it before you print in bulk.",
    },
    {
      href: "/places",
      title: "Add a place",
      text: "A room, a cabinet, or an organiser box with its compartments.",
    },
    {
      href: "/inventory/new",
      title: "Add your first part",
      text: "Type it in, or read it from a packaging photo.",
    },
  ];
  return (
    <Card eyebrow="Getting started">
      <h2 className="type-h3 m-0">Nothing in the inventory yet</h2>
      <ol className="m-0 flex list-none flex-col divide-y divide-line p-0">
        {steps.map((step, index) => (
          <li key={step.href} className="m-0">
            <Link
              href={step.href as Route}
              className="flex min-h-14 items-start gap-3 py-3 text-ink no-underline active:bg-surface-2"
            >
              <span className="type-qty-sm w-6 flex-none text-right text-muted">
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="type-body-strong text-accent underline underline-offset-2">
                  {step.title}
                </span>
                <span className="type-small text-muted">{step.text}</span>
              </span>
              <Icon
                icon={ChevronRight}
                size={20}
                className="mt-0.5 text-muted"
              />
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
