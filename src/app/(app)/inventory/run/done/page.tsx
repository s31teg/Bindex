import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  type InventoryEntry,
  InventoryPhoneList,
  InventoryTable,
} from "@/components/inventory/inventory-list";
import { doneWords } from "@/components/run/run-model";
import { Button, Skeleton } from "@/components/ui";
import { parseDoneParams, runHref } from "@/lib/item-run";
import { withFrom } from "@/lib/navigation/from";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { runDone } from "@/server/services/item-runs";
import type { ItemSummary } from "@/server/services/items";

export const metadata: Metadata = { title: "Run added" };

type SearchParams = PageProps<"/inventory/run/done">["searchParams"];

function entriesOf(items: readonly ItemSummary[]): InventoryEntry[] {
  return items.map((item) => ({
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
    placeCount: 1,
  }));
}

/** The items of one list, as the phone's rows and, from 1024 px, the table. */
function ItemList({
  label,
  items,
  from,
}: {
  label: string;
  items: readonly ItemSummary[];
  /** This page's own address: an item's Back comes back to it. */
  from: string;
}) {
  const entries = entriesOf(items);
  return (
    <>
      <div className="lg:hidden">
        <InventoryPhoneList entries={entries} label={label} from={from} />
      </div>
      <div className="hidden lg:block">
        <InventoryTable
          entries={entries}
          caption={label}
          hrefFor={(entry) =>
            withFrom(`/i/${entry.code ?? entry.id}`, from, "/inventory")
          }
        />
      </div>
    </>
  );
}

function Shell({ title, closeHref }: { title: string; closeHref: string }) {
  return (
    <header className="box-border flex min-h-14 w-full items-center justify-between gap-3 pt-[env(safe-area-inset-top)] text-ink">
      <h1 className="type-h3 m-0 min-w-0 flex-1 truncate">{title}</h1>
      <Button href={closeHref} variant="secondary">
        Close
      </Button>
    </header>
  );
}

async function Done({ searchParams }: { searchParams: SearchParams }) {
  await requireUserOrRedirect();
  const raw = await searchParams;
  const params = parseDoneParams(raw);
  // This page's own address (the allow-list keeps only what it needs of it).
  const own = `/inventory/run/done?${new URLSearchParams(
    Object.entries(raw).flatMap(([name, value]) =>
      typeof value === "string" ? [[name, value]] : [],
    ),
  )}`;
  const done = await runDone(getDb(), params);
  const words = doneWords({
    added: done.added.length,
    had: done.had.length,
    retry: params.retry,
    placeName: done.place?.name ?? null,
    placed: done.added.filter((item) => item.locationId !== null).length,
    zero: done.added.every((item) => item.quantity === 0),
  });
  const closeHref = done.place?.href ?? "/inventory";
  const first = words.firstList === "added" ? done.added : done.had;
  const again = runHref({ place: done.place?.code ?? params.place });
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 pb-8 md:px-6 lg:pt-4">
      <Shell title={words.title} closeHref={closeHref} />
      <p className="type-body m-0">{words.sentence}</p>
      {first.length > 0 && (
        <ItemList label={words.listLabel} items={first} from={own} />
      )}
      {words.hadSection && (
        <>
          <h2 className="type-h3 m-0">{words.hadSection.heading}</h2>
          <p className="type-small m-0 text-muted">
            {words.hadSection.sentence}
          </p>
          <ItemList
            label={words.hadSection.heading}
            items={done.had}
            from={own}
          />
        </>
      )}
      <p className="type-small m-0 text-muted">
        Labels are not printed here. Open an item to print its label.
      </p>
      <Button href={closeHref} variant="primary" size="lg" block>
        {done.place ? `Open ${done.place.name}` : "Open Inventory"}
      </Button>
      <Link
        href={again as Route}
        className="type-button inline-flex min-h-11 items-center justify-center text-accent underline underline-offset-4"
      >
        Add another run
      </Link>
    </div>
  );
}

function DoneSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 md:px-6">
      <Shell title="Added" closeHref="/inventory" />
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

export default function Page({
  searchParams,
}: PageProps<"/inventory/run/done">) {
  return (
    <Suspense fallback={<DoneSkeleton />}>
      <Done searchParams={searchParams} />
    </Suspense>
  );
}
