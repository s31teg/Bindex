import { ArrowUpRight } from "lucide-react";
import { Suspense } from "react";
import { LabelPanel } from "@/app/(app)/_components/label-panel";
import {
  loadItemPage,
  packSizeOf,
  resolveTarget,
} from "@/app/i/[code]/item-data";
import { DetailPanel } from "@/components/detail-panel";
import { ItemBarcodes } from "@/components/inventory/item-barcodes";
import { ItemHero, ItemReorder } from "@/components/inventory/item-sections";
import { ItemStock } from "@/components/inventory/item-stock";
import { Button, Skeleton } from "@/components/ui";
import { shownCategory } from "@/lib/category";
import { withFrom } from "@/lib/navigation/from";
import { isDefaultMinimum, isLowByDefault } from "@/lib/stock-state";
import { getDb } from "@/server/db/client";
import { getCodeFor } from "@/server/services/codes";
import type { InventoryQuery } from "./query";
import { inventoryHref } from "./query";

/** The desktop detail panel's placeholder while the item loads. */
export function ItemPanelSkeleton({ closeHref }: { closeHref: string }) {
  return (
    <DetailPanel title="Loading" closeHref={closeHref}>
      <div className="flex gap-4">
        <Skeleton className="size-[72px] flex-none" />
        <Skeleton className="h-16 flex-1" />
      </div>
      <Skeleton className="h-13 w-full" />
      <Skeleton className="h-28 w-full" />
    </DetailPanel>
  );
}

/**
 * The selected row's details beside the table: photo, name and spec, the
 * quantity with quick amounts, where it lives, the reorder block and the label.
 */
export async function ItemPanel({
  code,
  query,
  closeHref,
}: {
  code: string;
  /** The list's own query: the panel's links to other pages say they came from this list with this panel open. */
  query: InventoryQuery;
  closeHref: string;
}) {
  const db = getDb();
  const target = await resolveTarget(db, code);
  if (target?.type !== "item") {
    return (
      <DetailPanel title="Not found" closeHref={closeHref}>
        <p className="type-body m-0 text-muted">
          Nothing has the code {code}. It may have been deleted.
        </p>
      </DetailPanel>
    );
  }
  const code0 = await getCodeFor(db, { itemId: target.itemId });
  // This list with this item's panel open: what the item's page, Edit and Print in browser come back to.
  const listHref = inventoryHref(query, { item: code0 ?? target.itemId });
  const { item, places, destinations, link, barcodes } = await loadItemPage(
    db,
    target.itemId,
    listHref,
  );
  const address = item.code ?? item.id;
  const editHref = withFrom(`/i/${address}/edit`, listHref);
  const category = shownCategory(item);
  return (
    <DetailPanel
      eyebrow={`${item.kind === "part" ? "Part" : "Tool"}${item.code ? ` · ${item.code}` : ""}`}
      title={item.name}
      closeHref={closeHref}
    >
      <ItemHero
        name={item.name}
        kind={item.kind}
        spec={item.spec}
        material={item.material}
        pictureChoice={item.pictureChoice}
        category={category?.label ?? null}
        categorySource={category?.source}
        code={null}
        photoId={item.photos[0] ?? item.primaryPhotoId}
        photoSize={72}
        hideName
        hideMeta
      />
      <ItemStock
        itemId={item.id}
        kind={item.kind}
        unit={item.unit}
        minQtyInForce={item.minQtyInForce}
        minByDefault={isDefaultMinimum(item)}
        packQty={packSizeOf(link)}
        places={places}
        destinations={destinations}
        editHref={editHref}
        variant="panel"
      />
      <ItemReorder
        itemId={item.id}
        link={link}
        minimum={item.minQtyInForce}
        minimumByDefault={isDefaultMinimum(item)}
        lowByDefault={isLowByDefault(item)}
        editHref={editHref}
      />
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <LabelPanel target={{ itemId: item.id }} from={listHref} />
      </Suspense>
      <ItemBarcodes
        itemId={item.id}
        rows={barcodes}
        archived={item.archivedAt !== null}
        here={listHref}
      />
      <Button
        href={withFrom(`/i/${address}`, listHref)}
        variant="ghost"
        icon={ArrowUpRight}
        block
      >
        Open the item page
      </Button>
    </DetailPanel>
  );
}
