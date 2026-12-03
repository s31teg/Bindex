import type { Metadata, Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { DraftList } from "@/components/intake/draft-list";
import { addFromPhotoIntro } from "@/components/intake/photo-words";
import {
  backTarget,
  byHandHref,
  carriedBarcodeSentence,
  carryFromParams,
} from "@/components/intake/place-links";
import { formatWhen } from "@/components/intake/snapshot";
import { StartCapture } from "@/components/intake/start-capture";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listOpenIntakes } from "@/server/services/intake";
import { findPlaceForNewItem, getLocation } from "@/server/services/locations";
import { isVisionEnabled } from "@/server/services/vision";

export const metadata: Metadata = { title: "Add item" };

/** The header and the page body; Back goes to the scanner when the screen came from Put away, else to the place it was opened from, else to the list. */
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
      <PageBody className="lg:max-w-xl">{body}</PageBody>
    </>
  );
}

async function Start({
  searchParams,
}: {
  searchParams: PageProps<"/add">["searchParams"];
}) {
  // Per request, before the session check reads the clock.
  await connection();
  await requireUserOrRedirect();
  const {
    place: placeParam,
    barcode: barcodeParam,
    back: backParam,
  } = await searchParams;
  // From Put away's "Add it to Bindex": the packet's barcode, checked, and where Back goes.
  const carry = carryFromParams(barcodeParam, backParam);
  const db = getDb();
  const [drafts, place] = await Promise.all([
    listOpenIntakes(db),
    // /add?place=<code or id>: where the new item will live. An unknown or archived place is ignored.
    findPlaceForNewItem(
      db,
      Array.isArray(placeParam) ? placeParam[0] : placeParam,
    ),
  ]);
  const ref = place ? { id: place.id, code: place.code } : null;
  const now = new Date();
  const body = (
    <>
      <p className="type-body m-0 text-muted">
        {addFromPhotoIntro(isVisionEnabled())}
      </p>
      {place && (
        <p className="type-body m-0">
          <span className="text-muted">The new item will live in </span>
          <span className="type-body-strong">{place.path}</span>
          <span className="text-muted">.</span>
        </p>
      )}
      {carry.barcode && (
        <p className="type-body m-0">{carriedBarcodeSentence(carry.barcode)}</p>
      )}
      <StartCapture place={ref} carry={carry} />
      <DraftList
        drafts={drafts.map((draft) => ({
          id: draft.id,
          name: draft.name,
          photoCount: draft.photoCount,
          thumbUrl: draft.thumbUrl,
          updatedAt: draft.updatedAt.toISOString(),
          when: formatWhen(draft.updatedAt, now),
        }))}
      />
      <p className="type-small m-0">
        <Link
          href={byHandHref(ref, carry) as Route}
          className="-ml-1 inline-flex min-h-11 items-center px-1 text-accent underline underline-offset-4"
        >
          Add by hand instead
        </Link>
      </p>
    </>
  );
  const named = place ? await getLocation(db, place.id) : null;
  const back =
    carry.back === "scan"
      ? { href: backTarget(carry, "/inventory"), to: "Scan" }
      : place?.code && named
        ? { href: `/places/${place.code}`, to: named.name }
        : { href: "/inventory", to: "Inventory" };
  return <Shell back={back} body={body} />;
}

function StartSkeleton() {
  return (
    <>
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-13 w-full" />
    </>
  );
}

export default function Page({ searchParams }: PageProps<"/add">) {
  return (
    <Suspense
      fallback={
        <Shell
          back={{ href: "/inventory", to: "Inventory" }}
          body={<StartSkeleton />}
        />
      }
    >
      <Start searchParams={searchParams} />
    </Suspense>
  );
}
