import { RetryableError } from "@/components/intake/retry";
import type { LooseNote } from "@/lib/loose";
import type { ReadFailure, Transient, UploadFailure } from "./loose-model";
import {
  READ_FAILED_FALLBACK,
  UPLOAD_NETWORK,
  uploadDuplicate,
  uploadRefused,
} from "./loose-words";

/**
 * What the Loose contents card does in the browser besides drawing: sending a
 * chosen photo to the server and, when the owner presses "Read the photo",
 * asking the server to read it. Written without React so it can be driven in a
 * test with a fake `fetch` and a fake upload.
 *
 * Nothing in here starts a reading by itself. `read()` is the only place that
 * names the read route, and the card calls it from the onClick of one button
 * ("Read the photo", or "Read again" after a failure); the constructor, the
 * upload, a refresh and every subscription never reach it.
 */

/** The answer of `GET` and `POST …/loose-contents/read`: the place's contents as the server writes them. */
export type ReadAnswer = {
  locationId: string;
  lines: string[];
  rev: number;
  suggestion: {
    names: string[];
    note: LooseNote | null;
    photoId: string;
    at: string;
  } | null;
};

export type LooseControllerDeps = {
  /** The place's id, which the photo route takes. */
  placeId: string;
  /** What the read route's address names: the short code, or the id when there is none. */
  placeRef: string;
  placeName: string;
  /** Shrinks the chosen file in the browser (`reduceImage`). */
  reduce: (file: File) => Promise<File>;
  upload: (options: {
    file: File;
    locationId: string;
    onProgress: (fraction: number) => void;
    onRetry: () => void;
  }) => Promise<unknown>;
  fetch: typeof fetch;
  /**
   * A small picture of the chosen file to show while it uploads, as a `data:`
   * address (the page's content security policy allows no `blob:` image), or
   * null when the browser cannot make one.
   */
  makePreview: (file: Blob) => Promise<string | null>;
  /** The photo is stored: the card says so and refreshes the page's data. */
  onUploaded: (info: { replaced: boolean }) => void;
  /** A reading came back: the card opens the checklist with it. */
  onRead: (answer: ReadAnswer) => void;
  /** Anthropic said the key's account has no credit: the card refreshes so the server's `vision` says so. */
  onCredit: () => void;
  /**
   * The answer of a reading never arrived (the connection dropped, or the
   * reply was not readable) although the server may have read the photo all the
   * same: the card refreshes the page's data to see what the server holds.
   */
  onLost: () => void;
  /** How long the picture of a finished upload stays up while the page's data comes. */
  settleMs?: number;
};

const IDLE: Transient = { kind: "idle" };

type Details = Record<string, unknown> | undefined;

/** What the server's error body says: the message and its details. */
function errorOf(body: unknown): { message: string | null; details: Details } {
  const error = (body as { error?: { message?: unknown; details?: unknown } })
    ?.error;
  const message =
    typeof error?.message === "string" && error.message !== ""
      ? error.message
      : null;
  const details =
    error?.details &&
    typeof error.details === "object" &&
    !Array.isArray(error.details)
      ? (error.details as Record<string, unknown>)
      : undefined;
  return { message, details };
}

/** How an upload failure is worded and whether trying again can help. */
export function uploadFailureOf(
  error: unknown,
  placeName: string,
): UploadFailure {
  if (error instanceof RetryableError) {
    if (error.retryable) {
      return { message: UPLOAD_NETWORK, retryable: true, duplicate: false };
    }
    const holder = error.details?.locationId;
    if (typeof holder === "string" && holder !== "") {
      return {
        message: uploadDuplicate(placeName),
        retryable: false,
        duplicate: true,
      };
    }
    return {
      message: uploadRefused(error.message),
      retryable: false,
      duplicate: false,
    };
  }
  return { message: UPLOAD_NETWORK, retryable: true, duplicate: false };
}

export function createLooseController(deps: LooseControllerDeps) {
  let state: Transient = IDLE;
  const listeners = new Set<() => void>();
  let chosen: { file: File; replaced: boolean } | null = null;
  let preview: string | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;
  /** Counts the pictures asked for, so a late one for a photo that is gone is ignored. */
  let pictures = 0;

  const set = (next: Transient) => {
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const dropPreview = () => {
    preview = null;
    pictures += 1;
    if (settle !== null) clearTimeout(settle);
    settle = null;
  };

  const busy = () => state.kind === "uploading" || state.kind === "reading";

  /** Asks for the small picture; it joins the state when it is ready, if the upload is still on its way. */
  function showPicture(file: File) {
    pictures += 1;
    const mine = pictures;
    void deps
      .makePreview(file)
      .catch(() => null)
      .then((picture) => {
        if (mine !== pictures || picture === null) return;
        preview = picture;
        if (state.kind === "uploading") set({ ...state, preview });
      });
  }

  async function send(file: File, replaced: boolean) {
    showPicture(file);
    set({ kind: "uploading", stage: "preparing", fraction: 0, preview });
    let prepared = file;
    try {
      prepared = await deps.reduce(file);
    } catch {
      // The original is sent as it is: a large upload is better than none.
    }
    set({ kind: "uploading", stage: "uploading", fraction: 0, preview });
    try {
      await deps.upload({
        file: prepared,
        locationId: deps.placeId,
        onProgress: (fraction) =>
          set({ kind: "uploading", stage: "uploading", fraction, preview }),
        onRetry: () =>
          set({ kind: "uploading", stage: "retrying", fraction: 0, preview }),
      });
    } catch (error) {
      dropPreview();
      set({
        kind: "upload-failed",
        failure: uploadFailureOf(error, deps.placeName),
      });
      return;
    }
    // The picture stays up until the page's data brings the stored photo (or a moment passes).
    set({ kind: "uploading", stage: "uploading", fraction: 1, preview });
    settle = setTimeout(() => controller.finish(), deps.settleMs ?? 6000);
    deps.onUploaded({ replaced });
  }

  /** No answer came back: say so, and look at what the server holds, which may already be the suggestion. */
  function lost() {
    set({
      kind: "read-failed",
      failure: {
        message: READ_FAILED_FALLBACK,
        credit: false,
        refusal: false,
      },
    });
    deps.onLost();
  }

  async function ask() {
    set({ kind: "reading" });
    let response: Response;
    try {
      response = await deps.fetch(
        `/api/v1/locations/${encodeURIComponent(deps.placeRef)}/loose-contents/read`,
        { method: "POST", headers: { accept: "application/json" } },
      );
    } catch {
      lost();
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    // A reply that is not a JSON object (a proxy's page, a cut connection) is no answer.
    if (body === null || typeof body !== "object") {
      lost();
      return;
    }
    if (response.ok) {
      set(IDLE);
      deps.onRead(body as ReadAnswer);
      return;
    }
    const { message, details } = errorOf(body);
    if (response.status === 409 && details?.reason === "reading") {
      set({ kind: "read-elsewhere" });
      return;
    }
    const failure: ReadFailure = {
      message: message ?? READ_FAILED_FALLBACK,
      credit: details?.credit === true,
      refusal: details?.reason === "refusal",
    };
    set({ kind: "read-failed", failure });
    if (failure.credit) deps.onCredit();
  }

  const controller = {
    get: (): Transient => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** A photo was chosen (or taken): shows it at once, shrinks it, uploads it. */
    upload(file: File, replaced: boolean): Promise<void> {
      if (busy()) return Promise.resolve();
      chosen = { file, replaced };
      dropPreview();
      return send(file, replaced);
    },
    /** "Try again" after a failed upload: the same photo. */
    retry(): Promise<void> {
      if (state.kind !== "upload-failed" || !chosen) return Promise.resolve();
      return send(chosen.file, chosen.replaced);
    },
    /** The stored photo has arrived (or enough time has passed): the card draws the page's data again. */
    finish() {
      if (state.kind !== "uploading") return;
      dropPreview();
      set(IDLE);
    },
    /** "Cancel" after a failed upload, or the reading's notice. */
    clear() {
      if (state.kind === "uploading" || state.kind === "reading") return;
      dropPreview();
      chosen = null;
      set(IDLE);
    },
    /**
     * "Read the photo" or "Read again": the one thing that asks the server to
     * read the photo. A second press while a reading is on its way does nothing.
     */
    read(): Promise<void> {
      if (busy()) return Promise.resolve();
      return ask();
    },
    /** The card is gone: let go of the preview and the timer. */
    dispose() {
      dropPreview();
    },
  };
  return controller;
}

export type LooseController = ReturnType<typeof createLooseController>;

/** How often a page that shows a reading in progress looks again, and for how long. */
export const READING_POLL_MS = 5_000;
export const READING_POLL_LIMIT_MS = 3 * 60_000;

/**
 * A page opened while a reading runs (on another device or tab, or this tab
 * reopened) has no request of its own to wait for: it looks at the server's
 * data every few seconds until the reading ends, and stops when the claim
 * would have lapsed (3 minutes). It only refreshes; it never asks for a
 * reading. Returns the function that stops it.
 */
export function startReadingPoll(
  refresh: () => void,
  options: { everyMs?: number; limitMs?: number } = {},
): () => void {
  const every = options.everyMs ?? READING_POLL_MS;
  const limit = options.limitMs ?? READING_POLL_LIMIT_MS;
  let elapsed = 0;
  const timer = setInterval(() => {
    elapsed += every;
    if (elapsed > limit) {
      clearInterval(timer);
      return;
    }
    refresh();
  }, every);
  return () => clearInterval(timer);
}
