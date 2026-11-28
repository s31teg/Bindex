import type { Metadata, Route } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { addHref } from "@/components/intake/place-links";
import { emptyForm } from "@/components/inventory/form-defaults";
import { ItemForm } from "@/components/inventory/item-form";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { flattenPlaces } from "@/lib/place-options";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { resolveCode } from "@/server/services/codes";
import { getTree } from "@/server/services/locations";
import { createItemAction } from "./actions";

export const metadata: Metadata = { title: "Add item" };

export default function Page({ searchParams }: PageProps<"/inventory/new">) {
  return (
    <Suspense fallback={<Shell back="/inventory" body={<FormSkeleton />} />}>
      <NewItem searchParams={searchParams} />
    </Suspense>
  );
}

/** The header and the page body; Back goes to the place the form was opened from. */
function Shell({ back, body }: { back: string; body: ReactNode }) {
  return (
    <>
      <PageHeader title="Add item" back={{ href: back }} />
      <PageBody className="lg:max-w-2xl lg:pb-6">{body}</PageBody>
    </>
  );
}

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-96 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

async function NewItem({
  searchParams,
}: {
  searchParams: PageProps<"/inventory/new">["searchParams"];
}) {
  await requireUserOrRedirect();
  const params = await searchParams;
  const one = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  const kind = one(params.kind) === "tool" ? "tool" : "part";
  const db = getDb();
  const [tree, resolved] = await Promise.all([
    getTree(db),
    one(params.place) ? resolveCode(db, one(params.place)) : null,
  ]);
  const defaults = emptyForm(kind);
  if (resolved?.type === "location") defaults.locationId = resolved.locationId;
  // Opened from a place's page: Back and Cancel return there.
  const fromPlace = resolved?.type === "location" ? resolved.code : undefined;
  const back = fromPlace ? `/places/${fromPlace}` : "/inventory";
  return (
    <Shell
      back={back}
      body={
        <>
          {resolved?.type === "location" && (
            // The mirror of /add's "Add by hand instead": the photo way keeps the place.
            <p className="type-small m-0 mb-4">
              <Link
                href={
                  addHref({
                    id: resolved.locationId,
                    code: resolved.code,
                  }) as Route
                }
                className="-ml-1 inline-flex min-h-11 items-center px-1 text-accent underline underline-offset-4"
              >
                Add from a packaging photo instead
              </Link>
            </p>
          )}
          <ItemForm
            action={createItemAction}
            mode="create"
            defaults={defaults}
            places={flattenPlaces(tree)}
            cancelHref={back}
            fromPlace={fromPlace}
          />
        </>
      }
    />
  );
}
