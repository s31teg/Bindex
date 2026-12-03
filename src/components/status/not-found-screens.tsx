import { PageBody, PageHeader } from "@/components/page-header";
import { StatusScreen } from "@/components/status/status-screen";
import { Button, EmptyState } from "@/components/ui";

/**
 * The three screens for "there is no such thing". A page that has begun to
 * stream RETURNS one of them as a value instead of calling `notFound()` (see
 * "A page that has begun to stream does not throw" in docs/architecture.md);
 * the not-found.tsx files of the routes show the same components, so the
 * words live here once.
 */

/** An address that is not a code of this inventory: say so plainly and offer a search. */
export function ItemNotFoundScreen() {
  return (
    <>
      <PageHeader
        title="Inventory"
        back={{ href: "/inventory", to: "Inventory" }}
      />
      <PageBody className="lg:max-w-3xl">
        <EmptyState
          title="No item or place has this code"
          action={
            <Button href="/inventory" variant="secondary">
              Search the inventory
            </Button>
          }
        >
          The label may be from another Bindex, or the item was deleted. Search
          by name, spec or code instead.
        </EmptyState>
      </PageBody>
    </>
  );
}

export function PlaceNotFoundScreen() {
  return (
    <>
      <PageHeader title="Places" back={{ href: "/places", to: "Places" }} />
      <PageBody>
        <EmptyState
          title="No place with that code"
          action={<Button href="/places">All places</Button>}
        >
          The label may be from another Bindex, or the place was deleted.
        </EmptyState>
      </PageBody>
    </>
  );
}

/**
 * An address that is no page of Bindex: the lockup, one sentence, the way back.
 *
 * `insideShell` is for a page of the signed-in shell that returns the screen
 * as a value (a stale link to a draft or a stock check): the shell's own
 * `main` is already around it, so the screen is not a second `main`. The root
 * not-found page shows it without.
 */
export function PageNotFoundScreen({
  insideShell = false,
}: {
  insideShell?: boolean;
}) {
  return (
    <StatusScreen
      nested={insideShell}
      title="Page not found"
      action={
        <Button variant="secondary" href="/inventory">
          Go to Inventory
        </Button>
      }
    >
      There is no page at this address. It may have moved, or the link may be
      mistyped.
    </StatusScreen>
  );
}
