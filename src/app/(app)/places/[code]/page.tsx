import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { PlaceNotFoundScreen } from "@/components/status/not-found-screens";
import { Skeleton } from "@/components/ui";
import { isBinGrid } from "@/lib/grid";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getLocation } from "@/server/services/locations";
import { BinGridView } from "../_bin-view";
import { BoxView } from "../_box-view";
import { PlainPlaceView } from "../_plain-view";

export const metadata: Metadata = { title: "Places" };

type Props = {
  params: Promise<{ code: string }>;
  searchParams: Promise<{
    cell?: string | string[];
    hidden?: string | string[];
    bin?: string | string[];
    /** The Inventory search that led here: the matching lines of the loose contents are marked. */
    find?: string | string[];
  }>;
};

export default function Page({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PlaceSkeleton />}>
      <PlaceContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function PlaceSkeleton() {
  return (
    <>
      <PageHeader title="Places" back={{ href: "/places", label: "Places" }} />
      <PageBody>
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-24 w-full" />
      </PageBody>
    </>
  );
}

/**
 * /places/<code>: a place by its short code. A compartment's code goes to its
 * box with that cell selected; the code of a cell a merge hid goes to its box
 * with the compartment that covers it selected, and says so; a box shows its
 * map; a drawer, shelf or other place with a Gridfinity grid shows its bins on
 * a map; everything else lists what is inside and what is kept there (a bin
 * adds where it sits).
 */
async function PlaceContent({ params, searchParams }: Props) {
  await requireUserOrRedirect();
  const { code } = await params;
  const { cell, hidden, bin, find } = await searchParams;
  const found = Array.isArray(find) ? (find[0] ?? "") : (find ?? "");
  const db = getDb();
  const place = await getLocation(db, decodeURIComponent(code));
  if (!place) return <PlaceNotFoundScreen />;

  if (place.kind === "compartment") {
    const box = place.parentId ? await getLocation(db, place.parentId) : null;
    if (!box) return <PlaceNotFoundScreen />;
    if (place.archivedAt) {
      // A cell a merge hid: its label still opens the box, at the compartment
      // that covers it, and the page says why.
      const covering = place.mergedInto;
      const target = covering
        ? `?cell=${encodeURIComponent(covering.code ?? covering.id)}&hidden=${encodeURIComponent(place.code ?? place.id)}`
        : "";
      redirect(`/places/${box.code ?? box.id}${target}` as Route);
    }
    redirect(
      `/places/${box.code ?? box.id}?cell=${encodeURIComponent(place.code ?? place.id)}` as Route,
    );
  }

  if (place.kind === "box" && place.gridRows !== null) {
    return (
      <BoxView
        place={place}
        cell={Array.isArray(cell) ? (cell[0] ?? null) : (cell ?? null)}
        hidden={Array.isArray(hidden) ? (hidden[0] ?? null) : (hidden ?? null)}
        find={found}
      />
    );
  }
  if (isBinGrid(place)) {
    return (
      <BinGridView
        place={place}
        bin={Array.isArray(bin) ? (bin[0] ?? null) : (bin ?? null)}
        find={found}
      />
    );
  }
  return <PlainPlaceView place={place} find={found} />;
}
