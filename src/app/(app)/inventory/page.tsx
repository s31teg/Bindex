import { Camera, ChevronRight } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DetailDock } from "@/components/detail-panel";
import { AddMenu } from "@/components/inventory/add-menu";
import {
  type InventoryEntry,
  InventoryPhoneList,
  InventoryTable,
} from "@/components/inventory/inventory-list";
import { LiveSearchField } from "@/components/inventory/live-search";
import { PlaceHitList } from "@/components/inventory/place-hit-row";
import { VariantTable } from "@/components/inventory/variant-table";
import { LabelledSection } from "@/components/labelled-section";
import { PageBody, PageHeader } from "@/components/page-header";
import {
  Button,
  Card,
  ChoiceChips,
  EmptyState,
  FilterChips,
  Icon,
  Skeleton,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  type CategoryChip,
  categoryChips,
  countLine,
} from "@/lib/category-chips";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { loadCategories } from "@/server/services/categories";
import type { SizeCount, StateCounts } from "@/server/services/items";
import type { LooseHit } from "@/server/services/loose-contents";
import { ItemPanel, ItemPanelSkeleton } from "./item-panel";
import { hitRow, loadLooseHits } from "./loose-results";
import {
  type InventoryQuery,
  inventoryHref,
  parseInventoryQuery,
} from "./query";
import {
  type CategoryView,
  type InventoryResults,
  loadCategoryView,
  loadChipCounts,
  loadPlaceCounts,
  loadResults,
  loadSizeCounts,
} from "./results";
import {
  categoryItems,
  chipItems,
  narrowingLine,
  noCountedItemsLine,
  noResultsFor,
  resultsText,
  sizeItems,
  tableLegends,
  tooManyLine,
} from "./view";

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

async function InventoryContent({
  searchParams,
}: {
  searchParams: PageProps<"/inventory">["searchParams"];
}) {
  await requireUserOrRedirect();
  const query = parseInventoryQuery(await searchParams);
  const db = getDb();
  const loadedCategories = loadCategories(db, {
    query: query.q || undefined,
    chosen: query.category,
  });
  // No category: today's three loads, and the facts beside them (the chips are
  // made from the facts). A category: the facts first, then its view, whose
  // totals, Low and Out counts and sizes come from those same facts.
  let counts: Pick<StateCounts, "low" | "out">;
  let firstRun = false;
  let results: InventoryResults;
  let sizes: SizeCount[];
  let categories: CategoryView | null = null;
  let chips: CategoryChip[];
  let places: LooseHit[] = [];
  if (query.category === null) {
    const [totals, found, sizeChips, loaded, loose] = await Promise.all([
      loadChipCounts(db, query),
      loadResults(db, query),
      loadSizeCounts(db, query),
      loadedCategories,
      loadLooseHits(db, query),
    ]);
    places = loose;
    counts = totals;
    firstRun =
      totals.all === 0 && !query.q && query.filter === "all" && !query.size;
    results = found;
    sizes = sizeChips;
    chips = categoryChips(loaded.index, loaded.facts, {
      filter: query.filter,
      size: query.size,
      chosen: null,
    });
  } else {
    categories = await loadCategoryView(db, query, await loadedCategories);
    counts = categories.view;
    results = categories.results;
    sizes = categories.view.sizes;
    chips = categories.chips;
  }

  if (firstRun) {
    return (
      <PageBody className="lg:max-w-3xl">
        <GettingStarted />
      </PageBody>
    );
  }

  const searching =
    query.q !== "" || query.filter !== "all" || query.size !== null;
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
    pictureChoice: item.pictureChoice,
    quantity: item.quantity,
    minQty: item.minQty,
    minQtyInForce: item.minQtyInForce,
    state: item.state,
    locationPath: item.locationPath,
    placeCount: placeCounts.get(item.id) ?? 1,
  }));

  const shownCount = categories ? categories.view.count : results.total;
  const resultsLine = resultsText(shownCount, places.length);
  const looseBlock =
    places.length > 0 ? (
      <LabelledSection heading="Loose contents" className="lg:max-w-4xl">
        <PlaceHitList
          rows={places.map((hit) => hitRow(hit, query.q))}
          label="Places with loose contents"
        />
      </LabelledSection>
    ) : null;
  const sizeRow =
    sizes.length > 0 ? (
      <ChoiceChips
        label="Size"
        value={query.size ?? "all"}
        items={sizeItems(query, sizes)}
      />
    ) : null;
  const tabs = (
    <FilterChips
      label="Filter inventory"
      value={query.filter}
      items={chipItems(query, counts)}
    />
  );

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
              {query.category && (
                <input type="hidden" name="category" value={query.category} />
              )}
              {query.size && (
                <input type="hidden" name="size" value={query.size} />
              )}
              <LiveSearchField
                label="Search inventory"
                query={query.q}
                filter={query.filter}
                size={query.size}
                category={query.category}
                enterKeyHint="search"
                resultCount={resultsLine}
              />
            </form>
          </search>
          <p className="type-code m-0 hidden text-muted lg:block">
            {resultsLine}
          </p>
          {chips.length > 0 ? (
            // The tabs, then the Category and Size rows with no gap between
            // them (each row's own 4 px of padding is the 8 px between chips).
            <div className="flex flex-col gap-2">
              {tabs}
              <div className="flex flex-col">
                <ChoiceChips
                  label="Category"
                  value={query.category ?? "all"}
                  items={categoryItems(query, chips)}
                />
                {sizeRow}
              </div>
            </div>
          ) : (
            <>
              {tabs}
              {sizeRow}
            </>
          )}

          {categories ? (
            <CategoryBody
              query={query}
              categories={categories}
              entries={entries}
            />
          ) : entries.length === 0 ? (
            looseBlock ? (
              <>
                {looseBlock}
                <p className="type-small m-0 text-muted">
                  {noCountedItemsLine(query.q)}
                </p>
              </>
            ) : (
              <NoResults query={query} />
            )
          ) : (
            <>
              {looseBlock}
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
                  replace={Boolean(query.item)}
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
              <ItemPanel
                code={query.item}
                query={query}
                closeHref={closeHref}
              />
            </Suspense>
          </DetailDock>
        </div>
      )}
    </div>
  );
}

/**
 * What a chosen category shows under the chip rows: the line that says the view
 * is narrowed, the tables of its variants, "Also in <category>" with the items
 * that are not in a table (an ordinary list, paged with Load more) and the
 * count line. Under 1024 px there is no visible title and the count line is
 * the last thing; from 1024 px the title and the count line lead.
 */
function CategoryBody({
  query,
  categories,
  entries,
}: {
  query: InventoryQuery;
  categories: CategoryView;
  entries: InventoryEntry[];
}) {
  const { chosen, tables, results, view } = categories;
  if (!chosen) return null;
  const narrowing = narrowingLine(query);
  if (view.count === 0) {
    return <NoResults query={query} categoryLabel={chosen.label} />;
  }
  const from = inventoryHref(query, { item: null });
  const legends = tableLegends(tables);
  const count = countLine(chosen.label, chosen.key, chosen.sources, view.count);
  const alsoIn = `Also in ${chosen.label}`;
  const listName = tables.length > 0 ? alsoIn : "Inventory";
  return (
    <>
      {narrowing && (
        <div className="flex flex-col">
          <p className="type-small m-0 text-muted">{narrowing}</p>
          <Link
            href={
              inventoryHref(query, {
                q: "",
                filter: "all",
                pages: 1,
                item: null,
              }) as Route
            }
            className="type-body-strong inline-flex min-h-11 w-fit items-center text-accent underline underline-offset-2"
          >
            Show the whole category
          </Link>
        </div>
      )}
      <div className="flex flex-col gap-1 max-lg:contents">
        <h2 className="type-h2 m-0 sr-only lg:not-sr-only">{chosen.label}</h2>
        <p className="type-small m-0 hidden text-muted lg:block">{count}</p>
      </div>
      {categories.tooMany && (
        <p className="type-small m-0 text-muted">
          {tooManyLine(view.count, chosen.label, query)}
        </p>
      )}
      {tables.map((table, index) => (
        <VariantTable
          key={table.tableKey}
          table={table}
          from={from}
          legend={legends[index]}
        />
      ))}
      {tables.length > 0 && entries.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="type-h3 m-0">{alsoIn}</h3>
          <p className="type-small m-0 text-muted">
            Not in a table: Bindex could not read their size or type, or there
            is only one of their kind.
          </p>
        </div>
      )}
      {entries.length > 0 && (
        <>
          <div className="lg:hidden">
            <InventoryPhoneList
              entries={entries}
              selected={query.item}
              from={from}
              label={listName}
            />
          </div>
          <div className="hidden lg:block">
            <InventoryTable
              entries={entries}
              selected={query.item}
              replace={Boolean(query.item)}
              hrefFor={(entry) => inventoryHref(query, { item: entry.code })}
              caption={listName}
            />
          </div>
        </>
      )}
      {results.hasMore && (
        <LoadMore
          href={inventoryHref(query, { pages: query.pages + 1 })}
          shown={entries.length}
          total={results.total}
        />
      )}
      <p className="type-small m-0 text-center text-muted lg:hidden">{count}</p>
    </>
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

function NoResults({
  query,
  categoryLabel,
}: {
  query: InventoryQuery;
  categoryLabel?: string;
}) {
  const empty = noResultsFor(query, categoryLabel);
  return (
    <EmptyState
      title={empty.title}
      action={
        <Button href={empty.actionHref} variant="secondary">
          {empty.actionLabel}
        </Button>
      }
    >
      {empty.body}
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
