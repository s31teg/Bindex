import { RetryableError, withRetries } from "./retry";

export type UploadedPhoto = {
  id: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  decoded: { format: string; text: string }[];
};

type UploadCallbacks = {
  onProgress?: (fraction: number) => void;
  /** Called before each retry, with the failure that caused it. */
  onRetry?: (attempt: number, message: string) => void;
};

type UploadOptions = UploadCallbacks & {
  file: Blob & { name?: string };
  intakeId: string;
};

type PlaceUploadOptions = UploadCallbacks & {
  file: Blob & { name?: string };
  /** The place's id (the route takes an id, not a short code). */
  locationId: string;
};

/** The form fields that tell the server where the photo goes. */
type Target = { intakeId: string } | { locationId: string };

function messageFrom(body: unknown, fallback: string): string {
  const message = (body as { error?: { message?: unknown } } | null)?.error
    ?.message;
  return typeof message === "string" && message !== "" ? message : fallback;
}

function detailsFrom(body: unknown): Record<string, unknown> | undefined {
  const details = (body as { error?: { details?: unknown } } | null)?.error
    ?.details;
  return details && typeof details === "object" && !Array.isArray(details)
    ? (details as Record<string, unknown>)
    : undefined;
}

/** Whether a response status is worth another try: the server or the network, not the photo. */
export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

function post(
  options: UploadCallbacks & { file: Blob & { name?: string } },
  target: Target,
): Promise<UploadedPhoto & { replacedPhotoId?: string | null }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.set("file", options.file, options.file.name ?? "photo.jpg");
    if ("intakeId" in target) {
      form.set("intakeId", target.intakeId);
      form.set("kind", "packaging");
    } else {
      // A place's photo replaces the one it has (design-spec amendment 42).
      form.set("locationId", target.locationId);
      form.set("kind", "location");
      form.set("replace", "true");
    }

    const request = new XMLHttpRequest();
    request.open("POST", "/api/v1/photos");
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress?.(event.loaded / event.total);
      }
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        options.onProgress?.(1);
        resolve(
          request.response as UploadedPhoto & {
            replacedPhotoId?: string | null;
          },
        );
        return;
      }
      reject(
        new RetryableError(
          messageFrom(request.response, "The photo could not be uploaded."),
          isRetryableStatus(request.status),
          detailsFrom(request.response),
        ),
      );
    };
    request.onerror = () =>
      reject(
        new RetryableError(
          "The connection dropped while uploading the photo.",
          true,
        ),
      );
    request.ontimeout = request.onerror;
    request.onabort = request.onerror;
    request.send(form);
  });
}

/**
 * Uploads one packaging photo to the draft with the cookie session, reporting
 * progress from 0 to 1, and tries again twice when the network or the server
 * lets it down (a photo the server refuses is not retried).
 */
export function uploadPhoto(options: UploadOptions): Promise<UploadedPhoto> {
  return withRetries(
    () => {
      options.onProgress?.(0);
      return post(options, { intakeId: options.intakeId });
    },
    {
      onRetry: (attempt, error) => options.onRetry?.(attempt, error.message),
    },
  );
}

/**
 * Uploads a place's photo (`replace=true`, `kind=location`): it becomes the
 * place's photo and the one it replaces is deleted. Progress and retries as
 * `uploadPhoto`. The answer names the photo it replaced, when there was one.
 */
export function uploadPlacePhoto(
  options: PlaceUploadOptions,
): Promise<UploadedPhoto & { replacedPhotoId?: string | null }> {
  return withRetries(
    () => {
      options.onProgress?.(0);
      return post(options, { locationId: options.locationId });
    },
    {
      onRetry: (attempt, error) => options.onRetry?.(attempt, error.message),
    },
  );
}

/**
 * What the screen shows for a photo that failed: the message, and whether
 * "Try again" can help. A photo the server refused (409 already attached to
 * another item or draft, 413, 415, 422) is the same photo on the next try, so
 * only a network or server failure is retryable.
 */
export function failureOf(error: unknown): {
  message: string;
  retryable: boolean;
  /** The draft that already holds the photo, when the refusal names one. */
  heldBy?: string;
  /** The item that already holds the photo: its draft was committed, so `heldBy` is not offered. */
  heldByItem?: string;
} {
  if (error instanceof RetryableError) {
    const heldBy = error.details?.intakeId;
    const heldByItem = error.details?.itemId;
    return {
      message: error.message,
      retryable: error.retryable,
      ...(typeof heldByItem === "string" && heldByItem !== ""
        ? { heldByItem }
        : typeof heldBy === "string"
          ? { heldBy }
          : {}),
    };
  }
  return {
    message: error instanceof Error ? error.message : "Check the connection.",
    retryable: true,
  };
}
