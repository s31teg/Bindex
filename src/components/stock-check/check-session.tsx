"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  clearCountAction,
  countLineAction,
  markMatchesAction,
} from "@/app/(app)/check/actions";
import { ActionBar } from "@/components/action-bar";
import { BackLink } from "@/components/back/back-link";
import { PartPicture } from "@/components/part-picture";
import { PhotoFrame } from "@/components/photo-frame";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  InverseBar,
  Progress,
  QuantityStepper,
  useToast,
} from "@/components/ui";
import { AbandonDialog } from "./abandon-dialog";
import { CheckMap } from "./check-map";
import { linesText } from "./format";
import { FoundItemSheet } from "./found-item";
import {
  describeDifference,
  expectedNow,
  isCounted,
  lineForCell,
  nextUncounted,
} from "./logic";
import type { CheckLineView, CheckView } from "./types";

/** What the card starts counting from: the count already taken, else what is in stock now. */
function startingCount(line: CheckLineView | null | undefined): number {
  return line ? (line.countedQty ?? expectedNow(line)) : 0;
}

export type CheckSessionProps = {
  view: CheckView;
  /** The line that opens first (from ?line= or ?place=, else the first still to count). */
  initialKey: string | null;
};

/**
 * Counting a place, one line at a time. Every count is written to the server
 * the moment it is saved (and only then does the screen move on), so the phone
 * can be put down and the check resumed later, on another device too. The page
 * is a full-screen task on a phone: it covers the tab bar, and leaving (the
 * close button) never loses a count.
 */
export function CheckSession({ view, initialKey }: CheckSessionProps) {
  const router = useRouter();
  const toast = useToast();
  const lines = view.lines;
  const [currentKey, setCurrentKey] = useState<string | null>(
    initialKey ?? lines[0]?.key ?? null,
  );
  const current = lines.find((line) => line.key === currentKey) ?? null;
  const [draft, setDraft] = useState(() => startingCount(current));
  const [busy, setBusy] = useState<"save" | "matches" | "clear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [foundOpen, setFoundOpen] = useState(false);
  const [abandonOpen, setAbandonOpen] = useState(false);

  const counted = lines.filter(isCounted).length;
  // The lines the review lists: a counted line whose Finish writes a movement.
  const differences = lines.filter(
    (line) => line.commitQty !== null && line.commitQty !== line.currentQty,
  ).length;
  const box = current ? view.boxOfCell[current.locationId] : undefined;
  const boxView = view.boxes.find((b) => b.id === box) ?? null;
  const reviewHref = `/check/${view.id}/review`;

  function show(line: CheckLineView) {
    setCurrentKey(line.key);
    setDraft(startingCount(line));
    setError(null);
    window.scrollTo({ top: 0 });
  }

  /** After a save: on to the next line still to count, or the review when none is left. */
  function advance(from: CheckLineView) {
    const next = nextUncounted(lines, from.key, [from.key]);
    if (next) show(next);
    else router.push(reviewHref as Route);
  }

  async function run(
    kind: "save" | "matches" | "clear",
    send: (line: CheckLineView) => ReturnType<typeof countLineAction>,
  ) {
    if (!current || busy) return;
    setBusy(kind);
    setError(null);
    try {
      const done = await send(current);
      if (!done.ok) {
        setError(done.error.message);
        return;
      }
      if (kind === "clear") setDraft(expectedNow(current));
      else advance(current);
    } catch {
      setError("Could not save. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const ref = (line: CheckLineView) => ({
    checkId: view.id,
    itemId: line.itemId,
    locationId: line.locationId,
  });

  const save = () =>
    run("save", (line) => countLineAction({ ...ref(line), countedQty: draft }));
  // "Matches" means what the system believes right now. When stock has moved since
  // the check began that is not the snapshot, so the number is counted as it stands.
  const matches = () =>
    run("matches", (line) =>
      line.currentQty === line.expectedQty
        ? markMatchesAction(ref(line))
        : countLineAction({ ...ref(line), countedQty: line.currentQty }),
    );
  const clear = () => run("clear", (line) => clearCountAction(ref(line)));

  function skip() {
    if (!current) return;
    const next = nextUncounted(lines, current.key);
    if (next && next.key !== current.key) {
      show(next);
      return;
    }
    // Nothing else is left to count: step through the lines in order instead.
    const index = lines.findIndex((line) => line.key === current.key);
    const following = lines[(index + 1) % lines.length];
    if (following && following.key !== current.key) show(following);
    else router.push(reviewHref as Route);
  }

  const difference = current && describeDifference(draft, expectedNow(current));
  const foundPlace = current
    ? { id: current.locationId, label: current.place }
    : { id: view.scopeLocationId, label: view.scopeName };

  return (
    <div className="bg-bg text-ink">
      <header className="flex min-h-14 items-center gap-1 px-1 pt-[env(safe-area-inset-top)] md:px-3 lg:px-6 lg:pt-6 min-[90rem]:px-8">
        <BackLink
          variant="close"
          href="/check"
          to="Stock checks"
          label="Close stock check; counts are kept"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="type-h3 lg:type-h1 m-0 truncate">Stock check</h1>
          <p className="type-caption lg:type-small m-0 truncate text-muted">
            {view.scopeName}
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-4 px-4 pb-4 md:px-6 lg:grid lg:max-w-5xl lg:grid-cols-2 lg:items-start lg:gap-6 min-[90rem]:px-8">
        <div className="flex flex-col gap-4">
          <Progress
            value={counted}
            max={lines.length}
            done={lines.map(isCounted)}
            current={current ? lines.indexOf(current) : null}
            label="Stock check progress"
            title="Progress"
          />
          {current ? (
            <Card flush as="section" className="gap-0">
              <InverseBar
                className="rounded-b-none"
                meta={`${lines.indexOf(current) + 1} of ${lines.length}`}
              >
                {current.place}
              </InverseBar>
              <div className="flex flex-col gap-4 p-4">
                <div className="flex items-start gap-3">
                  <PartPicture
                    name={current.itemName}
                    spec={current.itemSpec}
                    material={current.itemMaterial}
                    kind={current.itemKind}
                    pictureChoice={current.itemPictureChoice}
                    slot={{ width: 48, height: 48 }}
                    shownAs={{ width: 48, height: 48 }}
                    loading="eager"
                    fallback={
                      <PhotoFrame
                        src={current.photoSrc}
                        alt=""
                        size={48}
                        className="flex-none"
                      />
                    }
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <h2 className="type-h3 m-0">{current.itemName}</h2>
                    {current.itemSpec && (
                      <p className="type-spec m-0 text-muted">
                        {current.itemSpec}
                      </p>
                    )}
                    {isCounted(current) && (
                      <span>
                        <Chip kind="counted" />
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-4">
                  <div className="flex flex-col gap-1">
                    <p className="type-caps-label m-0 text-muted">Expected</p>
                    <p className="type-qty-xl m-0">{current.expectedQty}</p>
                    {current.currentQty !== current.expectedQty && (
                      <p className="type-small m-0 whitespace-nowrap text-muted">
                        <span aria-hidden="true">· </span>now{" "}
                        <strong className="text-ink">
                          {current.currentQty}
                        </strong>
                      </p>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="type-caps-label m-0 text-muted">Counted</p>
                    <QuantityStepper
                      label={`Counted ${current.itemName}`}
                      value={draft}
                      onChange={setDraft}
                      disabled={busy !== null}
                    />
                  </div>
                </div>
                <output className="type-body m-0 flex items-baseline gap-2">
                  {difference?.kind !== "match" && (
                    <span className="type-code font-bold">
                      {difference?.signed}
                    </span>
                  )}
                  <span>{difference?.text}</span>
                </output>
                {error && (
                  <p
                    role="alert"
                    className="type-small m-0 font-semibold text-danger-text"
                  >
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => setFoundOpen(true)}>
                    Found something else here
                  </Button>
                  {isCounted(current) && (
                    <Button
                      variant="ghost"
                      onClick={clear}
                      busy={busy === "clear"}
                      busyLabel="Clearing…"
                    >
                      Clear count
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ) : (
            <EmptyState
              title="Nothing is stored here yet"
              action={
                <Button onClick={() => setFoundOpen(true)}>
                  Found something here
                </Button>
              }
            >
              Add what you find and it will be counted. Or abandon this check.
            </EmptyState>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {boxView && (
            <CheckMap
              box={boxView}
              lines={lines}
              currentId={current?.locationId ?? null}
              onSelect={(id) => {
                const line = lineForCell(lines, id);
                if (line) show(line);
              }}
            />
          )}
          <p className="type-body m-0">
            <Link
              href={reviewHref as Route}
              className="inline-flex min-h-11 items-center text-accent underline underline-offset-[3px]"
            >
              {differences > 0
                ? `Review ${differences} ${differences === 1 ? "difference" : "differences"}`
                : "Review and finish"}
            </Link>
          </p>
          <p className="type-small m-0 text-muted">
            {lines.length - counted === 0
              ? "Every line is counted."
              : `${linesText(lines.length - counted)} left to count.`}{" "}
            Counts are saved as you go, so you can leave and come back.
          </p>
          <div>
            <Button variant="danger-ghost" onClick={() => setAbandonOpen(true)}>
              Abandon check
            </Button>
          </div>
        </div>
      </div>

      {current && (
        <ActionBar
          placement="flow"
          label="Count actions"
          className="lg:mx-6 lg:w-auto lg:max-w-5xl lg:rounded-md lg:border"
        >
          <Button size="lg" variant="ghost" onClick={skip} held={busy !== null}>
            Skip
          </Button>
          <Button
            size="lg"
            onClick={matches}
            aria-label={
              current && current.currentQty !== current.expectedQty
                ? `Matches the ${current.currentQty} in stock now`
                : undefined
            }
            busy={busy === "matches"}
            busyLabel="Saving…"
            held={busy !== null}
          >
            Matches
          </Button>
          <Button
            size="lg"
            variant="primary"
            onClick={save}
            busy={busy === "save"}
            busyLabel="Saving…"
            held={busy !== null}
          >
            <span className="max-[359px]:hidden">Save count</span>
            <span className="min-[360px]:hidden">Save</span>
          </Button>
        </ActionBar>
      )}

      <FoundItemSheet
        open={foundOpen}
        onClose={() => setFoundOpen(false)}
        checkId={view.id}
        locationId={foundPlace.id}
        place={foundPlace.label}
        onAdded={(name, quantity) => {
          setFoundOpen(false);
          toast.show({
            message: `Counted ${quantity} ${name} in ${foundPlace.label}.`,
          });
        }}
      />
      <AbandonDialog
        open={abandonOpen}
        onClose={() => setAbandonOpen(false)}
        checkId={view.id}
        scopeName={view.scopeName}
      />
    </div>
  );
}
