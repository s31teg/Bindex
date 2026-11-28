import { PageBody, PageHeader } from "@/components/page-header";
import { Button, EmptyState } from "@/components/ui";

/** An address that is not a code of this inventory: say so plainly and offer a search. */
export default function NotFound() {
  return (
    <>
      <PageHeader title="Inventory" back={{ href: "/inventory" }} />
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
