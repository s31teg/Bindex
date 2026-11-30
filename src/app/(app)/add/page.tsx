import type { Metadata, Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DraftList } from "@/components/intake/draft-list";
import { addFromPhotoIntro } from "@/components/intake/photo-words";
import { byHandHref } from "@/components/intake/place-links";
import { formatWhen } from "@/components/intake/snapshot";
import { StartCapture } from "@/components/intake/start-capture";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listOpenIntakes } from "@/server/services/intake";
import { findPlaceForNewItem } from "@/server/services/locations";
import { isVisionEnabled } from "@/server/services/vision";

export const metadata: Metadata = { title: "Add item" };

async function Start({
  searchParams,
}: {
  searchParams: PageProps<"/add">["searchParams"];
}) {
  // Per request, before the session check reads the clock.
  await connection();
  await requireUserOrRedirect();
  const { place: placeParam } = await searchParams;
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
  return (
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
      <StartCapture place={ref} />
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
          href={byHandHref(ref) as Route}
          className="-ml-1 inline-flex min-h-11 items-center px-1 text-accent underline underline-offset-4"
        >
          Add by hand instead
        </Link>
      </p>
    </>
  );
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
    <>
      <PageHeader title="Add item" back={{ href: "/inventory" }} />
      <PageBody className="lg:max-w-xl">
        <Suspense fallback={<StartSkeleton />}>
          <Start searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </>
  );
}
