"use client";

import { Camera, ExternalLink, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { BottomSheet, Button, Dialog, Icon } from "@/components/ui";
import { NEW_TAB_WORDS } from "@/components/ui/pressable";
import {
  photoAlt,
  photoSheetDescription,
  photoSheetTitle,
  REMOVE_PHOTO_BODY,
  removePhotoTitle,
} from "./loose-words";

export type LoosePhotoSheetProps = {
  open: boolean;
  onClose: () => void;
  placeName: string;
  /** The photo shown; kept while the sheet closes. */
  photo: { url: string; addedOn: string } | null;
  /** False for an archived place: the footer is then empty. */
  editable: boolean;
  /** A file was taken or chosen for "Retake photo". */
  onRetake: (file: File) => void;
  /** "Remove photo" was confirmed; resolves true when the photo is gone. */
  onRemove: () => Promise<boolean>;
};

/**
 * M25, the photo seen large: the whole picture, who can see it, "Open full
 * size" (the browser's own zoom) and, beside Retake photo, "Remove photo",
 * which asks first. A retake or a removal deletes the old photo; there is no
 * undo. The file input of "Retake photo" lives inside the sheet: the page
 * behind an open modal is inert, and a chooser must be opened from the press.
 */
export function LoosePhotoSheet({
  open,
  onClose,
  placeName,
  photo,
  editable,
  onRetake,
  onRemove,
}: LoosePhotoSheetProps) {
  const camera = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);

  async function confirmRemove() {
    setRemoving(true);
    const gone = await onRemove();
    setRemoving(false);
    if (gone) setConfirming(false);
  }

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={photoSheetTitle(placeName)}
        description={photo ? photoSheetDescription(photo.addedOn) : undefined}
        footer={
          editable ? (
            <>
              <Button
                variant="danger-ghost"
                size="lg"
                icon={Trash2}
                aria-haspopup="dialog"
                onClick={() => setConfirming(true)}
              >
                Remove photo
              </Button>
              <Button
                size="lg"
                icon={Camera}
                onClick={() => camera.current?.click()}
              >
                Retake photo
              </Button>
            </>
          ) : undefined
        }
      >
        {photo && (
          <div className="flex flex-col gap-2">
            <div className="overflow-hidden rounded-md border border-line bg-surface-2">
              {/* biome-ignore lint/performance/noImgElement: photos are served by /media with their own sizing */}
              <img
                src={photo.url}
                alt={photoAlt(placeName, photo.addedOn)}
                className="mx-auto block max-h-[70dvh] w-full object-contain"
              />
            </div>
            <a
              href={photo.url}
              target="_blank"
              rel="noopener noreferrer"
              className="type-button inline-flex min-h-11 items-center gap-2 self-start text-accent underline underline-offset-4"
            >
              <Icon icon={ExternalLink} size={20} />
              Open full size
              <span className="sr-only">{NEW_TAB_WORDS}</span>
            </a>
          </div>
        )}
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onRetake(file);
          }}
        />
      </BottomSheet>
      {editable && (
        <Dialog
          open={confirming}
          onClose={() => setConfirming(false)}
          title={removePhotoTitle(placeName)}
          description={REMOVE_PHOTO_BODY}
          footer={
            <>
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
              <Button
                variant="danger"
                busy={removing}
                busyLabel="Removing…"
                onClick={() => void confirmRemove()}
              >
                Remove photo
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
