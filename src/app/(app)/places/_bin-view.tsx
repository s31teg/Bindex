import { Suspense } from "react";
import { DrawerRow } from "@/components/drawer-row";
import { LabelledSection } from "@/components/labelled-section";
import { PageBody, PageHeader } from "@/components/page-header";
import {
  AddHereButton,
  AddHereSheet,
  PlaceActionsProvider,
} from "@/components/places/add-here";
import {
  addHerePage,
  checkStartHref,
} from "@/components/places/add-here-model";
import { AddPlaceButton } from "@/components/places/add-place";
import { DrawerScreen } from "@/components/places/drawer-screen";
import {
  holdingText,
  kindLabel,
  placeHref,
  tileCode,
} from "@/components/places/model";
import { RowList } from "@/components/row-list";
import { Card, InverseBar, Skeleton } from "@/components/ui";
import { gridSizeText } from "@/lib/bin-grid";
import { getDb } from "@/server/db/client";
import { getBinGrid } from "@/server/services/bins";
import {
  getRemovalState,
  type LocationDetail,
  listChildren,
} from "@/server/services/locations";
import { LabelPanel } from "../_components/label-panel";
import { archivedPlaceOf } from "./_archived";
import {
  containerOptions,
  loadBinView,
  loadLooseForDrawer,
  loadLooseMarks,
  loadTree,
} from "./_data";
import { barTitle, firstLine, ownListLine, parentOf } from "./_view";

function findNode<T extends { id: string; children: T[] }>(
  nodes: readonly T[],
  id: string,
): T | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children, id);
    if (found) return found;
  }
  return undefined;
}

/**
 * A drawer, shelf or other place with a Gridfinity grid (design/screens.md M20):
 * the map of its bins, what is kept in the place itself, the bins off the grid
 * and the other places inside it. Bins are not listed as places: the map is
 * their list.
 */
export async function BinGridView({
  place,
  bin = null,
  find = "",
}: {
  place: LocationDetail;
  /** The `?bin=` value from the address: a bin's code, name or id. */
  bin?: string | null;
  /** The Inventory search that led here; its matching lines are marked. */
  find?: string;
}) {
  const db = getDb();
  const [grid, tree, removal, children, marks] = await Promise.all([
    getBinGrid(db, place.id),
    loadTree(),
    getRemovalState(db, place.id),
    listChildren(db, place.id),
    loadLooseMarks(),
  ]);
  const [view, loose] = await Promise.all([
    loadBinView(db, grid, placeHref(place)),
    loadLooseForDrawer(
      db,
      place.id,
      [...grid.bins, ...grid.offGrid].map((b) => b.id),
    ),
  ]);
  const parent = parentOf(place);
  const parentHref = parent ? placeHref(parent) : "/places";
  const code = place.code ?? place.id;
  const lines = place.notes?.split("\n") ?? [];
  // Other places inside it (a bin is a box on the map, not a row here).
  const inside = children.filter(
    (c) => c.kind !== "box" && c.kind !== "compartment",
  );

  const archived = await archivedPlaceOf(db, place, loose.drawer.archivedName);
  // What a place with a grid can take: a part, a tool or a place inside (the bins are the map's).
  const add = addHerePage({
    keys: ["add-part", "add-tool", "add-place"],
    code,
    archived,
  });

  return (
    <PlaceActionsProvider>
      <PageHeader
        title={place.name}
        subtitle={firstLine(place.notes) ?? kindLabel(place.kind)}
        back={{ href: parentHref, to: parent?.name ?? "Places" }}
        desktopActions={<AddHereButton placement="header" />}
      />
      <PageBody className="lg:gap-6">
        {place.archivedAt && (
          <Card>
            <p className="type-body-strong m-0">Archived</p>
            <p className="type-body m-0 text-muted">
              It is hidden from the place list. Open Edit to bring it back.
            </p>
          </Card>
        )}
        <InverseBar meta={gridSizeText(grid.rows, grid.cols)}>
          {barTitle(place)}
        </InverseBar>
        {lines.length > 1 && (
          <p className="type-body m-0 whitespace-pre-line text-muted">
            {place.notes}
          </p>
        )}
        <DrawerScreen
          drawer={{
            id: place.id,
            code: place.code,
            kind: place.kind,
            name: place.name,
            notes: place.notes,
            parentId: place.parentId,
            archived: Boolean(place.archivedAt),
            removal,
            afterDeleteHref: parentHref,
          }}
          grid={view.data}
          kept={view.kept}
          looseContents={{ ...loose, ...(find ? { find } : {}) }}
          initialBin={bin}
          moveOptions={containerOptions(tree, place.id)}
          checkHref={checkStartHref(code, add.blocked)}
          archived={archived}
          labelSlot={
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <LabelPanel target={{ locationId: place.id }} primary />
            </Suspense>
          }
          insideSlot={
            inside.length > 0 ? (
              <LabelledSection heading={`Inside ${place.name}`}>
                <RowList>
                  {inside.map((child) => {
                    const node = findNode(tree, child.id);
                    const note = firstLine(child.notes);
                    const summary = node
                      ? (ownListLine(
                          marks.lists.get(child.id),
                          node.itemCount,
                        ) ??
                        holdingText({
                          itemCount: node.itemCount,
                          lowCount: node.lowOrOutCount - node.outCount,
                          outCount: node.outCount,
                          hasLoose: marks.holders.has(child.id),
                        }))
                      : "Empty";
                    return (
                      <DrawerRow
                        key={child.id}
                        code={tileCode(child.kind, child.name)}
                        kind={kindLabel(child.kind)}
                        name={child.name}
                        summary={note ? `${note} · ${summary}` : summary}
                        href={placeHref(child)}
                      />
                    );
                  })}
                </RowList>
              </LabelledSection>
            ) : null
          }
        />
        <AddHereSheet
          placeName={place.name}
          rows={add.rows}
          blocked={add.blocked}
        />
        {!add.blocked && (
          <AddPlaceButton
            sheet="add-place"
            options={containerOptions(tree)}
            parentId={place.id}
          />
        )}
        <AddHereButton placement="bar" variant={add.variant} />
      </PageBody>
    </PlaceActionsProvider>
  );
}
