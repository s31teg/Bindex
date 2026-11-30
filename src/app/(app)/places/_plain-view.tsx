import { Suspense } from "react";
import { DrawerOpenRow, DrawerRow } from "@/components/drawer-row";
import { InventoryRow } from "@/components/inventory-row";
import { LabelledSection } from "@/components/labelled-section";
import { PageBody, PageHeader } from "@/components/page-header";
import { anyPartPicture } from "@/components/part-picture";
import { AddGridButton } from "@/components/places/add-grid";
import { AddBoxButton, AddPlaceButton } from "@/components/places/add-place";
import { BinEditor, HeightCard } from "@/components/places/bin-editor";
import { LooseContentsCard } from "@/components/places/loose-contents-card";
import { hasLoose } from "@/components/places/loose-model";
import {
  holdingText,
  itemHref,
  kindLabel,
  placeHref,
  tileCode,
} from "@/components/places/model";
import {
  PLACE_ACTIONS,
  placeActionClass,
} from "@/components/places/place-actions";
import { PlaceEditor } from "@/components/places/place-edit";
import { PrintLabelSheet } from "@/components/places/print-label-sheet";
import { WhereItSits } from "@/components/places/where-it-sits";
import { RowList } from "@/components/row-list";
import {
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  InverseBar,
  Skeleton,
} from "@/components/ui";
import { Pressable } from "@/components/ui/pressable";
import { binPlace, binSize, binSizeAndHeight } from "@/lib/bin-grid";
import { isBinGrid, type Span } from "@/lib/grid";
import { getDb } from "@/server/db/client";
import { getBinGrid } from "@/server/services/bins";
import {
  type ContentRow,
  getContents,
  getLocation,
  getRemovalState,
  type LocationDetail,
  listChildren,
} from "@/server/services/locations";
import { LabelPanel } from "../_components/label-panel";
import { containerOptions, loadLoose, loadLooseMarks, loadTree } from "./_data";
import { itemFacts } from "./_facts";
import {
  barTitle,
  contentsText,
  firstLine,
  ownListLine,
  parentOf,
} from "./_view";

/**
 * A cabinet, drawer, shelf, room or other place (design/screens.md M6). A bin
 * (a box without a grid whose parent is a bin grid, M21) adds where it sits, its
 * height and a link to Arrange bins; any box that has a height shows its Height
 * card in the Edit panel.
 */
export async function PlainPlaceView({
  place,
  find = "",
}: {
  place: LocationDetail;
  /** The Inventory search that led here; its matching lines of the list are marked. */
  find?: string;
}) {
  const db = getDb();
  const depth = place.path.length;
  const gridPlace =
    place.kind === "box" && place.gridRows === null && place.parentId
      ? await getLocation(db, place.parentId)
      : null;
  const bin = gridPlace && isBinGrid(gridPlace) ? gridPlace : null;
  const binGrid = bin ? await getBinGrid(db, bin.id) : null;
  const span: Span | null =
    place.rowIdx !== null && place.colIdx !== null
      ? {
          rowIdx: place.rowIdx,
          colIdx: place.colIdx,
          rowSpan: place.rowSpan,
          colSpan: place.colSpan,
        }
      : null;
  const binWhere = span ? binPlace(span) : null;
  const hasHeight = place.kind === "box" && place.heightUnits !== null;
  const showHeight = (bin !== null || hasHeight) && !place.archivedAt;
  // A drawer, shelf or other place with no grid can get a Gridfinity grid, unless it is archived or inside an archived place.
  const canAddGrid =
    ["drawer", "shelf", "other"].includes(place.kind) &&
    place.gridRows === null &&
    !place.archivedAt;
  const [children, rows, tree, removal, loose, marks] = await Promise.all([
    listChildren(db, place.id),
    getContents(db, place.id, { recursive: true }),
    loadTree(),
    getRemovalState(db, place.id),
    loadLoose(db, place.id),
    loadLooseMarks(),
  ]);
  const facts = await itemFacts(
    db,
    rows.map((r) => r.itemId),
  );
  const withLinks = rows.map((row) => ({
    row,
    material: facts.get(row.itemId)?.material ?? null,
    href: itemHref({
      code: facts.get(row.itemId)?.code ?? null,
      id: row.itemId,
    }),
  }));
  // A row of a drawn part has a picture; the others keep its space so the names line up (`anyPartPicture`, amendment 30).
  const partOf = ({
    row,
    material,
  }: {
    row: ContentRow;
    material: string | null;
  }) => ({
    name: row.name,
    spec: row.spec,
    material,
    kind: row.kind,
  });
  const here = withLinks.filter(({ row }) => row.path.length === depth);
  const inside = new Map<string, typeof withLinks>();
  for (const entry of withLinks) {
    const child = entry.row.path[depth];
    if (!child) continue;
    inside.set(child.id, [...(inside.get(child.id) ?? []), entry]);
  }
  const places = children.filter((c) => c.kind !== "compartment");
  const relative = (row: ContentRow) =>
    row.path
      .slice(depth)
      .map((step) => step.name)
      .join(" / ");
  const firstFilled = places.find(
    (c) => c.kind !== "box" && (inside.get(c.id)?.length ?? 0) > 0,
  )?.id;
  const parent = parentOf(place);
  const parentHref = parent ? placeHref(parent) : "/places";
  const options = containerOptions(tree, place.id);
  const addOptions = containerOptions(tree);
  const code = place.code ?? place.id;
  const gridCode = bin ? (bin.code ?? bin.id) : null;
  const arrangeHref = gridCode ? `/places/${gridCode}/bins` : null;
  const checkHref = `/check/start?place=${encodeURIComponent(code)}`;
  const holdsLoose = hasLoose(loose.contents);
  const nothing = places.length === 0 && here.length === 0 && !holdsLoose;
  // Loose contents (amendment 42): near the top when there is something, just above the actions when empty.
  const looseCard = (
    <LooseContentsCard
      place={{ id: place.id, code: place.code, name: place.name }}
      contents={loose.contents}
      vision={loose.vision}
      variant="page"
      {...(find ? { find } : {})}
    />
  );
  const lines = place.notes?.split("\n") ?? [];
  // A bin (or a box with a height) has extra sections in its Edit panel.
  const Editor = showHeight ? BinEditor : PlaceEditor;

  return (
    <>
      <PageHeader
        title={place.name}
        subtitle={
          bin
            ? `Bin · ${binWhere ?? "off the grid"} · ${binSize(place)} units${place.heightUnits === null ? "" : ` · ${place.heightUnits}U`}`
            : (firstLine(place.notes) ?? kindLabel(place.kind))
        }
        back={{ href: parentHref, label: parent?.name ?? "Places" }}
      />
      <PageBody className="lg:max-w-4xl lg:gap-6">
        {place.archivedAt && (
          <Card>
            <p className="type-body-strong m-0">Archived</p>
            <p className="type-body m-0 text-muted">
              It is hidden from the place list. Open Edit to bring it back.
            </p>
          </Card>
        )}
        {bin && (
          <Breadcrumb
            items={place.ancestors.map((step) => ({
              label: step.name,
              href: placeHref(step),
            }))}
          />
        )}
        <InverseBar
          meta={bin ? binSizeAndHeight(place, place.heightUnits) : undefined}
        >
          {bin ? `${place.name} · ${bin.name}` : barTitle(place)}
        </InverseBar>
        {holdsLoose && looseCard}
        {bin && binGrid && arrangeHref && (
          <WhereItSits
            gridName={bin.name}
            gridHref={`${placeHref(bin)}?bin=${encodeURIComponent(place.code ?? place.name)}`}
            arrangeHref={arrangeHref}
            rows={binGrid.rows}
            cols={binGrid.cols}
            others={binGrid.bins.flatMap((b) =>
              b.rowIdx === null || b.colIdx === null
                ? []
                : [
                    {
                      rowIdx: b.rowIdx,
                      colIdx: b.colIdx,
                      rowSpan: b.rowSpan,
                      colSpan: b.colSpan,
                    },
                  ],
            )}
            bin={span}
            place={binWhere}
          />
        )}
        {lines.length > 1 && (
          <p className="type-body m-0 whitespace-pre-line text-muted">
            {place.notes}
          </p>
        )}

        {places.length > 0 && (
          <LabelledSection heading={`Inside ${place.name}`}>
            <RowList>
              {places.map((child) => {
                const group = inside.get(child.id) ?? [];
                const ownList = marks.lists.get(child.id);
                const summary =
                  ownListLine(
                    ownList,
                    new Set(group.map((g) => g.row.itemId)).size,
                  ) ??
                  contentsText(
                    group.map((g) => g.row),
                    { hasLoose: marks.holders.has(child.id) },
                  );
                const note = firstLine(child.notes);
                const text = note ? `${note} · ${summary}` : summary;
                const treeNode = findNode(tree, child.id);
                const href = placeHref(child);
                if (child.kind === "box" || group.length === 0) {
                  return (
                    <DrawerRow
                      key={child.id}
                      code={tileCode(child.kind, child.name)}
                      kind={kindLabel(child.kind)}
                      name={child.name}
                      summary={
                        child.kind === "box" && treeNode
                          ? `${note ? `${note} · ` : ""}${
                              ownListLine(ownList, treeNode.itemCount) ??
                              holdingText({
                                itemCount: treeNode.itemCount,
                                lowCount:
                                  treeNode.lowOrOutCount - treeNode.outCount,
                                outCount: treeNode.outCount,
                                hasLoose: marks.holders.has(child.id),
                              })
                            }`
                          : text
                      }
                      href={href}
                    />
                  );
                }
                return (
                  <DrawerRow
                    key={child.id}
                    code={tileCode(child.kind, child.name)}
                    kind={kindLabel(child.kind)}
                    name={child.name}
                    summary={text}
                    defaultOpen={child.id === firstFilled}
                  >
                    <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
                      {group.map(({ row, href: itemLink, material }) => (
                        <InventoryRow
                          key={`${row.itemId}-${row.locationId}`}
                          href={itemLink}
                          name={row.name}
                          kind={row.kind}
                          spec={row.spec}
                          material={material}
                          alignPictures={anyPartPicture(group.map(partOf))}
                          location={relative(row)}
                          quantity={row.qty}
                          min={row.minQty}
                          state={row.state}
                        />
                      ))}
                      <DrawerOpenRow href={href} name={child.name} />
                    </ul>
                  </DrawerRow>
                );
              })}
            </RowList>
          </LabelledSection>
        )}

        {here.length > 0 && (
          <LabelledSection heading="Kept here">
            <RowList>
              {here.map(({ row, href, material }) => (
                <InventoryRow
                  key={`${row.itemId}-${row.locationId}`}
                  href={href}
                  name={row.name}
                  kind={row.kind}
                  spec={row.spec}
                  material={material}
                  alignPictures={anyPartPicture(here.map(partOf))}
                  location={place.name}
                  quantity={row.qty}
                  min={row.minQty}
                  state={row.state}
                />
              ))}
            </RowList>
          </LabelledSection>
        )}

        {bin && arrangeHref && (
          <Pressable
            href={arrangeHref}
            className="type-button inline-flex min-h-11 items-center self-start text-accent underline underline-offset-4"
          >
            Arrange bins in {bin.name}
          </Pressable>
        )}

        {nothing && (
          <EmptyState title="Nothing here yet">
            Add a part or a tool to this place, or add a place inside it.
          </EmptyState>
        )}

        {!holdsLoose && looseCard}

        <Editor
          actions={
            <>
              <Button
                href={`/inventory/new?kind=part&place=${encodeURIComponent(code)}`}
                icon={PLACE_ACTIONS["add-part"].icon}
                className={placeActionClass("add-part")}
              >
                {PLACE_ACTIONS["add-part"].label}
              </Button>
              <Button
                href={`/inventory/new?kind=tool&place=${encodeURIComponent(code)}`}
                icon={PLACE_ACTIONS["add-tool"].icon}
                className={placeActionClass("add-tool")}
              >
                {PLACE_ACTIONS["add-tool"].label}
              </Button>
              {!bin && (
                <AddPlaceButton
                  options={addOptions}
                  parentId={place.id}
                  label={PLACE_ACTIONS["add-place"].label}
                  icon="map-pin"
                  className={placeActionClass("add-place")}
                />
              )}
              {!bin && place.kind !== "drawer" && (
                <AddBoxButton
                  options={addOptions}
                  parentId={place.id}
                  label={PLACE_ACTIONS["add-box"].label}
                  icon="layout-grid"
                  className={placeActionClass("add-box")}
                />
              )}
              {canAddGrid && (
                <AddGridButton
                  placeId={place.id}
                  placeName={place.name}
                  className={placeActionClass("add-grid")}
                />
              )}
              <Button
                href={checkHref}
                icon={PLACE_ACTIONS.check.icon}
                className={placeActionClass("check")}
              >
                {PLACE_ACTIONS.check.label}
              </Button>
              <PrintLabelSheet
                label={bin ? "Print bin label" : PLACE_ACTIONS.print.label}
                title={bin ? "Bin label" : "Place label"}
                className={placeActionClass("print")}
              >
                <Suspense fallback={<Skeleton className="h-40 w-full" />}>
                  <LabelPanel target={{ locationId: place.id }} primary />
                </Suspense>
              </PrintLabelSheet>
            </>
          }
          place={{
            id: place.id,
            name: place.name,
            notes: place.notes,
            parentId: place.parentId,
            archived: Boolean(place.archivedAt),
            removal,
            afterDeleteHref: parentHref,
          }}
          moveOptions={options}
          moveAsBin={bin !== null}
        >
          {showHeight && (
            <HeightCard
              binId={place.id}
              binName={place.name}
              heightUnits={place.heightUnits}
            />
          )}
          {bin && (
            <p className="type-body m-0 text-muted">
              To move it on the grid, use Arrange bins.
            </p>
          )}
        </Editor>
      </PageBody>
    </>
  );
}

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
