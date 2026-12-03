import type { Metadata } from "next";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { ArrangeBins } from "@/components/places/arrange-bins";
import { placeHref } from "@/components/places/model";
import { PlaceNotFoundScreen } from "@/components/status/not-found-screens";
import { PlaceToolNotHereScreen } from "@/components/status/place-tool-screens";
import { Skeleton } from "@/components/ui";
import { isBinGrid } from "@/lib/grid";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getBinGrid } from "@/server/services/bins";
import { getLocation } from "@/server/services/locations";
import { containerOptions, loadBinView, loadTree } from "../../_data";

export const metadata: Metadata = { title: "Arrange bins" };

type Props = { params: Promise<{ code: string }> };

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<BinsSkeleton />}>
      <BinsContent params={params} />
    </Suspense>
  );
}

function BinsSkeleton() {
  return (
    <>
      <PageHeader
        title="Arrange bins"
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
 * /places/<code>/bins: arrange the bins of a drawer, shelf or other place with a
 * Gridfinity grid (design/screens.md M20). A page of its own, so the back gesture
 * leaves it and it opens at the top. Anything that has no bin grid (an organiser
 * box, a place with no grid) has no such page: an organiser box has
 * /places/<code>/grid. A place that exists says what it lacks; one that does
 * not says so.
 */
async function BinsContent({ params }: Props) {
  await requireUserOrRedirect();
  const { code } = await params;
  const db = getDb();
  const place = await getLocation(db, decodeURIComponent(code));
  if (!place) return <PlaceNotFoundScreen />;
  if (!isBinGrid(place)) {
    return <PlaceToolNotHereScreen place={place} tool="bins" />;
  }
  const [grid, tree] = await Promise.all([
    getBinGrid(db, place.id),
    loadTree(),
  ]);
  const href = placeHref(place);
  const view = await loadBinView(db, grid, href);
  // The place itself, then the places above it, nearest first: the first
  // archived one is what the service names when it refuses a change.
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
    <ArrangeBins
      grid={view.data}
      placeHref={href}
      archivedBy={archivedBy}
      moveOptions={containerOptions(tree, place.id)}
    />
  );
}
