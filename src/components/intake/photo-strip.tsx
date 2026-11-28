import { LoaderCircle, TriangleAlert, X } from "lucide-react";
import { EmptyPhoto, PhotoFrame } from "@/components/photo-frame";
import { Button, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { PhotoSnapshot } from "./snapshot";

export type UploadItem = {
  key: string;
  name: string;
  status: "reducing" | "uploading" | "retrying" | "failed";
  /** 0 to 1 while uploading. */
  progress: number;
  message?: string;
  /**
   * False when the server refused this photo itself (it is already attached
   * to another item or draft, the wrong type, too large): sending it again
   * cannot succeed. Absent means a try might.
   */
  retryable?: boolean;
};

export type PhotoStripProps = {
  photos: readonly PhotoSnapshot[];
  uploads: readonly UploadItem[];
  onRemove: (photoId: string) => void;
  onRetry: (key: string) => void;
  onDismiss: (key: string) => void;
  /** Opens the file chooser for another photo. */
  onAdd: () => void;
  className?: string;
};

/** What a tile in flight says, in words. */
export function uploadLabel(upload: UploadItem): string {
  switch (upload.status) {
    case "reducing":
      return "Preparing";
    case "uploading":
      return `${Math.round(upload.progress * 100)}%`;
    case "retrying":
      return "Retrying";
    case "failed":
      return "Failed";
  }
}

function UploadTile({ upload }: { upload: UploadItem }) {
  const percent = Math.round(upload.progress * 100);
  return (
    <li
      aria-label={`${upload.name}: ${uploadLabel(upload)}`}
      className="relative box-border flex size-24 flex-col items-center justify-center gap-1 overflow-hidden rounded-md border border-line bg-surface-2 text-ink"
    >
      <Icon
        icon={LoaderCircle}
        className="animate-spin motion-reduce:animate-none"
      />
      <span className="type-code">{uploadLabel(upload)}</span>
      <span
        role="progressbar"
        aria-label={`Uploading ${upload.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={upload.status === "uploading" ? percent : undefined}
        className="absolute inset-x-0 bottom-0 block h-1 bg-surface"
      >
        <span
          className="block h-full bg-inverse"
          style={{ width: `${upload.status === "uploading" ? percent : 0}%` }}
        />
      </span>
    </li>
  );
}

/**
 * The draft's photos: a thumbnail each with Remove, a tile for every photo
 * still on its way (with its percentage), and "Add photo". A photo that
 * could not be uploaded is listed below with what to do about it: Try again
 * when a second go could work, and only Remove from list when the server
 * refused the photo itself.
 */
export function PhotoStrip({
  photos,
  uploads,
  onRemove,
  onRetry,
  onDismiss,
  onAdd,
  className,
}: PhotoStripProps) {
  const moving = uploads.filter((upload) => upload.status !== "failed");
  const failed = uploads.filter((upload) => upload.status === "failed");
  return (
    <div className={cx("flex flex-col gap-3", className)}>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,96px)] gap-3 p-0">
        {photos.map((photo, index) => (
          <li key={photo.id} className="relative size-24">
            <PhotoFrame
              src={photo.thumbUrl}
              alt={`Packaging photo ${index + 1}`}
              size={96}
            />
            {/*
             * A corner badge: the 44 px target lies wholly inside the thumbnail
             * (it never reaches the neighbouring tile), and the 28 px round
             * scrim with the light cross sits 4 px in from the corner, so it
             * reads on any photo. The scrim is dark in both themes and the cross
             * is onScrim, light in both.
             */}
            <button
              type="button"
              aria-label={`Remove photo ${index + 1}`}
              onClick={() => onRemove(photo.id)}
              className="absolute top-0 right-0 size-11 rounded-md border-0 bg-transparent p-0"
            >
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-scrim text-on-scrim"
              >
                <Icon icon={X} size={16} />
              </span>
            </button>
          </li>
        ))}
        {moving.map((upload) => (
          <UploadTile key={upload.key} upload={upload} />
        ))}
        <li className="size-24">
          <EmptyPhoto onClick={onAdd} />
        </li>
      </ul>
      {failed.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" role="alert">
          {failed.map((upload) => (
            <li
              key={upload.key}
              className="flex flex-col gap-2 rounded-md border border-wall bg-surface p-3"
            >
              <p className="type-small m-0 flex items-start gap-2 text-danger-text">
                <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
                <span className="min-w-0 break-words">
                  {upload.name} was not uploaded.{" "}
                  {upload.message ??
                    (upload.retryable === false
                      ? "The server refused this photo."
                      : "Check the connection.")}
                </span>
              </p>
              <div className="flex gap-2">
                {upload.retryable !== false && (
                  <Button onClick={() => onRetry(upload.key)}>Try again</Button>
                )}
                <Button
                  variant={upload.retryable === false ? "secondary" : "ghost"}
                  onClick={() => onDismiss(upload.key)}
                >
                  Remove from list
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
