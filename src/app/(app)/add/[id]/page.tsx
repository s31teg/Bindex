import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { IntakeEditor } from "@/components/intake/intake-editor";
import { itemPath } from "@/components/intake/item-path";
import { backTarget, carryFromParams } from "@/components/intake/place-links";
import { toSnapshot } from "@/components/intake/snapshot";
import { PageBody, PageHeader } from "@/components/page-header";
import { PageNotFoundScreen } from "@/components/status/not-found-screens";
import { Skeleton } from "@/components/ui";
import { flattenPlaces } from "@/lib/place-options";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { isAppError } from "@/server/errors";
import { getDefaultPrinter } from "@/server/printing/printers";
import { getIntake } from "@/server/services/intake";
import { findItem } from "@/server/services/items";
import { findPlaceForNewItem, getTree } from "@/server/services/locations";
import { getDefaultMinQty } from "@/server/services/minimum";
import { isVisionEnabled } from "@/server/services/vision";

export const metadata: Metadata = { title: "Add item" };

type Params = Promise<{ id: string }>;
type SearchParams = PageProps<"/add/[id]">["searchParams"];

/** The header and the page body; Back goes to the place the draft was started from, else to /add. */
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
      <PageBody className="lg:max-w-5xl">{body}</PageBody>
    </>
  );
}

async function Draft({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  await connection();
  await requireUserOrRedirect();
  const { id } = await params;
  const { place: placeParam, back: backParam } = await searchParams;
  // From Put away: Back and the end of a save go to the scanner. The barcode lives in the draft.
  const carry = carryFromParams(undefined, backParam);
  const db = getDb();
  let view: Awaited<ReturnType<typeof getIntake>>;
  try {
    view = await getIntake(db, id);
  } catch (error) {
    if (isAppError(error) && error.code === "not_found") {
      return <PageNotFoundScreen insideShell />;
    }
    throw error;
  }
  if (view.status === "done" && view.createdItemId) {
    const item = await findItem(db, view.createdItemId);
    redirect(
      itemPath({ id: view.createdItemId, code: item?.code ?? null }) as Route,
    );
  }
  if (view.status !== "draft") redirect("/add" as Route);

  const [tree, printer, fromPlace, defaultMinQty] = await Promise.all([
    getTree(db),
    getDefaultPrinter(db),
    // Started from a place's page: Back returns there. An unknown or archived place is ignored.
    findPlaceForNewItem(
      db,
      Array.isArray(placeParam) ? placeParam[0] : placeParam,
    ),
    getDefaultMinQty(db),
  ]);
  return (
    <Shell
      back={{
        href: backTarget(
          carry,
          fromPlace?.code ? `/places/${fromPlace.code}` : "/add",
        ),
        to:
          carry.back === "scan"
            ? "Scan"
            : fromPlace?.code
              ? (flattenPlaces(tree).find((p) => p.id === fromPlace.id)?.name ??
                "Add item")
              : "Add item",
      }}
      body={
        <div className="grid grid-cols-1 gap-4 pb-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-x-6">
          <IntakeEditor
            initial={toSnapshot(view)}
            places={flattenPlaces(tree)}
            defaultMinQty={defaultMinQty}
            visionEnabled={isVisionEnabled()}
            printerName={printer?.name ?? null}
            fromPlace={
              fromPlace ? { id: fromPlace.id, code: fromPlace.code } : null
            }
            back={carry.back}
          />
        </div>
      }
    />
  );
}

function DraftSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}

export default function Page({ params, searchParams }: PageProps<"/add/[id]">) {
  return (
    <Suspense
      fallback={
        <Shell
          back={{ href: "/add", to: "Add item" }}
          body={<DraftSkeleton />}
        />
      }
    >
      <Draft params={params} searchParams={searchParams} />
    </Suspense>
  );
}
