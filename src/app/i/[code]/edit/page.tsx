import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { formFromItem } from "@/components/inventory/form-defaults";
import { ItemForm } from "@/components/inventory/item-form";
import { PageBody, PageHeader } from "@/components/page-header";
import { ItemNotFoundScreen } from "@/components/status/not-found-screens";
import { Skeleton } from "@/components/ui";
import { readFrom, withFrom } from "@/lib/navigation/from";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getDefaultMinQty } from "@/server/services/minimum";
import { isPanelOf, loadItemPage, ownPaths, resolveTarget } from "../item-data";
import { updateItemAction } from "./actions";

export const metadata: Metadata = { title: "Edit item" };

/** The header and the body of the page, as one piece: the screen for a code that is not an item replaces both. */
function EditShell({
  back,
  children,
}: {
  back: { href: string; to: string };
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader title="Edit item" back={back} />
      <PageBody className="lg:max-w-2xl lg:pb-6">{children}</PageBody>
    </>
  );
}

export default function Page({
  params,
  searchParams,
}: PageProps<"/i/[code]/edit">) {
  return (
    <Suspense
      fallback={
        <EditShell back={{ href: "/inventory", to: "Inventory" }}>
          <Skeleton className="h-96 w-full" />
        </EditShell>
      }
    >
      <EditItem params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditItem({
  params,
  searchParams,
}: {
  params: PageProps<"/i/[code]/edit">["params"];
  searchParams: PageProps<"/i/[code]/edit">["searchParams"];
}) {
  await requireUserOrRedirect();
  const { code } = await params;
  const query = await searchParams;
  const db = getDb();
  const target = await resolveTarget(db, code);
  if (target?.type !== "item") return <ItemNotFoundScreen />;
  const [{ item, places, destinations, link }, defaultMinQty] =
    await Promise.all([loadItemPage(db, target.itemId), getDefaultMinQty(db)]);
  const several = places.length > 1;
  const address = item.code ?? item.id;
  // Back and Cancel go to the item, keeping where it was reached from; from the desktop panel, to the panel.
  const from = readFrom(query.from, { not: ownPaths(code, item) });
  const back = isPanelOf(from, item)
    ? { href: from as string, to: "Inventory" }
    : {
        href: withFrom(`/i/${address}`, from, "/inventory"),
        to: item.spec ? `${item.name} ${item.spec}` : item.name,
      };
  return (
    <EditShell back={back}>
      <ItemForm
        action={updateItemAction}
        mode="edit"
        savedPicture={item.pictureChoice}
        defaults={formFromItem({
          ...item,
          locationId:
            places.length === 1 ? (places[0]?.locationId ?? null) : null,
          link,
        })}
        places={destinations}
        defaultMinQty={defaultMinQty}
        cancelHref={back.href}
        placesNote={
          several
            ? `It lives in ${places.length} places. Move stock between them from the item page.`
            : undefined
        }
      />
    </EditShell>
  );
}
