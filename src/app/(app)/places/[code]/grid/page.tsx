import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { GridTools } from "@/components/places/grid-tools";
import { placeHref } from "@/components/places/model";
import { PlaceNotFoundScreen } from "@/components/status/not-found-screens";
import { PlaceToolNotHereScreen } from "@/components/status/place-tool-screens";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getBoxGrid, getLocation } from "@/server/services/locations";
import { loadBoxView } from "../../_data";

export const metadata: Metadata = { title: "Merge or split" };

type Props = {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ cell?: string | string[] }>;
};

export default function Page({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<GridSkeleton />}>
      <GridContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function GridSkeleton() {
  return (
    <>
      <PageHeader
        title="Merge or split"
        back={{ href: "/places", to: "Places" }}
      />
      <PageBody>
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-12 w-full" />
      </PageBody>
    </>
  );
}

/**
 * /places/<code>/grid: merge and split the compartments of an organiser box
 * (design/screens.md M14). A page of its own, so the back gesture leaves it and
 * it opens at the top. Anything that is not an organiser box has no such page:
 * a place that exists says what it lacks, one that does not says so.
 */
async function GridContent({ params, searchParams }: Props) {
  await requireUserOrRedirect();
  const { code } = await params;
  const { cell } = await searchParams;
  const db = getDb();
  const place = await getLocation(db, decodeURIComponent(code));
  if (!place) return <PlaceNotFoundScreen />;
  if (place.kind !== "box" || place.gridRows === null) {
    return <PlaceToolNotHereScreen place={place} tool="grid" />;
  }
  const grid = await getBoxGrid(db, place.id);
  const href = placeHref(place);
  const view = await loadBoxView(db, grid, href);
  // The box itself, then the places above it, nearest first: the first archived
  // one is what the service names when it refuses a change.
  let archivedBy: { name: string; href: string } | null = place.archivedAt
    ? { name: place.name, href }
    : null;
  for (const up of [...place.ancestors].reverse()) {
    if (archivedBy) break;
    const above = await getLocation(db, up.id);
    if (above?.archivedAt) {
      archivedBy = { name: above.name, href: placeHref(above) };
    }
  }
  return (
    <>
      <PageHeader
        title="Merge or split"
        subtitle={place.name}
        back={{ href, to: place.name }}
      />
      <PageBody className="lg:gap-6">
        <GridTools
          boxId={place.id}
          boxName={place.name}
          rows={grid.rows}
          cols={grid.cols}
          compartments={view.compartments}
          uncovered={grid.uncovered}
          archivedBy={archivedBy}
          initialCell={Array.isArray(cell) ? (cell[0] ?? null) : (cell ?? null)}
        />
      </PageBody>
    </>
  );
}
