import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import {
  AddHereButton,
  PlaceActionsProvider,
} from "@/components/places/add-here";
import {
  addHerePage,
  checkStartHref,
} from "@/components/places/add-here-model";
import { BoxScreen } from "@/components/places/box-screen";
import { hiddenCellNotice, placeHref } from "@/components/places/model";
import { Card, InverseBar, Skeleton } from "@/components/ui";
import { getDb } from "@/server/db/client";
import {
  getBoxGrid,
  getLocation,
  getRemovalState,
  type LocationDetail,
} from "@/server/services/locations";
import { isVisionEnabled } from "@/server/services/vision";
import { LabelPanel } from "../_components/label-panel";
import { archivedPlaceOf } from "./_archived";
import { containerOptions, loadBoxView, loadLoose, loadTree } from "./_data";
import { barTitle, firstLine, parentOf } from "./_view";

/**
 * The line above the map for the compartment that covers a hidden cell whose
 * label was scanned: "B3 is part of A3-B4 now. Split A3-B4 to bring B3 back."
 * Only for a cell of this box that is hidden; anything else shows no line.
 */
async function noticeFor(
  db: ReturnType<typeof getDb>,
  boxId: string,
  hiddenCode: string | null,
): Promise<{ coverId: string; text: string } | null> {
  if (!hiddenCode) return null;
  const hidden = await getLocation(db, hiddenCode);
  if (
    !hidden ||
    hidden.kind !== "compartment" ||
    hidden.parentId !== boxId ||
    !hidden.archivedAt ||
    !hidden.mergedInto
  ) {
    return null;
  }
  return {
    coverId: hidden.mergedInto.id,
    text: hiddenCellNotice(hidden.name, hidden.mergedInto.name),
  };
}

/** An organiser box with its compartment map (design/screens.md M5, D2). */
export async function BoxView({
  place,
  cell,
  hidden = null,
  find = "",
}: {
  place: LocationDetail;
  cell: string | null;
  /** The Inventory search that led here; its matching lines of the box's list are marked. */
  find?: string;
  /** The code of a hidden cell whose label was scanned, when that is how the page was reached. */
  hidden?: string | null;
}) {
  const db = getDb();
  const [grid, tree, removal, loose] = await Promise.all([
    getBoxGrid(db, place.id),
    loadTree(),
    getRemovalState(db, place.id),
    loadLoose(db, place.id),
  ]);
  const view = await loadBoxView(db, grid, placeHref(place));
  const hiddenNotice = await noticeFor(db, place.id, hidden);
  const parent = parentOf(place);
  const parentHref = parent ? placeHref(parent) : "/places";
  const code = place.code ?? place.id;
  const archived = await archivedPlaceOf(
    db,
    place,
    loose.contents.archivedName,
  );
  // The sheet's rows are BoxScreen's (it knows the chosen compartment); the bar and the header's button only need the variant.
  const add = addHerePage({ keys: ["add-run", "put-here"], code, archived });

  return (
    <PlaceActionsProvider>
      <PageHeader
        title={place.name}
        subtitle={firstLine(place.notes) ?? "Organiser box"}
        back={{ href: parentHref, to: parent?.name ?? "Places" }}
        desktopActions={<AddHereButton placement="header" />}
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
          hiddenNotice={hiddenNotice}
          archived={archived}
          moveOptions={containerOptions(tree, place.id)}
          checkHref={checkStartHref(code, add.blocked)}
          // Whether "Put something here" may promise that a photo is read.
          visionEnabled={isVisionEnabled()}
          looseContents={{
            vision: loose.vision,
            data: loose.contents,
            ...(find ? { find } : {}),
          }}
          labelSlot={
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <LabelPanel target={{ locationId: place.id }} primary />
            </Suspense>
          }
        />
        <AddHereButton placement="bar" variant={add.variant} />
      </PageBody>
    </PlaceActionsProvider>
  );
}
