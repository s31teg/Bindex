import { connection } from "next/server";
import { PageBody, PageHeader } from "@/components/page-header";
import { JobRow } from "@/components/printing/job-row";
import { PrinterStateStrip } from "@/components/printing/printer-state-strip";
import { Button, Card, EmptyState } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { JobActions, RetryAll } from "./job-actions";
import { loadLabelsPage } from "./load";
import { LabelsStatusStrip } from "./status-strip";

/** /labels for a signed-in user. Runs under <Suspense>. */
export async function LabelsPage({ before }: { before: number | null }) {
  await connection();
  await requireUserOrRedirect();
  const { waiting, recent, nextCursor, printer } = await loadLabelsPage(
    getDb(),
    { before },
  );

  return (
    <>
      <PageHeader
        title="Labels"
        back={{ href: "/more", to: "More", desktop: false }}
      />
      <PageBody className="lg:gap-6">
        {printer ? (
          <LabelsStatusStrip
            key={printer.id}
            printerId={printer.id}
            name={printer.name}
            size={printer.size}
            initial={printer.state}
          />
        ) : (
          <PrinterStateStrip
            view={{
              kind: "not-set-up",
              title: "Printer not set up",
              lines: [],
              warnings: [],
              checkedAt: null,
              renderedAt: new Date().toISOString(),
            }}
            note="Without one, labels print from the browser."
            action={
              <Button variant="secondary" href="/settings/printer">
                Set up
              </Button>
            }
          />
        )}

        <section className="flex flex-col gap-3">
          <h2 className="type-caps-label text-muted">
            Waiting ({waiting.length})
          </h2>
          {waiting.length === 0 ? (
            <EmptyState title="No labels are waiting" headingLevel={3}>
              A label that fails to send appears here, and stays until you retry
              or cancel it.
            </EmptyState>
          ) : (
            <>
              <p className="type-small m-0 text-muted">
                Nothing here is sent again by itself. Retry sends it now.
              </p>
              {waiting.length > 1 && <RetryAll count={waiting.length} />}
              <Card flush>
                <ul className="m-0 flex list-none flex-col p-0">
                  {waiting.map((job) => (
                    <JobRow
                      key={job.id}
                      job={job}
                      actions={
                        <JobActions
                          jobId={job.id}
                          status={
                            job.status === "pending" ? "pending" : "failed"
                          }
                        />
                      }
                    />
                  ))}
                </ul>
              </Card>
            </>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="type-caps-label text-muted">Recent prints</h2>
          {recent.length === 0 ? (
            <EmptyState title="Nothing printed yet" headingLevel={3}>
              Labels you print from an item or a place appear here.
            </EmptyState>
          ) : (
            <Card flush>
              <ul className="m-0 flex list-none flex-col p-0">
                {recent.map((job) => (
                  <JobRow key={job.id} job={job} />
                ))}
              </ul>
            </Card>
          )}
          {nextCursor !== null && (
            <div>
              <Button variant="secondary" href={`/labels?before=${nextCursor}`}>
                Older prints
              </Button>
            </div>
          )}
        </section>
      </PageBody>
    </>
  );
}
