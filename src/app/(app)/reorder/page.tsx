import type { Metadata } from "next";
import { Suspense } from "react";
import { CopyList } from "@/components/inventory/copy-list";
import { ReorderList } from "@/components/inventory/reorder-lines";
import type { ReorderEntry } from "@/components/inventory/reorder-text";
import { PageBody, PageHeader } from "@/components/page-header";
import { Button, EmptyState, FilterChips, Skeleton } from "@/components/ui";
import { fromKind, readFrom } from "@/lib/navigation/from";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { reorderList } from "@/server/services/stock";
import { modeHref, REORDER_MODES, SHOW_LINKS_ACTION } from "./modes";

export const metadata: Metadata = { title: "Reorder" };

export default function Page({ searchParams }: PageProps<"/reorder">) {
  return (
    <Suspense fallback={<ReorderSkeleton />}>
      <ReorderContent searchParams={searchParams} />
    </Suspense>
  );
}

function ReorderSkeleton() {
  return (
    <>
      <PageHeader
        title="Reorder"
        back={{ href: "/more", to: "More", desktop: false }}
      />
      <PageBody className="lg:max-w-5xl">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </PageBody>
    </>
  );
}

async function ReorderContent({
  searchParams,
}: {
  searchParams: PageProps<"/reorder">["searchParams"];
}) {
  await requireUserOrRedirect();
  const query = await searchParams;
  const raw = query.show;
  // Opened from the scanner's Look up: Back returns there. Nothing else links here with a from.
  const read = readFrom(query.from);
  const from = read && fromKind(read) === "scan" ? read : null;
  const mode =
    (Array.isArray(raw) ? raw[0] : raw) === "links" ? "links" : "low";

  // Every active item, so each view can pick its own: low and out items
  // (with a store link or not), or everything that has a store link.
  const lines: ReorderEntry[] = await reorderList(getDb(), { onlyLow: false });
  const shown =
    mode === "links"
      ? lines.filter((line) => line.supplier !== null)
      : lines.filter((line) => line.state !== "ok");

  const listHref = modeHref(mode, from);
  return (
    <>
      <PageHeader
        title="Reorder"
        back={
          from
            ? { href: from, to: "Scan" }
            : { href: "/more", to: "More", desktop: false }
        }
      />
      <PageBody className="lg:max-w-5xl">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterChips
            className="lg:w-auto"
            label="What to list"
            value={mode}
            items={[
              {
                value: "low",
                label: REORDER_MODES.low.label,
                href: modeHref("low", from),
              },
              {
                value: "links",
                label: REORDER_MODES.links.label,
                href: modeHref("links", from),
              },
            ]}
          />
          {shown.length > 0 && (
            <div className="flex lg:flex-none [&>*]:flex-1">
              <CopyList entries={shown} />
            </div>
          )}
        </div>

        {shown.length === 0 ? (
          mode === "low" ? (
            <EmptyState
              title="Nothing to reorder"
              action={
                <Button href={modeHref("links", from)} variant="secondary">
                  {SHOW_LINKS_ACTION}
                </Button>
              }
            >
              No part or tool is low or out.
            </EmptyState>
          ) : (
            <EmptyState
              title="No store links yet"
              action={
                <Button href="/inventory" variant="secondary">
                  Open the inventory
                </Button>
              }
            >
              Add a store link on an item's page, or read one from a packaging
              photo.
            </EmptyState>
          )
        ) : (
          <>
            <p className="type-small m-0 text-muted">
              {shown.length} {shown.length === 1 ? "item" : "items"}
              {REORDER_MODES[mode].summary}
            </p>
            <ReorderList entries={shown} from={listHref} />
          </>
        )}
      </PageBody>
    </>
  );
}
