import { RetryableError, withRetries } from "./retry";

export type UploadedPhoto = {
  id: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  decoded: { format: string; text: string }[];
};

type UploadOptions = {
  file: Blob & { name?: string };
  intakeId: string;
  onProgress?: (fraction: number) => void;
  /** Called before each retry, with the failure that caused it. */
  onRetry?: (attempt: number, message: string) => void;
};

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

function post(options: UploadOptions): Promise<UploadedPhoto> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.set("file", options.file, options.file.name ?? "photo.jpg");
    form.set("intakeId", options.intakeId);
    form.set("kind", "packaging");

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
        resolve(request.response as UploadedPhoto);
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
      return post(options);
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
