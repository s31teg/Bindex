import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { BoxScreen } from "@/components/places/box-screen";
import { placeHref } from "@/components/places/model";
import { Card, InverseBar, Skeleton } from "@/components/ui";
import { getDb } from "@/server/db/client";
import {
  getBoxGrid,
  getRemovalState,
  type LocationDetail,
} from "@/server/services/locations";
import { isVisionEnabled } from "@/server/services/vision";
import { LabelPanel } from "../_components/label-panel";
import { containerOptions, loadBoxView, loadTree } from "./_data";
import { barTitle, firstLine, parentOf } from "./_view";

/** An organiser box with its compartment map (design/screens.md M5, D2). */
export async function BoxView({
  place,
  cell,
}: {
  place: LocationDetail;
  cell: string | null;
}) {
  const db = getDb();
  const [grid, tree, removal] = await Promise.all([
    getBoxGrid(db, place.id),
    loadTree(),
    getRemovalState(db, place.id),
  ]);
  const view = await loadBoxView(db, grid);
  const parent = parentOf(place);
  const parentHref = parent ? placeHref(parent) : "/places";
  const code = place.code ?? place.id;

  return (
    <>
      <PageHeader
        title={place.name}
        subtitle={firstLine(place.notes) ?? "Organiser box"}
        back={{ href: parentHref, label: parent?.name ?? "Places" }}
      />
      <PageBody className="lg:gap-6">
        {place.archivedAt && (
          <Card>
            <p className="type-body-strong m-0">Archived</p>
            <p className="type-body m-0 text-muted">
              It is hidden from the place list. Edit the box to bring it back.
            </p>
          </Card>
        )}
        <InverseBar meta={`${grid.cols}×${grid.rows}`}>
          {barTitle(place)}
        </InverseBar>
        <BoxScreen
          box={{
            id: place.id,
            code: place.code,
            name: place.name,
            notes: place.notes,
            parentId: place.parentId,
            archived: Boolean(place.archivedAt),
            removal,
            afterDeleteHref: parentHref,
            rows: grid.rows,
            cols: grid.cols,
          }}
          compartments={view.compartments}
          loose={view.loose}
          initialCell={cell}
          moveOptions={containerOptions(tree, place.id)}
          checkHref={`/check/start?place=${encodeURIComponent(code)}`}
          // Whether "Put something here" may promise that a photo is read.
          visionEnabled={isVisionEnabled()}
          labelSlot={
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <LabelPanel target={{ locationId: place.id }} primary />
            </Suspense>
          }
        />
      </PageBody>
    </>
  );
}
