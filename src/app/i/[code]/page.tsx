import { ExternalLink } from "lucide-react";
import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LabelPanel } from "@/app/(app)/_components/label-panel";
import { ItemBarcodes } from "@/components/inventory/item-barcodes";
import { ItemMenu } from "@/components/inventory/item-menu";
import {
  ItemHero,
  ItemMovements,
  ItemReorder,
} from "@/components/inventory/item-sections";
import { ItemStock } from "@/components/inventory/item-stock";
import {
  ReorderJump,
  ReorderScope,
} from "@/components/inventory/reorder-anchor";
import { SavedToast } from "@/components/inventory/saved-toast";
import { PageBody, PageHeader } from "@/components/page-header";
import { ItemNotFoundScreen } from "@/components/status/not-found-screens";
import { Button, Card, Skeleton } from "@/components/ui";
import { shownCategory } from "@/lib/category";
import { readFrom, withFrom } from "@/lib/navigation/from";
import { isDefaultMinimum, isLowByDefault } from "@/lib/stock-state";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getCodeFor } from "@/server/services/codes";
import { getItem } from "@/server/services/items";
import { describeFrom } from "@/server/services/navigation";
import {
  isPanelOf,
  loadItemPage,
  ownPaths,
  packSizeOf,
  resolveTarget,
  summariseMovements,
} from "./item-data";

/** The tab and the history say which item this is: "Heat-set insert M3×5×4 · Bindex". */
export async function generateMetadata({
  params,
}: PageProps<"/i/[code]">): Promise<Metadata> {
  await requireUserOrRedirect();
  const db = getDb();
  const target = await resolveTarget(db, (await params).code);
  if (target?.type !== "item") return { title: "Item" };
  const { name, spec } = await getItem(db, target.itemId);
  return { title: [name, spec].filter(Boolean).join(" ") };
}

export default function Page({ params, searchParams }: PageProps<"/i/[code]">) {
  return (
    <Suspense fallback={<ItemSkeleton />}>
      <ItemView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function ItemSkeleton() {
  return (
    <>
      <PageHeader title="Item" back={{ href: "/inventory", to: "Inventory" }} />
      <PageBody className="lg:max-w-5xl">
        <div className="flex gap-4">
          <Skeleton className="size-24 flex-none" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-7 w-3/4" />
            <Skeleton className="h-7 w-1/2" />
            <Skeleton className="h-6 w-24" />
          </div>
        </div>
        <Card>
          <Skeleton className="h-13 w-40" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-13 w-full" />
        </Card>
        <Skeleton className="h-28 w-full" />
      </PageBody>
    </>
  );
}

async function ItemView({
  params,
  searchParams,
}: {
  params: PageProps<"/i/[code]">["params"];
  searchParams: PageProps<"/i/[code]">["searchParams"];
}) {
  await requireUserOrRedirect();
  const { code: param } = await params;
  const query = await searchParams;
  const db = getDb();

  const target = await resolveTarget(db, param);
  if (!target) return <ItemNotFoundScreen />;
  if (target.type === "place") redirect(`/places/${target.code}` as Route);

  // Where the visitor came from, never this page itself; its words, else the list.
  const code = await getCodeFor(db, { itemId: target.itemId });
  const described = await describeFrom(
    db,
    readFrom(query.from, {
      not: ownPaths(param, { code, id: target.itemId }),
    }),
  );
  const back = described ?? { href: "/inventory", to: "Inventory" };
  const from = described?.href ?? null;
  const placeCode = /^\/places\/([A-Za-z0-9-]+)(?:\?|$)/.exec(back.href)?.[1];
  const here = withFrom(`/i/${code ?? target.itemId}`, back.href, "/inventory");
  const { item, places, destinations, link, barcodes } = await loadItemPage(
    db,
    target.itemId,
    here,
  );
  const address = item.code ?? item.id;
  // The card's links to other items, and the edit and movements links, say where this page was reached from.
  // Edit's own Back and Cancel go back to this page, which keeps its `from`: reached from the desktop panel
  // of this very item, Edit is not told so (it would go to the panel, and leave this page behind).
  const editHref = withFrom(
    `/i/${address}/edit`,
    isPanelOf(from, item) ? null : from,
    "/inventory",
  );
  const lowOrOut = item.state !== "ok";
  const menu = (
    <ItemMenu
      itemId={item.id}
      name={item.name}
      editHref={editHref}
      canDelete={item.recentMovements.length === 0}
      archived={item.archivedAt !== null}
      afterDelete={{
        href: back.href,
        panel: isPanelOf(back.href, item)
          ? { code: item.code, id: item.id }
          : null,
      }}
    />
  );
  const reorder = (
    <ItemReorder
      itemId={item.id}
      link={link}
      minimum={item.minQtyInForce}
      minimumByDefault={isDefaultMinimum(item)}
      lowByDefault={isLowByDefault(item)}
      editHref={editHref}
    />
  );
  // The phone's action bar: Reorder (the store page itself when it is low and
  // there is one) beside the one primary, Print label. Both say just "Reorder",
  // so Print label keeps its room on a 320 px phone.
  const storeUrl =
    link?.url && /^https?:\/\//i.test(link.url) ? link.url : null;
  const reorderLead =
    lowOrOut && storeUrl ? (
      <Button
        href={storeUrl}
        target="_blank"
        rel="noopener noreferrer"
        variant="secondary"
        size="lg"
        icon={ExternalLink}
        aria-label="Reorder: open the store page"
      >
        Reorder
      </Button>
    ) : (
      <ReorderJump />
    );
  const movements = summariseMovements(item.recentMovements, places, {
    showPlace: places.length > 1,
  });
  const now = new Date();

  const category = shownCategory(item);

  return (
    <>
      <PageHeader
        title={item.name}
        back={back}
        actions={menu}
        desktopActions={menu}
      />
      <PageBody className="lg:max-w-5xl">
        <ReorderScope>
          {query.added === "1" && placeCode && (
            <SavedToast
              message={`${item.name} saved.`}
              addAnotherHref={`/inventory/new?kind=${item.kind}&place=${placeCode}`}
            />
          )}
          {item.archivedAt && (
            <Card>
              <p className="type-body m-0">
                <strong>Archived.</strong> It is hidden from searches. Restore
                it from the menu.
              </p>
            </Card>
          )}
          <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
            <div className="flex flex-col gap-4">
              <ItemHero
                name={item.name}
                kind={item.kind}
                spec={item.spec}
                material={item.material}
                pictureChoice={item.pictureChoice}
                category={category?.label ?? null}
                categorySource={category?.source}
                code={item.code}
                photoId={item.photos[0] ?? item.primaryPhotoId}
                nameAs="p"
                nameOnPhoneOnly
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
              >
                {lowOrOut && reorder}
              </ItemStock>
            </div>
            <div className="flex flex-col gap-4">
              {!lowOrOut && reorder}
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <LabelPanel
                  target={{ itemId: item.id }}
                  primary
                  barLead={reorderLead}
                />
              </Suspense>
              <ItemBarcodes
                itemId={item.id}
                rows={barcodes}
                here={here}
                archived={item.archivedAt !== null}
              />
              {item.notes && (
                <Card eyebrow="Notes">
                  <p className="type-body m-0 whitespace-pre-line [overflow-wrap:anywhere]">
                    {item.notes}
                  </p>
                </Card>
              )}
              <ItemMovements
                movements={movements}
                showAllHref={withFrom(
                  `/i/${address}/movements`,
                  from,
                  "/inventory",
                )}
                now={now}
              />
            </div>
          </div>
        </ReorderScope>
      </PageBody>
    </>
  );
}
