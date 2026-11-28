"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { commitCheckAction } from "@/app/(app)/check/actions";
import { ActionBar } from "@/components/action-bar";
import { LabelledSection } from "@/components/labelled-section";
import {
  Button,
  Card,
  Dialog,
  SegmentedControl,
  useToast,
} from "@/components/ui";
import { AbandonDialog } from "./abandon-dialog";
import { DifferenceList } from "./difference-list";
import { willChangeText } from "./format";
import { reviewOf } from "./logic";
import type { CheckView } from "./types";

const UNCOUNTED = [
  { value: "leave", label: "Leave them" },
  { value: "zero", label: "Treat as zero" },
] as const;

/**
 * The last step: only the differences, how many lines were not counted and what
 * to do with them, then "Finish and update stock" behind a confirmation that
 * says how many lines will change. Nothing touches stock until then.
 */
export function Review({ view }: { view: CheckView }) {
  const router = useRouter();
  const toast = useToast();
  // A toast from the counting screen must not sit over the review.
  // biome-ignore lint/correctness/useExhaustiveDependencies: toast is stable; run once on arrival
  useEffect(() => toast.dismiss(), []);
  const [uncountedChoice, setUncountedChoice] = useState<"leave" | "zero">(
    "leave",
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [abandonOpen, setAbandonOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const zero = uncountedChoice === "zero";
  const review = reviewOf(view.lines, zero);
  const counted = view.lines.length - review.uncounted;
  const countedDifferences = reviewOf(view.lines, false).rows.length;

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      const done = await commitCheckAction({
        checkId: view.id,
        treatUncountedAsZero: zero,
      });
      if (!done.ok) {
        setError(done.error.message);
        return;
      }
      setConfirmOpen(false);
      router.replace(`/check/${view.id}` as Route);
    } catch {
      setError("Could not reach Bindex. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="type-body m-0">
        {counted} of {view.lines.length} lines counted.{" "}
        {countedDifferences === 0
          ? "Every count matches what was expected."
          : `${countedDifferences} ${countedDifferences === 1 ? "differs" : "differ"} from what was expected.`}
      </p>

      {review.rows.length > 0 ? (
        <LabelledSection heading="Differences">
          <DifferenceList
            rows={review.rows}
            hrefFor={(row) => `/check/${view.id}?line=${row.line.key}`}
          />
        </LabelledSection>
      ) : (
        <Card>
          <p className="type-body m-0">No differences to apply.</p>
        </Card>
      )}

      {review.uncounted > 0 && (
        <Card eyebrow="Lines not counted">
          <p className="type-body m-0">
            {review.uncounted === 1
              ? "1 line was not counted."
              : `${review.uncounted} lines were not counted.`}{" "}
            What should finishing do with{" "}
            {review.uncounted === 1 ? "it" : "them"}?
          </p>
          <SegmentedControl
            items={UNCOUNTED}
            value={uncountedChoice}
            label="Lines not counted"
            onChange={(value) => setUncountedChoice(value as "leave" | "zero")}
          />
          <p className="type-small m-0 text-muted">
            {zero
              ? "They are recorded as 0 left: gone from this place."
              : "Their stock stays exactly as it is."}
          </p>
          <Button
            href={`/check/${view.id}`}
            variant="ghost"
            className="self-start"
          >
            Go back and count {review.uncounted === 1 ? "it" : "them"}
          </Button>
        </Card>
      )}

      <div>
        <Button variant="danger-ghost" onClick={() => setAbandonOpen(true)}>
          Abandon check
        </Button>
      </div>

      <ActionBar placement="flow" label="Finish">
        <Button size="lg" href={`/check/${view.id}`}>
          Keep counting
        </Button>
        <Button
          size="lg"
          variant="primary"
          onClick={() => setConfirmOpen(true)}
        >
          {/* Under 360 px the short word fits one line; the dialog that follows says the rest. */}
          <span className="max-[359px]:hidden">Finish and update stock</span>
          <span className="min-[360px]:hidden">Finish</span>
        </Button>
      </ActionBar>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Finish and update stock?"
        description={willChangeText(review.willChange)}
        footer={
          <>
            <Button onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              busy={busy}
              busyLabel="Updating…"
              onClick={finish}
            >
              Finish and update stock
            </Button>
          </>
        }
      >
        {error && (
          <p
            role="alert"
            className="type-small m-0 font-semibold text-danger-text"
          >
            {error}
          </p>
        )}
      </Dialog>
      <AbandonDialog
        open={abandonOpen}
        onClose={() => setAbandonOpen(false)}
        checkId={view.id}
        scopeName={view.scopeName}
      />
    </div>
  );
}
