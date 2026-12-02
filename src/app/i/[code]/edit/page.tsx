import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { formFromItem } from "@/components/inventory/form-defaults";
import { ItemForm } from "@/components/inventory/item-form";
import { PageBody, PageHeader } from "@/components/page-header";
import { ItemNotFoundScreen } from "@/components/status/not-found-screens";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getDefaultMinQty } from "@/server/services/minimum";
import { loadItemPage, resolveTarget } from "../item-data";
import { updateItemAction } from "./actions";

export const metadata: Metadata = { title: "Edit item" };

/** The header and the body of the page, as one piece: the screen for a code that is not an item replaces both. */
function EditShell({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Edit item" back={{ href: "/inventory" }} />
      <PageBody className="lg:max-w-2xl lg:pb-6">{children}</PageBody>
    </>
  );
}

export default function Page({ params }: PageProps<"/i/[code]/edit">) {
  return (
    <Suspense
      fallback={
        <EditShell>
          <Skeleton className="h-96 w-full" />
        </EditShell>
      }
    >
      <EditItem params={params} />
    </Suspense>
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
  if (target?.type !== "item") return <ItemNotFoundScreen />;
  const [{ item, places, destinations, link }, defaultMinQty] =
    await Promise.all([loadItemPage(db, target.itemId), getDefaultMinQty(db)]);
  const several = places.length > 1;
  return (
    <EditShell>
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
        cancelHref={`/i/${item.code ?? item.id}`}
        placesNote={
          several
            ? `It lives in ${places.length} places. Move stock between them from the item page.`
            : undefined
        }
      />
    </EditShell>
  );
}
