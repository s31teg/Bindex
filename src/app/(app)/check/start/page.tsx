import type { Metadata, Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { placeHref } from "@/components/places/model";
import { Button, EmptyState, Skeleton } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { mustConfirmStart } from "@/server/auth/sign-in";
import { getDb } from "@/server/db/client";
import { ConflictError, isAppError } from "@/server/errors";
import { ancestorsOf, getLocation } from "@/server/services/locations";
import { startCheck } from "@/server/services/stock-checks";
import { confirmStartCheckAction } from "../actions";
import { overlapWording } from "../overlap";
import { ArchivedStartScreen } from "./archived-screen";

export const metadata: Metadata = { title: "Start a stock check" };

/**
 * /check/start?place=<code or id>: starts a check for that place, or resumes
 * the one already open for it, and goes to it. It is only ever reached by a
 * person following a link, and does its work after the sign-in check, so a
 * prefetch of the link (which renders the static shell only) starts nothing.
 */
export default function Page({ searchParams }: PageProps<"/check/start">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader
            title="Stock check"
            back={{ href: "/check", to: "Stock checks" }}
          />
          <PageBody>
            <Skeleton className="h-24 w-full" />
          </PageBody>
        </>
      }
    >
      <Starter searchParams={searchParams} />
    </Suspense>
  );
}

function Problem({ children }: { children: string }) {
  return (
    <>
      <PageHeader
        title="Stock check"
        back={{ href: "/check", to: "Stock checks" }}
      />
      <PageBody className="lg:max-w-3xl">
        <EmptyState
          title="Could not start the check"
          action={<Button href="/check">Back to stock checks</Button>}
        >
          {children}
        </EmptyState>
      </PageBody>
    </>
  );
}

/**
 * While sign-in is off (or mismatched or unreadable) a link from outside
 * Bindex must not start a check by being opened: any browser that can get a
 * session holds one, so a forged link would. The button posts a server action,
 * which Next checks the Origin of.
 */
function ConfirmStart({ placeId, path }: { placeId: string; path: string }) {
  return (
    <>
      <PageHeader
        title="Stock check"
        back={{ href: "/check", to: "Stock checks" }}
      />
      <PageBody className="lg:max-w-3xl">
        <EmptyState
          title="Start a stock check?"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <form action={confirmStartCheckAction}>
                <input type="hidden" name="place" value={placeId} />
                <Button type="submit" variant="primary">
                  Start the check
                </Button>
              </form>
              <Button href="/check">Back to stock checks</Button>
            </div>
          }
        >
          This link was opened from outside Bindex. Start counting this place?
          <span className="type-small mt-2 block break-words">{path}</span>
        </EmptyState>
      </PageBody>
    </>
  );
}

function Overlap({
  requestedPath,
  openPath,
  openCheckId,
}: {
  requestedPath: string;
  openPath: string;
  openCheckId: string;
}) {
  const words = overlapWording(requestedPath, openPath);
  return (
    <>
      <PageHeader
        title="Stock check"
        back={{ href: "/check", to: "Stock checks" }}
      />
      <PageBody className="lg:max-w-3xl">
        <EmptyState
          title={words.title}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button href={`/check/${openCheckId}` as Route}>
                {words.openLabel}
              </Button>
              <Button href="/check">Back to stock checks</Button>
            </div>
          }
        >
          {words.text}
          <span className="type-small mt-2 block break-words">
            {requestedPath}
          </span>
          <span className="type-small block break-words">{openPath}</span>
        </EmptyState>
      </PageBody>
    </>
  );
}

async function Starter({
  searchParams,
}: {
  searchParams: PageProps<"/check/start">["searchParams"];
}) {
  await connection();
  const user = await requireUserOrRedirect();
  const { place } = await searchParams;
  const wanted = Array.isArray(place) ? place[0] : place;
  if (!wanted) return <Problem>Choose a place to count first.</Problem>;

  const db = getDb();
  const found = await getLocation(db, wanted);
  if (!found) return <Problem>That place was not found.</Problem>;
  // Before the confirm page, which would offer to start it: an archived place,
  // or a place inside one, is not counted. The service refuses it as well.
  const archived = (await ancestorsOf(db, found.id)).find((n) => n.archived);
  if (archived) {
    const place =
      archived.id === found.id ? found : await getLocation(db, archived.id);
    return (
      <ArchivedStartScreen
        archived={{
          name: archived.name,
          href: placeHref(place ?? { code: null, id: archived.id }),
        }}
      />
    );
  }
  if (await mustConfirmStart(db, await headers())) {
    return <ConfirmStart placeId={found.id} path={found.pathText} />;
  }

  let checkId: string;
  try {
    const started = await startCheck(
      db,
      { scopeLocationId: found.id },
      `user:${user.id}`,
    );
    checkId = started.id;
  } catch (error) {
    const details =
      error instanceof ConflictError
        ? (error.details as
            | { checkId?: string; scopeLocationId?: string }
            | undefined)
        : undefined;
    const open = details?.checkId;
    if (!open) {
      return (
        <Problem>
          {isAppError(error)
            ? error.message
            : "Something went wrong. Try again."}
        </Problem>
      );
    }
    // Open for this very place: carry on with that one.
    if (details?.scopeLocationId !== found.id) {
      // Open for a place that contains this one or sits inside it: say so.
      const other = details?.scopeLocationId
        ? await getLocation(db, details.scopeLocationId)
        : null;
      return other ? (
        <Overlap
          requestedPath={found.pathText}
          openPath={other.pathText}
          openCheckId={open}
        />
      ) : (
        <Problem>{(error as Error).message}</Problem>
      );
    }
    checkId = open;
  }
  redirect(`/check/${checkId}` as Route);
}
