"use client";

import {
  ArrowLeftRight,
  ArrowUpFromLine,
  Box,
  Check,
  Move,
  Plus,
  Trash2,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  addBinGrid,
  arrangeBinsOn,
  removeBinGrid,
  resizeBinGrid,
  setBinHeight,
} from "@/app/(app)/places/bin-actions";
import { ActionBar } from "@/components/action-bar";
import { CompartmentMap } from "@/components/compartment-map";
import { PageBody, PageHeader } from "@/components/page-header";
import {
  BottomSheet,
  Button,
  Card,
  Icon,
  SegmentedControl,
  TextField,
  useToast,
} from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  BIN_GRID_LIMITS,
  type BinChange,
  binMapAxes,
  binPlace,
  freeCells,
  heightText,
  isHalfStep,
  liftFirstText,
  unitsText,
} from "@/lib/bin-grid";
import type { Span } from "@/lib/grid";
import type { PlaceOption } from "@/lib/place-options";
import type { ArrangeResult } from "@/server/services/bins";
import {
  type ArrangeState,
  addedToast,
  afterAxesChange,
  type BinData,
  type BinGridData,
  binSpan,
  cancel,
  changesFor,
  describe,
  fillChanges,
  filledToast,
  fillPlan,
  heightToast,
  holdsText,
  liftedToast,
  movedAwayToast,
  movedToast,
  NOTHING,
  type Planned,
  placedSpans,
  putBackToast,
  removedToast,
  sizedToast,
  startMove,
  startPut,
  startSize,
  swappedToast,
  tap,
  toBinMap,
  undoLine,
} from "./bin-model";
import { binRefusal, gridSizeRefusal, undoBinRefusal } from "./bin-refusals";
import { ChangeSizeSheet, FillSheet } from "./bin-sheets";
import { HeightField } from "./height-field";
import { useKeepAboveToast } from "./keep-above-toast";
import { PlacePicker } from "./place-picker";
import type { RefusalLine } from "./refusals";
import { UndoLine } from "./undo-line";
import { type Failure, useRunner } from "./use-runner";

export type ArrangeBinsProps = {
  grid: BinGridData;
  /** The drawer's own page: where Back goes. */
  placeHref: string;
  /** The archived place (the grid's own or one above it) that stops every change; the page says so on arrival. */
  archivedBy?: { name: string; href: string } | null;
  /** Places a bin can be moved to. */
  moveOptions: readonly PlaceOption[];
};

/** What takes the last change back, kept as "Undo: ..." until the page is left or a newer change replaces it. */
type LastChange = {
  text: string;
  undo:
    | { kind: "arrange"; changes: BinChange[] }
    | { kind: "height"; binId: string; heightUnits: number | null }
    | {
        kind: "resize";
        across: number;
        deep: number;
        at: { cols: "right" | "left"; rows: "front" | "back" };
      };
};

function RefusalView({ line }: { line: RefusalLine | null }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {line && (
        <p
          role="alert"
          className="type-small m-0 flex flex-col items-start gap-1 font-semibold text-danger-text"
        >
          <span>{line.text}</span>
          {line.link && (
            <a
              href={line.link.href}
              className="type-button inline-flex min-h-11 items-center text-accent underline underline-offset-4"
            >
              {line.link.label}
            </a>
          )}
        </p>
      )}
    </div>
  );
}

const LINK_BUTTON =
  "type-button inline-flex min-h-11 items-center self-start border-0 bg-transparent p-0 text-left text-accent underline underline-offset-4 disabled:cursor-not-allowed disabled:text-muted disabled:no-underline";

/** The tap on whichever Escape closes a choice. */
function isEscape(event: React.KeyboardEvent): boolean {
  return event.key === "Escape";
}

/** The size of the grid as the Grid size card reads it. */
function sizeText(units: number): string {
  return unitsText(units);
}

/**
 * Arrange bins: the grid page of a drawer (design/screens.md M20). Two taps on
 * opposite corners of free units choose a rectangle and the primary says what
 * will happen ("Add bin A1-A5"); a tap on a bin chooses that bin, which can then
 * be moved, swapped, resized or lifted out. Every change saves at once and
 * comes with Undo, in its toast and in a line that stays on the page. The
 * height field sits under the strip while free units or a bin are chosen, the
 * header's "Half units" splits every unit of the map while it is on, and the
 * Grid size card changes the grid itself.
 */
export function ArrangeBins({
  grid,
  placeHref,
  archivedBy = null,
  moveOptions,
}: ArrangeBinsProps) {
  const toast = useToast();
  const router = useRouter();
  const [half, setHalf] = useState(false);
  const [state, setState] = useState<ArrangeState>(NOTHING);
  const [height, setHeight] = useState<number | null>(grid.newBinHeight);
  const [last, setLast] = useState<LastChange | null>(null);
  const [fillOpen, setFillOpen] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [awayOpen, setAwayOpen] = useState(false);
  /** The spot tapped on another drawer's map for the bin that moves there, or null (it goes off the grid). */
  const [awaySpot, setAwaySpot] = useState<Span | null>(null);
  const stripRef = useRef<HTMLOutputElement>(null);
  const heightRef = useRef<HTMLDivElement>(null);
  const halfDescription = useId();
  const awayForm = useId();
  const act = useRunner();
  const undo = useRunner();
  const heightRun = useRunner();
  const away = useRunner();
  const resize = useRunner();
  const remove = useRunner();

  const across = grid.cols / 2;
  const deep = grid.rows / 2;
  const [acrossText, setAcrossText] = useState(sizeText(across));
  const [deepText, setDeepText] = useState(sizeText(deep));
  const [sideCols, setSideCols] = useState<"right" | "left">("right");
  const [sideRows, setSideRows] = useState<"front" | "back">("front");
  // After an undo or a refresh the grid has another size: show it.
  useEffect(() => {
    setAcrossText(sizeText(grid.cols / 2));
    setDeepText(sizeText(grid.rows / 2));
  }, [grid.cols, grid.rows]);

  const placed = useMemo(() => placedSpans(grid.bins), [grid.bins]);
  const axes = useMemo(
    () => binMapAxes(grid.rows, grid.cols, placed, half),
    [grid.rows, grid.cols, placed, half],
  );
  const free = useMemo(
    () => freeCells(grid.rows, grid.cols, placed),
    [grid.rows, grid.cols, placed],
  );
  const mapCells = useMemo(
    () => toBinMap(grid.bins, { showHeight: true }),
    [grid.bins],
  );
  const choice = describe(state, grid, {
    freeCellCount: free.length,
    height,
  });
  const chosenBin = state.binId
    ? ([...grid.bins, ...grid.offGrid].find((b) => b.id === state.binId) ??
      null)
    : null;
  const chosenSpans: Span[] = [];
  if (state.mode === "choose" && state.free) chosenSpans.push(state.free);
  if (state.mode !== "put" && chosenBin) {
    const span = binSpan(chosenBin);
    if (span) chosenSpans.push(span);
  }
  if (state.mode === "size" && state.corner) chosenSpans.push(state.corner);

  const busy = act.pending || away.pending;
  const refusal: RefusalLine | null =
    (undo.failure && undoBinRefusal(undo.failure)) ||
    (act.failure && binRefusal(act.failure)) ||
    (heightRun.failure && binRefusal(heightRun.failure)) ||
    (away.failure && binRefusal(away.failure)) ||
    (remove.failure && binRefusal(remove.failure)) ||
    null;

  function clearFailures() {
    act.clear();
    undo.clear();
    heightRun.clear();
    away.clear();
    remove.clear();
  }

  function setChoice(next: ArrangeState) {
    clearFailures();
    setState(next);
  }

  function toggleHalf() {
    const next = !half;
    setHalf(next);
    // A choice of free cells that the map no longer draws goes; a chosen bin stays.
    const nextAxes = binMapAxes(grid.rows, grid.cols, placed, next);
    setState((current) =>
      afterAxesChange(current, nextAxes, grid.rows, grid.cols),
    );
  }

  /** Undoes the last change; the toast's Undo and the line's do the same. */
  function undoLast(entry: LastChange) {
    clearFailures();
    const done = () => {
      setLast(null);
      setState(NOTHING);
      stripRef.current?.focus();
      toast.show({ message: "Undone." });
    };
    const call = entry.undo;
    if (call.kind === "arrange") {
      undo.run(
        () => arrangeBinsOn({ gridId: grid.id, changes: call.changes }),
        done,
      );
    } else if (call.kind === "height") {
      undo.run(
        () =>
          setBinHeight({ binId: call.binId, heightUnits: call.heightUnits }),
        done,
      );
    } else {
      undo.run(
        () =>
          resizeBinGrid({
            placeId: grid.id,
            across: call.across,
            deep: call.deep,
            at: call.at,
          }),
        done,
      );
    }
  }

  function remember(entry: LastChange, message: string) {
    setLast(entry);
    toast.show({
      message,
      action: { label: "Undo", onAction: () => undoLast(entry) },
    });
  }

  /** Runs changes on the grid; `then` gets the answer. */
  function change(changes: BinChange[], then: (answer: ArrangeResult) => void) {
    clearFailures();
    act.run(() => arrangeBinsOn({ gridId: grid.id, changes }), then);
  }

  const reverse = (answer: ArrangeResult): LastChange["undo"] => ({
    kind: "arrange",
    changes: answer.undo,
  });

  function run(planned: Planned) {
    const changes = changesFor(planned, height);
    if (planned.kind === "add") {
      change(changes, (answer) => {
        const bin = answer.bins[0];
        if (!bin) return;
        setState(NOTHING);
        remember(
          {
            text: undoLine("add", { a: bin.name }),
            undo: reverse(answer),
          },
          addedToast(bin.name, bin.place ?? binPlace(planned.rect), height),
        );
      });
    } else if (planned.kind === "move") {
      change(changes, (answer) => {
        setState({ ...NOTHING, binId: planned.bin.id });
        remember(
          {
            text: undoLine("move", { a: planned.bin.name }),
            undo: reverse(answer),
          },
          movedToast(planned.bin.name, binPlace(planned.target)),
        );
      });
    } else if (planned.kind === "swap") {
      change(changes, (answer) => {
        setState({ ...NOTHING, binId: planned.bin.id });
        remember(
          {
            text: undoLine("swap", {
              a: planned.bin.name,
              b: planned.other.name,
            }),
            undo: reverse(answer),
          },
          swappedToast(planned.bin.name, planned.other.name),
        );
      });
    } else if (planned.kind === "size") {
      change(changes, (answer) => {
        setSizeOpen(false);
        setState({ ...NOTHING, binId: planned.bin.id });
        remember(
          {
            text: undoLine("size", { a: planned.bin.name }),
            undo: reverse(answer),
          },
          sizedToast(planned.bin.name, binPlace(planned.target)),
        );
      });
    } else {
      change(changes, (answer) => {
        setState(NOTHING);
        remember(
          {
            text: undoLine("put", { a: planned.bin.name }),
            undo: reverse(answer),
          },
          putBackToast(planned.bin.name, binPlace(planned.target)),
        );
      });
    }
  }

  function primary() {
    const planned = choice.planned;
    if (!planned) return;
    // Empty bins in the way are removed: the sheet says so first.
    if (planned.kind === "size" && planned.removes.length > 0) {
      clearFailures();
      setSizeOpen(true);
      return;
    }
    run(planned);
  }

  function liftOut(bin: BinData) {
    change([{ op: "liftOut", binId: bin.id }], (answer) => {
      setState(NOTHING);
      remember(
        {
          text: undoLine("lift", { a: bin.name }),
          undo: reverse(answer),
        },
        liftedToast(bin.name, grid.name),
      );
    });
  }

  function removeBin(bin: BinData) {
    clearFailures();
    remove.run(
      () =>
        arrangeBinsOn({
          gridId: grid.id,
          changes: [{ op: "remove", binId: bin.id }],
        }),
      (answer: ArrangeResult) =>
        remember(
          {
            text: undoLine("remove", { a: bin.name }),
            undo: reverse(answer),
          },
          removedToast(bin.name),
        ),
    );
  }

  function fill() {
    const changes = fillChanges(grid, height);
    change(changes, (answer) => {
      setFillOpen(false);
      setState(NOTHING);
      remember(
        {
          text: undoLine("fill", { a: "", count: answer.bins.length }),
          undo: reverse(answer),
        },
        filledToast(answer.bins.length, height),
      );
    });
  }

  /** A change in the height field: for new bins it only remembers the height; on a chosen bin it saves at once. */
  function onHeight(next: number | null) {
    if (!chosenBin || state.mode !== "choose") {
      setHeight(next);
      return;
    }
    const bin = chosenBin;
    clearFailures();
    heightRun.run(
      () => setBinHeight({ binId: bin.id, heightUnits: next }),
      (answer) => {
        remember(
          {
            text: undoLine("height", { a: bin.name }),
            undo: {
              kind: "height",
              binId: bin.id,
              heightUnits: answer.previous,
            },
          },
          heightToast(bin.name, answer.bin.heightUnits),
        );
        // The toast sits at the bottom of the screen for ten seconds: keep the
        // field that was just changed, with its new value, in view above it.
        requestAnimationFrame(() =>
          heightRef.current?.scrollIntoView({
            block: "center",
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "auto"
              : "smooth",
          }),
        );
      },
    );
  }

  function moveAway(formData: FormData) {
    if (!chosenBin) return;
    const parentId = String(formData.get("parentId") ?? "");
    if (!parentId) return;
    const bin = chosenBin;
    const target = moveOptions.find((o) => o.id === parentId);
    clearFailures();
    away.run(
      () =>
        arrangeBinsOn({
          gridId: grid.id,
          changes: [
            {
              op: "moveTo",
              binId: bin.id,
              parentId,
              ...(awaySpot ? { rect: awaySpot } : {}),
            },
          ],
        }),
      (answer: ArrangeResult) => {
        setAwayOpen(false);
        setAwaySpot(null);
        setState(NOTHING);
        remember(
          {
            text: undoLine("away", { a: bin.name }),
            undo: reverse(answer),
          },
          movedAwayToast(
            bin.name,
            target?.name ?? "another place",
            awaySpot ? binPlace(awaySpot) : null,
          ),
        );
      },
    );
  }

  const fillInfo = fillPlan(grid, free.length);
  const showHeight = state.mode === "choose" && (state.free || chosenBin);
  // The toast sits at the bottom for up to ten seconds, where the field is on a
  // phone: whenever the field appears, or a toast comes up while it is shown,
  // it goes above the toast.
  useKeepAboveToast(heightRef, Boolean(showHeight));
  const heightShown =
    state.mode === "choose" && chosenBin ? chosenBin.heightUnits : height;
  const heightLabel =
    state.mode === "choose" && chosenBin
      ? `Height of ${chosenBin.name}`
      : "Height of the new bin";

  const halfButton = (
    <>
      <Button
        aria-pressed={half}
        aria-describedby={halfDescription}
        icon={half ? Check : undefined}
        className={cx(half && "border-inverse! bg-inverse! text-on-inverse!")}
        onClick={toggleHalf}
      >
        Half units
      </Button>
      <span id={halfDescription} className="sr-only">
        split the map into half units (half grid)
      </span>
    </>
  );

  // The primary's icon follows what it does.
  const planned = choice.planned;
  const primaryIcon =
    planned?.kind === "swap"
      ? ArrowLeftRight
      : planned?.kind === "add" || !planned
        ? Plus
        : undefined;
  const barState = state.mode;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape clears the choice from anywhere on the page
    <div
      onKeyDown={(event) => {
        if (isEscape(event) && !sizeOpen && !fillOpen && !awayOpen) {
          setChoice(cancel(state));
        }
      }}
    >
      <PageHeader
        title="Arrange bins"
        subtitle={grid.name}
        back={{ href: placeHref, label: grid.name }}
        actions={<div className="flex items-center pr-2">{halfButton}</div>}
        desktopActions={halfButton}
      />
      <PageBody className="lg:gap-6">
        <div className="flex flex-col gap-4 lg:max-w-[720px]">
          <p className="type-small m-0 text-muted">
            Tap a free unit, then the opposite corner, to add a bin. Tap a bin
            to move it, swap it, change its size or lift it out. Every change is
            saved at once and can be undone.
          </p>

          {archivedBy && (
            <RefusalView
              line={{
                text: `${archivedBy.name} is archived. Unarchive it first.`,
                link: {
                  href: archivedBy.href,
                  label: `Open ${archivedBy.name}`,
                },
              }}
            />
          )}

          <CompartmentMap
            rows={grid.rows}
            cols={grid.cols}
            compartments={mapCells}
            axes={axes}
            rowPx={60}
            windowed
            chosen={chosenSpans}
            outline={choice.outline}
            onSelect={(id) =>
              setChoice(
                tap(state, { kind: "bin", binId: id }, grid.bins, grid.offGrid),
              )
            }
            onFree={(span) =>
              setChoice(
                tap(state, { kind: "free", span }, grid.bins, grid.offGrid),
              )
            }
            label={`${grid.name} bins, choosing, back at the top`}
          />

          <output
            ref={stripRef}
            tabIndex={-1}
            aria-live="polite"
            className="type-small sticky bottom-[var(--action-bar-offset,0px)] z-10 box-border block rounded-md bg-inverse px-3 py-3 text-on-inverse lg:static"
          >
            {choice.strip}
          </output>

          {showHeight && (
            <div ref={heightRef} className="scroll-my-24">
              <HeightField
                label={heightLabel}
                value={heightShown}
                onChange={onHeight}
                busy={heightRun.pending}
              />
            </div>
          )}

          {last && (
            <UndoLine
              text={last.text}
              busy={undo.pending}
              onUndo={() => undoLast(last)}
            />
          )}

          <RefusalView line={refusal} />

          {grid.offGrid.length > 0 && (
            <section className="flex flex-col gap-2" aria-labelledby="off-grid">
              <h2 id="off-grid" className="type-caps-label m-0 text-muted">
                Off the grid
              </h2>
              <ul className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0">
                {grid.offGrid.map((bin) => (
                  <li
                    key={bin.id}
                    className="m-0 flex min-h-18 items-center gap-3 px-4 py-3"
                  >
                    <span className="box-border flex size-11 flex-none items-center justify-center rounded-md border border-wall text-ink">
                      <Icon icon={Box} size={20} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="type-body-strong truncate">
                        {bin.name}
                      </span>
                      <span className="type-code text-muted [overflow-wrap:anywhere]">
                        {[bin.size, heightText(bin.heightUnits), holdsText(bin)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <Button
                      onClick={() => setChoice(startPut(bin.id))}
                      aria-pressed={
                        state.mode === "put" && state.binId === bin.id
                      }
                    >
                      Put back
                    </Button>
                    <button
                      type="button"
                      aria-label={`Remove ${bin.name}`}
                      disabled={remove.pending}
                      onClick={() => removeBin(bin)}
                      className="box-border flex size-11 flex-none items-center justify-center rounded-md border border-wall bg-surface text-ink active:bg-surface-2"
                    >
                      <Icon icon={Trash2} size={20} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {state.mode === "move" && chosenBin && (
            <button
              type="button"
              className={LINK_BUTTON}
              onClick={() => {
                clearFailures();
                setAwayOpen(true);
              }}
            >
              Move to another place…
            </button>
          )}

          {state.mode === "choose" && (
            <button
              type="button"
              className={LINK_BUTTON}
              disabled={fillInfo.count === 0}
              onClick={() => {
                clearFailures();
                setFillOpen(true);
              }}
            >
              Fill the free units with 1×1 bins
            </button>
          )}

          <GridSizeCard
            acrossText={acrossText}
            deepText={deepText}
            onAcross={setAcrossText}
            onDeep={setDeepText}
            sideCols={sideCols}
            sideRows={sideRows}
            onSideCols={setSideCols}
            onSideRows={setSideRows}
            resize={resize}
            archived={Boolean(archivedBy)}
            binsOnGrid={grid.bins.length}
            onResize={() => {
              if (archivedBy) return;
              const typedAcross = Number(acrossText);
              const typedDeep = Number(deepText);
              resize.run(
                () =>
                  resizeBinGrid({
                    placeId: grid.id,
                    across: typedAcross,
                    deep: typedDeep,
                    at: { cols: sideCols, rows: sideRows },
                  }),
                (answer) => {
                  setState(NOTHING);
                  const message = `Resized to ${unitsText(typedAcross)} × ${unitsText(typedDeep)}.`;
                  const reverseResize = answer.undo;
                  if (reverseResize && "resizeGrid" in reverseResize) {
                    const back = reverseResize.resizeGrid;
                    remember(
                      {
                        text: `Undo: resized to ${unitsText(typedAcross)} × ${unitsText(typedDeep)}`,
                        undo: {
                          kind: "resize",
                          across: back.cols / 2,
                          deep: back.rows / 2,
                          at: back.at,
                        },
                      },
                      message,
                    );
                  } else {
                    setLast(null);
                    toast.show({ message });
                  }
                },
              );
            }}
            onRemove={() => {
              const size = { across, deep };
              remove.run(
                () => removeBinGrid({ placeId: grid.id }),
                () => {
                  toast.show({
                    message: `Removed the grid of ${grid.name}.`,
                    action: {
                      label: "Undo",
                      onAction: () => {
                        void addBinGrid({
                          placeId: grid.id,
                          across: size.across,
                          deep: size.deep,
                        }).then((result) =>
                          toast.show(
                            result.ok
                              ? { message: "Undone." }
                              : {
                                  kind: "error",
                                  message: result.error.message,
                                },
                          ),
                        );
                      },
                    },
                  });
                  router.replace(placeHref as Route);
                },
              );
            }}
          />

          {/* Fixed to the bottom on a phone; from 1024 px an inline row under the strip. */}
          <ActionBar placement="flow" label="Arrange bins actions">
            {barState === "choose" && chosenBin ? (
              <>
                <Button
                  size="lg"
                  className="px-3!"
                  icon={ArrowUpFromLine}
                  busy={busy}
                  onClick={() => liftOut(chosenBin)}
                >
                  Lift out
                </Button>
                <Button
                  size="lg"
                  className="px-3!"
                  onClick={() => setChoice(startSize(chosenBin.id))}
                >
                  Change size
                </Button>
                <Button
                  size="lg"
                  variant="primary"
                  className="px-3!"
                  icon={Move}
                  onClick={() => setChoice(startMove(chosenBin.id))}
                >
                  Move
                </Button>
              </>
            ) : barState === "choose" ? (
              <>
                <Button
                  size="lg"
                  disabled={!state.free}
                  onClick={() => setChoice(NOTHING)}
                >
                  Clear
                </Button>
                <Button
                  size="lg"
                  variant="primary"
                  icon={Plus}
                  disabled={!planned || Boolean(archivedBy)}
                  busy={busy}
                  busyLabel="Adding…"
                  onClick={primary}
                >
                  {choice.label}
                </Button>
              </>
            ) : (
              <>
                <Button size="lg" onClick={() => setChoice(cancel(state))}>
                  Cancel
                </Button>
                <Button
                  size="lg"
                  variant="primary"
                  icon={primaryIcon}
                  disabled={!planned || Boolean(archivedBy)}
                  busy={busy}
                  busyLabel={barState === "size" ? "Changing…" : "Moving…"}
                  onClick={primary}
                >
                  {choice.label}
                </Button>
              </>
            )}
          </ActionBar>
        </div>
      </PageBody>

      <FillSheet
        open={fillOpen}
        onClose={() => setFillOpen(false)}
        onConfirm={fill}
        busy={act.pending}
        plan={fillInfo}
        height={height}
        onHeight={setHeight}
        error={fillOpen && act.failure ? binRefusal(act.failure).text : null}
      />
      <ChangeSizeSheet
        open={sizeOpen}
        onClose={() => setSizeOpen(false)}
        onConfirm={() => planned && run(planned)}
        busy={act.pending}
        binName={chosenBin?.name ?? ""}
        place={planned?.kind === "size" ? binPlace(planned.target) : ""}
        removes={planned?.kind === "size" ? planned.removes : []}
        error={sizeOpen && act.failure ? binRefusal(act.failure).text : null}
      />
      <BottomSheet
        open={awayOpen}
        onClose={() => {
          setAwayOpen(false);
          setAwaySpot(null);
        }}
        title={`Move ${chosenBin?.name ?? "the bin"} to another place`}
        description="It leaves this grid and goes to the place you choose, onto its grid when it has one. Its code, its label and what it holds stay with it."
        footer={
          <>
            <Button
              size="lg"
              onClick={() => {
                setAwayOpen(false);
                setAwaySpot(null);
              }}
            >
              Cancel
            </Button>
            <Button
              size="lg"
              variant="primary"
              type="submit"
              form={awayForm}
              busy={away.pending}
              busyLabel="Moving…"
            >
              Move bin
            </Button>
          </>
        }
      >
        {awayOpen && (
          <form
            id={awayForm}
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              moveAway(new FormData(event.currentTarget));
            }}
          >
            <PlacePicker
              name="parentId"
              label="Move to"
              places={moveOptions}
              required
              binSpot={
                chosenBin
                  ? {
                      name: chosenBin.name,
                      rowSpan: chosenBin.rowSpan,
                      colSpan: chosenBin.colSpan,
                      value: awaySpot,
                      onChange: setAwaySpot,
                      exceptId: grid.id,
                    }
                  : undefined
              }
            />
            {away.failure && (
              <p
                role="alert"
                className="type-small m-0 font-semibold text-danger-text"
              >
                {binRefusal(away.failure).text}
              </p>
            )}
          </form>
        )}
      </BottomSheet>
    </div>
  );
}

/**
 * The Grid size card: units across and front to back (whole or half), where the
 * change is made, and "Resize grid". "Remove the grid" shows only while no bin
 * is on the grid.
 */
function GridSizeCard({
  acrossText,
  deepText,
  onAcross,
  onDeep,
  sideCols,
  sideRows,
  onSideCols,
  onSideRows,
  resize,
  archived,
  binsOnGrid,
  onResize,
  onRemove,
}: {
  acrossText: string;
  deepText: string;
  onAcross: (text: string) => void;
  onDeep: (text: string) => void;
  sideCols: "right" | "left";
  sideRows: "front" | "back";
  onSideCols: (side: "right" | "left") => void;
  onSideRows: (side: "front" | "back") => void;
  resize: { failure: Failure | null; pending: boolean };
  archived: boolean;
  /** How many bins have a place on the grid: the grid cannot be removed while any has. */
  binsOnGrid: number;
  onResize: () => void;
  onRemove: () => void;
}) {
  const [errors, setErrors] = useState<{ across?: string; deep?: string }>({});
  const removeHelpId = useId();
  function submit() {
    const a = Number(acrossText);
    const d = Number(deepText);
    const next: { across?: string; deep?: string } = {};
    if (
      !acrossText.trim() ||
      !isHalfStep(a) ||
      a < BIN_GRID_LIMITS.minAcross ||
      a > BIN_GRID_LIMITS.maxAcross
    ) {
      next.across = `Type units from ${BIN_GRID_LIMITS.minAcross} to ${BIN_GRID_LIMITS.maxAcross}, whole or half, such as 9.5.`;
    }
    if (
      !deepText.trim() ||
      !isHalfStep(d) ||
      d < BIN_GRID_LIMITS.minDeep ||
      d > BIN_GRID_LIMITS.maxDeep
    ) {
      next.deep = `Type units from ${BIN_GRID_LIMITS.minDeep} to ${BIN_GRID_LIMITS.maxDeep}, whole or half.`;
    }
    setErrors(next);
    if (next.across || next.deep) return;
    onResize();
  }
  return (
    <Card eyebrow="Grid size" headingLevel={2}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Units across"
            inputMode="decimal"
            value={acrossText}
            onChange={(event) => onAcross(event.target.value)}
            help="Whole or half units, such as 9.5."
            error={errors.across}
          />
          <TextField
            label="Units front to back"
            inputMode="decimal"
            value={deepText}
            onChange={(event) => onDeep(event.target.value)}
            help="Whole or half units, such as 9.5."
            error={errors.deep}
          />
        </div>
        <div className="flex flex-col gap-2">
          <p className="type-small-strong m-0">Change at:</p>
          <SegmentedControl
            label="Columns change at"
            value={sideCols}
            onChange={(value) => onSideCols(value as "right" | "left")}
            items={[
              { value: "right", label: "Right" },
              { value: "left", label: "Left" },
            ]}
          />
          <SegmentedControl
            label="Rows change at"
            value={sideRows}
            onChange={(value) => onSideRows(value as "front" | "back")}
            items={[
              { value: "front", label: "Front" },
              { value: "back", label: "Back" },
            ]}
          />
        </div>
        <p className="type-small m-0 text-muted">
          Growing adds free units. Shrinking is refused while a bin sits in a
          line that would go.
        </p>
        {resize.failure && (
          <p
            role="alert"
            className="type-small m-0 flex items-start gap-2 font-semibold text-danger-text"
          >
            {gridSizeRefusal(resize.failure)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            busy={resize.pending}
            busyLabel="Resizing…"
            disabled={archived}
          >
            Resize grid
          </Button>
          <Button
            variant="danger-ghost"
            disabled={archived || binsOnGrid > 0}
            aria-describedby={binsOnGrid > 0 ? removeHelpId : undefined}
            onClick={onRemove}
          >
            Remove the grid
          </Button>
        </div>
        {binsOnGrid > 0 && (
          <p id={removeHelpId} className="type-small m-0 text-muted">
            {liftFirstText(binsOnGrid)}
          </p>
        )}
      </form>
    </Card>
  );
}
