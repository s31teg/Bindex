import { Check } from "lucide-react";
import { LabelledSection } from "@/components/labelled-section";
import { PageBody, PageHeader } from "@/components/page-header";
import { Button, Card, Icon } from "@/components/ui";
import { ChangeList } from "./difference-list";
import { formatWhen, linesText, uncountedText } from "./format";
import type { CheckView } from "./types";

/**
 * A check that is no longer open. Finished: what it changed in stock, and
 * the lines that differed. Abandoned: said plainly, with no change to stock.
 */
export function CheckSummary({
  view,
  now,
}: {
  view: CheckView;
  /** The page's clock. */
  now: Date;
}) {
  const committed = view.status === "committed";
  // After finishing, every line that was not counted is still as it was.
  const uncounted = view.lines.filter(
    (line) => line.countedQty === null,
  ).length;
  const { adjusted, totalAdded, totalRemoved } = view.result;

  return (
    <>
      <PageHeader
        title="Stock check"
        subtitle={view.scopeName}
        back={{ href: "/check", label: "Stock checks" }}
      />
      <PageBody className="lg:max-w-3xl">
        <Card>
          <div className="flex items-center gap-3">
            {committed && <Icon icon={Check} size={24} />}
            <h2 className="type-h2 m-0">
              {committed ? "Stock updated" : "Check abandoned"}
            </h2>
          </div>
          {committed ? (
            <p className="type-body m-0">
              {adjusted === 0
                ? "Nothing changed: every count matched what was in stock."
                : `${linesText(adjusted)} changed${
                    totalAdded > 0 || totalRemoved > 0
                      ? `: ${[
                          totalAdded > 0 ? `+${totalAdded}` : null,
                          totalRemoved > 0 ? `−${totalRemoved}` : null,
                        ]
                          .filter(Boolean)
                          .join(" and ")} in total`
                      : ""
                  }.`}
            </p>
          ) : (
            <p className="type-body m-0">
              No stock changed. The counts for {view.scopeName} were dropped.
            </p>
          )}
          <p className="type-small m-0 text-muted">
            {view.scopePath} · started {formatWhen(view.startedAt, now)}
            {committed && view.committedAt
              ? ` · finished ${formatWhen(view.committedAt, now)}`
              : ""}
          </p>
          {committed && uncounted > 0 && (
            <p className="type-small m-0 text-muted">
              {uncountedText(uncounted)}
            </p>
          )}
        </Card>

        {committed && view.changes.length > 0 && (
          <LabelledSection heading="What changed">
            <ChangeList changes={view.changes} label="What changed" />
          </LabelledSection>
        )}

        <div className="flex flex-wrap gap-2">
          <Button href="/check" variant="primary" size="lg">
            Back to stock checks
          </Button>
          <Button href={`/places/${view.scopeLocationId}`} size="lg">
            Open {view.scopeName}
          </Button>
        </div>
      </PageBody>
    </>
  );
}
