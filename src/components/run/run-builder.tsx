"use client";

import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  createRunAction,
  loadRunGrid,
} from "@/app/(app)/inventory/run/actions";
import { useToast } from "@/components/ui";
import {
  doneHref,
  parseRunParams,
  proposeNames,
  RUN_STEPS,
  type RunIssue,
  type RunKindId,
  type RunLine,
  type RunStep,
  runHref,
  tickGrid,
  toRunInput,
} from "@/lib/item-run";
import { KIND_LABELS } from "@/lib/part-kind/kinds";
import type { PlaceOption } from "@/lib/place-options";
import type { RunGrid, RunSetup } from "@/server/services/item-runs";
import { RunCheck } from "./run-check";
import { RunHeader } from "./run-header";
import {
  blockingIssue,
  checkLines,
  groupsOf,
  initialRunState,
  NO_ANSWER,
  offeredPlaces,
  placingFor,
  quantityValue,
  resolvePlace,
  runReducer,
  splitControls,
  splitFieldErrors,
} from "./run-model";
import { RunWhat } from "./run-what";
import { RunWhere } from "./run-where";
import { type GridView, RunWhich } from "./run-which";

/** The title of each step's header. */
function titleOf(step: RunStep, kind: RunKindId | null): string {
  switch (step) {
    case "what":
      return "Add a run";
    case "which":
      return kind ? KIND_LABELS[kind] : "Add a run";
    case "where":
      return "Where they go";
    case "check":
      return "Check and add";
  }
}

const stepIndex = (step: RunStep) => RUN_STEPS.indexOf(step);

/** The lines of a run with nothing ticked: one array, so memos that depend on it hold. */
const NO_LINES: RunLine[] = [];

type GridState =
  | { key: string; status: "loading" }
  | { key: string; status: "error" }
  | { key: string; status: "ready"; data: RunGrid };

/**
 * The run: four steps on one address, each step named by `?step=` (6.7). The
 * state of the run lives only while this page is showing. Leaving the page in
 * any way (the done page, Back past step 1, a link) hides it, and the cleanup
 * of the layout effect below starts a new session in its place, so nothing of
 * an old run is there when the page comes back.
 */
export function RunBuilder({ setup }: { setup: RunSetup }) {
  const [epoch, setEpoch] = useState(0);
  // One press, one request: kept here so that the cleanup can release it.
  const pressed = useRef(false);
  useLayoutEffect(
    () => () => {
      pressed.current = false;
      setEpoch((value) => value + 1);
    },
    [],
  );
  return <RunSession key={epoch} setup={setup} pressed={pressed} />;
}

function RunSession({
  setup,
  pressed,
}: {
  setup: RunSetup;
  pressed: { current: boolean };
}) {
  const router = useRouter();
  const toast = useToast();
  const search = useSearchParams();
  const address = useMemo(
    () => parseRunParams(Object.fromEntries(search.entries())),
    [search],
  );
  const [state, dispatch] = useReducer(
    runReducer,
    address.kind,
    initialRunState,
  );
  const [busy, setBusy] = useState(false);
  // A mark on the history entries this session pushes: an entry without it was not pushed here.
  const [token] = useState(() => Math.random().toString(36).slice(2));

  const kind = address.kind ?? state.kind;
  const placeParam = setup.place ? (setup.place.code ?? setup.place.id) : null;

  // --- The grid of the kind and split --------------------------------------------------
  const [grid, setGrid] = useState<GridState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${kind}|${JSON.stringify(state.split ?? null)}|${attempt}`;
  const split = state.split;
  // The place the run was opened for, kept as it was for the life of the page.
  const [entryPlaceId] = useState(() => setup.place?.id ?? null);
  useEffect(() => {
    if (!kind) return;
    let cancelled = false;
    setGrid({ key: requestKey, status: "loading" });
    loadRunGrid({ kind, ...(split ? { split } : {}), placeId: entryPlaceId })
      .then((result) => {
        if (cancelled) return;
        setGrid(
          result.ok
            ? { key: requestKey, status: "ready", data: result.data }
            : { key: requestKey, status: "error" },
        );
      })
      .catch(() => {
        if (!cancelled) setGrid({ key: requestKey, status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [kind, requestKey, entryPlaceId, split]);
  const data =
    grid?.key === requestKey && grid.status === "ready" ? grid.data : null;

  // --- What the ticks make -------------------------------------------------------------
  const derived = useMemo(() => {
    if (!kind || !data) return null;
    const tg = tickGrid(kind, data.split, data.existing, state.added);
    const tickedCells = tg.cells
      .flat()
      .filter((cell) => cell.state === "free" && state.ticked.has(cell.key));
    const proposed = proposeNames(kind, tg.split, tickedCells, data.siblings);
    const names: Record<string, string> = {};
    for (const [group, found] of Object.entries(proposed)) {
      const edit = state.nameEdits[group]?.trim();
      names[group] = edit ? edit : found.name;
    }
    const problems = checkLines(tg, state.ticked, names, state.material);
    return {
      grid: tg,
      proposed,
      groups: groupsOf(tg, state.ticked),
      problems,
      lines: problems.lines,
    };
  }, [kind, data, state.added, state.ticked, state.nameEdits, state.material]);
  const lines = derived?.lines ?? NO_LINES;
  const queue = useMemo(() => lines.map((line) => line.key), [lines]);
  const placing = placingFor(state.placing, queue);

  // --- The step -----------------------------------------------------------------------
  // Step 2 refuses a name or a material that would make a line read as another
  // size. The Forward button must not carry the owner past that refusal.
  const blocked =
    derived !== null &&
    (Object.keys(derived.problems.names).length > 0 ||
      derived.problems.material !== null);
  let step: RunStep = address.step;
  if (
    (step === "where" || step === "check") &&
    (lines.length === 0 || blocked)
  ) {
    step = "which";
  }
  if (step === "which" && !kind) step = "what";

  // A step whose data is not in memory (a reload, an address opened with
  // ?step=, Back from the done page) opens step 2 with nothing ticked, or step
  // 1, and the address says so. Nothing is kept in browser storage.
  useLayoutEffect(() => {
    if (step === address.step) return;
    window.history.replaceState(
      null,
      "",
      runHref({
        place: placeParam,
        kind: address.kind,
        step: address.kind ? "which" : undefined,
      }),
    );
  }, [step, address.step, address.kind, placeParam]);

  const go = useCallback(
    (next: RunStep, forKind: RunKindId | null = kind) => {
      window.history.pushState(
        { bindexRun: token },
        "",
        runHref({
          place: placeParam,
          kind: next === "what" ? null : forKind,
          step: next,
        }),
      );
    },
    [kind, placeParam, token],
  );

  /** One step back: the browser's Back when this session pushed the entry, else the address is replaced. */
  const back = useCallback(() => {
    const current = parseRunParams(
      Object.fromEntries(new URLSearchParams(window.location.search)),
    );
    const marked = window.history.state?.bindexRun === token;
    if (marked) {
      window.history.back();
      return;
    }
    const previous =
      RUN_STEPS[Math.max(0, stepIndex(current.step) - 1)] ?? "what";
    window.history.replaceState(
      null,
      "",
      runHref({
        place: placeParam,
        kind: previous === "what" ? null : current.kind,
        step: previous,
      }),
    );
  }, [placeParam, token]);

  // --- The place ------------------------------------------------------------------------
  const suggested = data?.suggestedPlaceId ?? null;
  const placeId =
    state.placeId !== undefined
      ? state.placeId
      : (entryPlaceId ?? suggested ?? null);
  // The choices are the places the page loaded with, less the ones the server
  // refused as archived: the run knows that from the server's answer and does
  // not read its places again. A place archived meanwhile that the run did not
  // try is found out the same way, when the server refuses it.
  const refusedIds = state.refusedPlaces;
  const places = useMemo(
    () => offeredPlaces(setup.places, refusedIds),
    [setup.places, refusedIds],
  );
  // Every place seen, by id: a refused place leaves `places`, and on step 4 the
  // run keeps it as it was.
  const knownPlaces = useRef(new Map<string, PlaceOption>());
  for (const option of setup.places) knownPlaces.current.set(option.id, option);
  const resolved = resolvePlace(placeId, places, knownPlaces.current);
  const placeGone = resolved.stale;
  // On step 4 the run keeps such a place as it was (its lines marked, Add held).
  // Off step 4 it is let go at once, in the same render: "Choose again" and Back
  // land on step 3 with the choices, no map of it and nothing placed.
  const place = placeGone && step !== "check" ? null : resolved.place;
  const refusedPlace = blockingIssue(state.issues) !== null;

  // The state follows: what was placed in it is let go, and the owner picks a
  // place (or "No place yet") before Add can be pressed again.
  useEffect(() => {
    if (placeGone && step !== "check") {
      dispatch({ type: "place", placeId: null, queue });
    }
  }, [placeGone, step, queue]);

  // --- Add ------------------------------------------------------------------------------
  async function add() {
    if (blocked || refusedPlace || pressed.current) return;
    pressed.current = true;
    setBusy(true);
    const quantities = Object.fromEntries(
      lines.map((line) => [
        line.key,
        quantityValue(state.quantities[line.key]),
      ]),
    );
    const input = toRunInput(
      lines,
      placing,
      quantities,
      place ? { id: place.id, isBox: place.gridKind !== null } : null,
    );
    try {
      const result = await createRunAction(input);
      if (result.ok) {
        const placedAny =
          place !== null &&
          (place.gridKind === null || Object.keys(placing.placed).length > 0);
        router.replace(
          doneHref({
            added: result.data.added,
            had: result.data.had,
            place: placedAny && place ? (place.code ?? place.id) : null,
            retry: state.retried,
          }) as Route,
        );
        return;
      }
      pressed.current = false;
      setBusy(false);
      const { byIndex, other } = splitFieldErrors(result.error.fields);
      const issues = Array.isArray(result.error.details?.lines)
        ? (result.error.details.lines as RunIssue[])
        : [];
      // A box that was archived meanwhile must leave the choice of places. The
      // run remembers it from this answer; the page does not read its places
      // again (that read would race the owner's next move).
      const archived = issues.some((issue) => issue.code === "archived");
      dispatch({
        type: "refused",
        archivedPlaceId: archived ? (place?.id ?? null) : null,
        issues: issues.flatMap((issue) => {
          const line = lines[issue.index];
          return line ? [{ key: line.key, issue }] : [];
        }),
        fieldErrors: Object.fromEntries(
          Object.entries(byIndex).flatMap(([index, message]) => {
            const line = lines[Number(index)];
            return line ? [[line.key, message]] : [];
          }),
        ),
        note:
          issues.length === 0 && Object.keys(byIndex).length === 0
            ? (other[0] ?? result.error.message)
            : null,
      });
    } catch {
      pressed.current = false;
      setBusy(false);
      dispatch({ type: "retried" });
      toast.show({ message: NO_ANSWER, kind: "error" });
    }
  }

  // --- The screen -----------------------------------------------------------------------
  const gridView: GridView = !kind
    ? { status: "loading" }
    : grid?.key === requestKey && grid.status === "error"
      ? { status: "error" }
      : derived
        ? {
            status: "ready",
            grid: derived.grid,
            proposed: derived.proposed,
            groups: derived.groups,
            problems: derived.problems,
            lines: derived.lines,
          }
        : { status: "loading" };

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col lg:pt-2">
      <RunHeader
        title={titleOf(step, kind)}
        step={stepIndex(step) + 1}
        backHref={step === "what" ? setup.backHref : undefined}
        backTo={setup.place?.name ?? "Inventory"}
        onBack={back}
      />
      <div className="flex flex-col gap-4 px-4 pt-2 md:px-6">
        {step === "what" && (
          <RunWhat
            placeName={setup.place?.name ?? null}
            onChoose={(chosen) => {
              dispatch({ type: "kind", kind: chosen });
              go("which", chosen);
            }}
          />
        )}
        {step === "which" && kind && (
          <RunWhich
            kind={kind}
            controls={
              data
                ? splitControls(kind, data.split, data.ownSplits.threads)
                : []
            }
            gridView={gridView}
            state={state}
            dispatch={dispatch}
            onRetry={() => setAttempt((value) => value + 1)}
            onBack={back}
            onNext={() => go("where")}
            onCheck={() => go("check")}
          />
        )}
        {step === "where" && (
          <RunWhere
            lines={lines}
            places={places}
            place={place}
            placing={placing}
            dispatch={dispatch}
            onBack={back}
            onCheck={() => go("check")}
          />
        )}
        {step === "check" && (
          <RunCheck
            lines={lines}
            state={state}
            placing={placing}
            place={place}
            busy={busy}
            addBlocked={refusedPlace}
            dispatch={dispatch}
            onAdd={add}
            onBack={back}
            onChooseAgain={(key) => {
              dispatch({
                type: "placing",
                action: { type: "release", key },
                queue,
              });
              dispatch({ type: "fixed", key });
              back();
            }}
          />
        )}
      </div>
    </div>
  );
}
