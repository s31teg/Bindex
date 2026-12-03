import type { Metadata, Route } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import {
  addHref,
  backTarget,
  carryFromParams,
} from "@/components/intake/place-links";
import { emptyForm } from "@/components/inventory/form-defaults";
import { ItemForm } from "@/components/inventory/item-form";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { flattenPlaces } from "@/lib/place-options";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { resolveCode } from "@/server/services/codes";
import { getTree } from "@/server/services/locations";
import { getDefaultMinQty } from "@/server/services/minimum";
import { looseLineOf } from "../loose-results";
import { createItemAction } from "./actions";

export const metadata: Metadata = { title: "Add item" };

export default function Page({ searchParams }: PageProps<"/inventory/new">) {
  return (
    <Suspense
      fallback={
        <Shell
          back={{ href: "/inventory", to: "Inventory" }}
          body={<FormSkeleton />}
        />
      }
    >
      <NewItem searchParams={searchParams} />
    </Suspense>
  );
}

/** The header and the page body; Back goes to the place the form was opened from. */
function Shell({
  back,
  body,
}: {
  back: { href: string; to: string };
  body: ReactNode;
}) {
  return (
    <>
      <PageHeader title="Add item" back={back} />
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
  // From Put away's "Add it to Bindex": the packet's barcode, checked, and that Back goes to the scanner.
  const carry = carryFromParams(params.barcode, params.back);
  const db = getDb();
  const [tree, resolved, defaultMinQty] = await Promise.all([
    getTree(db),
    one(params.place) ? resolveCode(db, one(params.place)) : null,
    getDefaultMinQty(db),
  ]);
  const defaults = emptyForm(kind);
  if (resolved?.type === "location") defaults.locationId = resolved.locationId;
  // Made from a line of a place's loose contents: the name and the count come with the link.
  const name = one(params.name).trim().slice(0, 200);
  if (name) defaults.name = name;
  const qty = /^\d{1,3}$/.test(one(params.qty)) ? Number(one(params.qty)) : 0;
  if (qty >= 1) defaults.quantity = String(qty);
  const fromLoose = await looseLineOf(
    db,
    resolved?.type === "location" ? resolved.locationId : null,
    one(params.loose),
  );
  const placeName =
    resolved?.type === "location"
      ? flattenPlaces(tree).find((p) => p.id === resolved.locationId)?.name
      : undefined;
  // Opened from a place's page: Back and Cancel return there.
  const fromPlace = resolved?.type === "location" ? resolved.code : undefined;
  const back = backTarget(
    carry,
    fromPlace ? `/places/${fromPlace}` : "/inventory",
  );
  if (carry.barcode) defaults.barcode = carry.barcode;
  const backTo =
    carry.back === "scan"
      ? "Scan"
      : fromPlace && placeName
        ? placeName
        : "Inventory";
  return (
    <Shell
      back={{ href: back, to: backTo }}
      body={
        <>
          {resolved?.type === "location" && (
            // The mirror of /add's "Add by hand instead": the photo way keeps the place.
            <p className="type-small m-0 mb-4">
              <Link
                href={
                  addHref(
                    {
                      id: resolved.locationId,
                      code: resolved.code,
                    },
                    carry,
                  ) as Route
                }
                className="-ml-1 inline-flex min-h-11 items-center px-1 text-accent underline underline-offset-4"
              >
                Add from a packaging photo instead
              </Link>
            </p>
          )}
          {fromLoose && placeName && (
            <p className="type-small m-0 mb-4 text-muted">
              Making “{fromLoose.line}” from the list of {placeName} an item.
              The line leaves the list when you save.
            </p>
          )}
          <ItemForm
            action={createItemAction}
            mode="create"
            defaults={defaults}
            places={flattenPlaces(tree)}
            defaultMinQty={defaultMinQty}
            cancelHref={back}
            fromPlace={fromPlace}
            fromLoose={fromLoose ?? undefined}
            back={carry.back ?? undefined}
          />
        </>
      }
    />
  );
}
