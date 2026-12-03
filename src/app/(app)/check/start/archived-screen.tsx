import { PageBody, PageHeader } from "@/components/page-header";
import { Button, EmptyState } from "@/components/ui";
import { archivedWords } from "@/lib/archived-words";

/**
 * /check/start for a place that is archived, or inside an archived place: a
 * check is not started (the service refuses it too), and the visitor is told
 * which place is archived, in the words the place's own page uses, with the
 * way to it (where Edit offers Unarchive).
 */
export function ArchivedStartScreen({
  archived,
}: {
  archived: { name: string; href: string };
}) {
  return (
    <>
      <PageHeader
        title="Stock check"
        back={{ href: "/check", to: "Stock checks" }}
      />
      <PageBody className="lg:max-w-3xl">
        <EmptyState
          title="Could not start the check"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button href={archived.href} variant="secondary">
                Open {archived.name}
              </Button>
              <Button href="/check">Back to stock checks</Button>
            </div>
          }
        >
          {archivedWords(archived.name, "count")}
        </EmptyState>
      </PageBody>
    </>
  );
}
