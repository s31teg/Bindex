import { Printer } from "lucide-react";
import { Fragment, Suspense } from "react";
import { DrawerOpenRow, DrawerRow } from "@/components/drawer-row";
import { PlaceHitRow } from "@/components/inventory/place-hit-row";
import { InventoryRow } from "@/components/inventory-row";
import { LabelledSection } from "@/components/labelled-section";
import { PageBody, PageHeader } from "@/components/page-header";
import { anyPartPicture } from "@/components/part-picture";
import { AddBagsButton } from "@/components/places/add-bags";
import { AddGridButton } from "@/components/places/add-grid";
import {
  AddHereButton,
  AddHereSheet,
  PlaceActionsProvider,
} from "@/components/places/add-here";
import {
  addHerePage,
  addKeysOf,
  checkStartHref,
} from "@/components/places/add-here-model";
import { AddBoxButton, AddPlaceButton } from "@/components/places/add-place";
import { BinEditor, HeightCard } from "@/components/places/bin-editor";
import { BoxLabelsButton } from "@/components/places/box-labels-sheet";
import { CheckAction } from "@/components/places/check-action";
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
  BIN_LABEL_ACTION,
  PLACE_ACTIONS,
  type PlaceActionKey,
  ROW_BUTTON_CLASS,
  RowLabel,
  rowKeysOf,
} from "@/components/places/place-actions";
import { PlaceEditor } from "@/components/places/place-edit";
import { PrintLabelSheet } from "@/components/places/print-label-sheet";
import { WhereItSits } from "@/components/places/where-it-sits";
import { RowList } from "@/components/row-list";
import {
  Breadcrumb,
  Card,
  EmptyState,
  InverseBar,
  Skeleton,
} from "@/components/ui";
import { Pressable } from "@/components/ui/pressable";
import { binPlace, binSize, binSizeAndHeight } from "@/lib/bin-grid";
import { isBinGrid, type Span } from "@/lib/grid";
import { withFrom } from "@/lib/navigation/from";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { isDefaultMinimum } from "@/lib/stock-state";
import { getDb } from "@/server/db/client";
import { labelStates } from "@/server/printing/place-labels";
import { listBags, nextBagNumberOf } from "@/server/services/bags";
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
import { archivedPlaceOf } from "./_archived";
import {
  containerOptions,
  loadDescriptionChars,
  loadLoose,
  loadLooseMarks,
  loadTree,
} from "./_data";
import { itemFacts } from "./_facts";
import {
  type BagRowFacts,
  bagRowDetail,
  bagRowLabel,
  bagsHeading,
  bagsMeta,
  barTitle,
  contentsText,
  emptyPlaceWords,
  firstLine,
  labelLine,
  ownListLine,
  parentOf,
  plainActionKeys,
} from "./_view";

/** How many live bags a storage box's node holds directly; 0 for any other place. */
function bagsIn(node: { kind: string; children: readonly { kind: string }[] }) {
  return node.kind === "storage_box"
    ? node.children.filter((child) => child.kind === "bag").length
    : 0;
}

/** The bar's "4 BAGS", kept on one line: the title beside it is what wraps. */
function bagsCount(bags: number) {
  const meta = bagsMeta(bags);
  return meta === undefined ? undefined : (
    <span className="whitespace-nowrap">{meta}</span>
  );
}

/**
 * A cabinet, drawer, shelf, room or other place (design/screens.md M6). A bin
 * (a box without a grid whose parent is a bin grid, M21) adds where it sits, its
 * height and a link to Arrange bins; any box that has a height shows its Height
 * card in the Edit panel.
 *
 * A storage box (M27, D8) and a bag (M30) are plain places in variants
 * (design-spec amendment 44): a storage box lists its bags as rows with their
 * photos and what they hold, and its own loose contents card is quiet; a bag
 * opens on its loose contents card, with "Take photo" the one primary when it is
 * empty, and says in words where its label stands.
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
  const storageBox = place.kind === "storage_box";
  const bagPlace = place.kind === "bag";
  const [
    children,
    rows,
    tree,
    removal,
    loose,
    marks,
    bagRows,
    nextBag,
    labelState,
    descriptionChars,
  ] = await Promise.all([
    listChildren(db, place.id),
    getContents(db, place.id, { recursive: true }),
    loadTree(),
    getRemovalState(db, place.id),
    loadLoose(db, place.id),
    loadLooseMarks(),
    storageBox ? listBags(db, place.id) : Promise.resolve([]),
    storageBox ? nextBagNumberOf(db, place.id) : Promise.resolve(1),
    bagPlace
      ? labelStates(db, [place.id]).then((states) => states.get(place.id))
      : Promise.resolve(undefined),
    loadDescriptionChars(),
  ]);
  const facts = await itemFacts(
    db,
    rows.map((r) => r.itemId),
  );
  const withLinks = rows.map((row) => ({
    row,
    material: facts.get(row.itemId)?.material ?? null,
    pictureChoice: facts.get(row.itemId)?.pictureChoice ?? null,
    // The item's Back comes back to this page.
    href: withFrom(
      itemHref({
        code: facts.get(row.itemId)?.code ?? null,
        id: row.itemId,
      }),
      placeHref(place),
    ),
  }));
  // A row of a part that shows a picture (drawn, or chosen) has one; the others keep its space so the names line up (`anyPartPicture`, amendment 30).
  const partOf = ({
    row,
    material,
    pictureChoice,
  }: {
    row: ContentRow;
    material: string | null;
    pictureChoice: PictureChoice | null;
  }) => ({
    name: row.name,
    spec: row.spec,
    material,
    kind: row.kind,
    pictureChoice,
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
  const options = containerOptions(tree, place.id, place.kind);
  const addOptions = containerOptions(tree);
  const code = place.code ?? place.id;
  const gridCode = bin ? (bin.code ?? bin.id) : null;
  const arrangeHref = gridCode ? `/places/${gridCode}/bins` : null;
  const holdsLoose = hasLoose(loose.contents);
  const nothing =
    !storageBox &&
    !bagPlace &&
    places.length === 0 &&
    here.length === 0 &&
    !holdsLoose;
  const archived = await archivedPlaceOf(
    db,
    place,
    loose.contents.archivedName,
  );
  const actionKeys = plainActionKeys({
    kind: place.kind,
    archived: Boolean(place.archivedAt),
    bin: bin !== null,
    canAddGrid,
  });
  // The page's one primary is "Add here" in the bar, except where the page's own empty state holds it:
  // a bag whose Loose contents card is empty and can be changed ("Take photo"), and a storage box with
  // no bags whose empty state offers "Add bags". On an archived place nothing in the bar is primary.
  const bagCardLeads = bagPlace && !holdsLoose && loose.contents.editable;
  // The empty state's words and button come from the same fact the Add sheet is blocked by: the nearest archived place.
  const emptyWords = emptyPlaceWords({
    storageBox,
    blocked: archived !== null,
  });
  const emptyBoxAddsBags =
    storageBox && bagRows.length === 0 && emptyWords.addsBags;
  const add = addHerePage({
    keys: addKeysOf(actionKeys),
    code,
    bagCardLeads,
    emptyBoxAddsBags,
    archived,
  });
  const addKeys = new Set(add.rows.map((row) => row.key));
  // Loose contents (amendment 42): near the top when there is something, just above the row of three when empty.
  // A storage box's own card is quiet (every button secondary) and sits after what the box keeps itself;
  // a bag's leads its page, with "Take photo" the one primary when it is empty (amendment 44).
  // Wherever "Add here" is the page's primary the card is quiet too (amendment 50).
  const looseCard = (
    <LooseContentsCard
      place={{ id: place.id, code: place.code, name: place.name }}
      contents={loose.contents}
      vision={loose.vision}
      variant="page"
      {...(find ? { find } : {})}
      {...(storageBox
        ? { quiet: true, eyebrow: `Loose contents of ${place.name}` }
        : {})}
      {...(bagPlace ? { lead: true } : {})}
      {...(add.variant === "primary" ? { quiet: true } : {})}
    />
  );
  const bagFacts = (row: (typeof bagRows)[number]): BagRowFacts => ({
    name: row.name,
    description: row.description,
    photo: row.photo !== null,
    lines: row.lines,
    itemCount: row.itemCount,
    lowCount: row.lowCount,
    outCount: row.outCount,
  });
  // The row of three: the label action and Check; Edit is the editor's.
  const rowButton = (key: PlaceActionKey) => {
    switch (key) {
      case "check":
        return (
          <CheckAction
            href={checkStartHref(code, add.blocked)}
            blocked={add.blocked}
          />
        );
      case "print-set":
        return (
          <BoxLabelsButton
            box={{ id: place.id, name: place.name, code: place.code }}
            label={
              <RowLabel
                icon={Printer}
                short={PLACE_ACTIONS["print-set"].short}
                long={PLACE_ACTIONS["print-set"].label}
              />
            }
            name={PLACE_ACTIONS["print-set"].label}
            className={ROW_BUTTON_CLASS}
          />
        );
      case "print-bag":
        return (
          <PrintLabelSheet
            label={
              <RowLabel
                icon={Printer}
                short={PLACE_ACTIONS["print-bag"].short}
                long={PLACE_ACTIONS["print-bag"].label}
              />
            }
            name={PLACE_ACTIONS["print-bag"].label}
            title="Bag label"
            className={ROW_BUTTON_CLASS}
          >
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <LabelPanel target={{ locationId: place.id }} primary />
            </Suspense>
          </PrintLabelSheet>
        );
      case "print": {
        const name = bin ? BIN_LABEL_ACTION : PLACE_ACTIONS.print.label;
        return (
          <PrintLabelSheet
            label={
              <RowLabel
                icon={Printer}
                short={PLACE_ACTIONS.print.short}
                long={name}
              />
            }
            name={name}
            title={bin ? "Bin label" : "Place label"}
            className={ROW_BUTTON_CLASS}
          >
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <LabelPanel target={{ locationId: place.id }} primary />
            </Suspense>
          </PrintLabelSheet>
        );
      }
      default:
        return null;
    }
  };
  const lines = place.notes?.split("\n") ?? [];
  // A bin (or a box with a height) has extra sections in its Edit panel.
  const Editor = showHeight ? BinEditor : PlaceEditor;

  return (
    <PlaceActionsProvider>
      <PageHeader
        title={place.name}
        subtitle={
          bin
            ? `Bin · ${binWhere ?? "off the grid"} · ${binSize(place)} units${place.heightUnits === null ? "" : ` · ${place.heightUnits}U`}`
            : (firstLine(place.notes) ?? kindLabel(place.kind))
        }
        back={{ href: parentHref, to: parent?.name ?? "Places" }}
        {...(add.shown
          ? { desktopActions: <AddHereButton placement="header" /> }
          : {})}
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
          meta={
            bin
              ? binSizeAndHeight(place, place.heightUnits)
              : storageBox
                ? bagsCount(bagRows.filter((row) => row.kind === "bag").length)
                : undefined
          }
        >
          {bin ? `${place.name} · ${bin.name}` : barTitle(place)}
        </InverseBar>
        {bagPlace && looseCard}
        {!storageBox && !bagPlace && holdsLoose && looseCard}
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

        {storageBox && bagRows.length > 0 && (
          <LabelledSection
            heading={bagsHeading(
              place.name,
              bagRows.map((row) => row.kind),
            )}
          >
            <RowList>
              {bagRows.map((row) => (
                <PlaceHitRow
                  key={row.id}
                  href={placeHref(row)}
                  photo={row.photo}
                  tile={tileCode(row.kind, row.name)}
                  title={row.name}
                  detail={bagRowDetail(bagFacts(row))}
                  label={bagRowLabel(bagFacts(row))}
                  detailWeight="regular"
                  wrapDetail
                />
              ))}
            </RowList>
          </LabelledSection>
        )}

        {storageBox && bagRows.length === 0 && (
          <EmptyState
            title={emptyWords.title}
            {...(emptyWords.addsBags
              ? {
                  action: (
                    <AddBagsButton
                      box={{ id: place.id, name: place.name }}
                      nextNumber={nextBag}
                      descriptionChars={descriptionChars}
                      variant="primary"
                    />
                  ),
                }
              : {})}
          >
            {emptyWords.text}
          </EmptyState>
        )}

        {!storageBox && !bagPlace && places.length > 0 && (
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
                        (child.kind === "box" ||
                          child.kind === "storage_box") &&
                        treeNode
                          ? `${note ? `${note} · ` : ""}${
                              ownListLine(ownList, treeNode.itemCount) ??
                              holdingText({
                                // A storage box says how many bags, as the place tree does.
                                ...(bagsIn(treeNode) > 0
                                  ? { bagCount: bagsIn(treeNode) }
                                  : {}),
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
                      {group.map(
                        ({ row, href: itemLink, material, pictureChoice }) => (
                          <InventoryRow
                            key={`${row.itemId}-${row.locationId}`}
                            href={itemLink}
                            name={row.name}
                            kind={row.kind}
                            spec={row.spec}
                            material={material}
                            pictureChoice={pictureChoice}
                            alignPictures={anyPartPicture(group.map(partOf))}
                            location={relative(row)}
                            quantity={row.qty}
                            min={row.minQtyInForce}
                            minByDefault={isDefaultMinimum(row)}
                            state={row.state}
                          />
                        ),
                      )}
                      <DrawerOpenRow href={href} name={child.name} />
                    </ul>
                  </DrawerRow>
                );
              })}
            </RowList>
          </LabelledSection>
        )}

        {here.length > 0 && (
          <LabelledSection
            heading={
              storageBox
                ? `Kept in ${place.name} itself`
                : bagPlace
                  ? `Kept in ${place.name}`
                  : "Kept here"
            }
          >
            <RowList>
              {here.map(({ row, href, material, pictureChoice }) => (
                <InventoryRow
                  key={`${row.itemId}-${row.locationId}`}
                  href={href}
                  name={row.name}
                  kind={row.kind}
                  spec={row.spec}
                  material={material}
                  pictureChoice={pictureChoice}
                  alignPictures={anyPartPicture(here.map(partOf))}
                  location={place.name}
                  quantity={row.qty}
                  min={row.minQtyInForce}
                  minByDefault={isDefaultMinimum(row)}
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
          <EmptyState title={emptyWords.title}>{emptyWords.text}</EmptyState>
        )}

        {bagPlace && labelState && (
          <p className="type-small m-0 text-muted">{labelLine(labelState)}</p>
        )}

        {!bagPlace && (storageBox || !holdsLoose) && looseCard}

        <Editor
          actions={rowKeysOf(actionKeys).map(
            (key) =>
              key !== "edit" && <Fragment key={key}>{rowButton(key)}</Fragment>,
          )}
          descriptionChars={descriptionChars}
          place={{
            id: place.id,
            name: place.name,
            kind: place.kind,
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

        {add.shown && (
          <AddHereSheet
            placeName={place.name}
            rows={add.rows}
            blocked={add.blocked}
          />
        )}
        {addKeys.has("add-place") && (
          <AddPlaceButton
            sheet="add-place"
            options={addOptions}
            parentId={place.id}
            descriptionChars={descriptionChars}
          />
        )}
        {addKeys.has("add-box") && (
          <AddBoxButton
            sheet="add-box"
            options={addOptions}
            parentId={place.id}
          />
        )}
        {addKeys.has("add-grid") && (
          <AddGridButton
            sheet="add-grid"
            placeId={place.id}
            placeName={place.name}
          />
        )}
        {addKeys.has("add-bags") && (
          <AddBagsButton
            sheet="add-bags"
            box={{ id: place.id, name: place.name }}
            nextNumber={nextBag}
            descriptionChars={descriptionChars}
          />
        )}
        {add.shown && <AddHereButton placement="bar" variant={add.variant} />}
      </PageBody>
    </PlaceActionsProvider>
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
