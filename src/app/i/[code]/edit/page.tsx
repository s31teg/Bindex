import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formFromItem } from "@/components/inventory/form-defaults";
import { ItemForm } from "@/components/inventory/item-form";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { loadItemPage, resolveTarget } from "../item-data";
import { updateItemAction } from "./actions";

export const metadata: Metadata = { title: "Edit item" };

export default function Page({ params }: PageProps<"/i/[code]/edit">) {
  return (
    <>
      <PageHeader title="Edit item" back={{ href: "/inventory" }} />
      <PageBody className="lg:max-w-2xl lg:pb-6">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <EditItem params={params} />
        </Suspense>
      </PageBody>
    </>
  );
}

async function EditItem({
  params,
}: {
  params: PageProps<"/i/[code]/edit">["params"];
}) {
  await requireUserOrRedirect();
  const { code } = await params;
  const db = getDb();
  const target = await resolveTarget(db, code);
  if (target?.type !== "item") notFound();
  const { item, places, destinations, link } = await loadItemPage(
    db,
    target.itemId,
  );
  const several = places.length > 1;
  return (
    <ItemForm
      action={updateItemAction}
      mode="edit"
      defaults={formFromItem({
        ...item,
        locationId:
          places.length === 1 ? (places[0]?.locationId ?? null) : null,
        link,
      })}
      places={destinations}
      cancelHref={`/i/${item.code ?? item.id}`}
      placesNote={
        several
          ? `It lives in ${places.length} places. Move stock between them from the item page.`
          : undefined
      }
    />
  );
}
