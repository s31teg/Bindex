import { PageBody, PageHeader } from "@/components/page-header";
import { Button, EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Places" back={{ href: "/places" }} />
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
