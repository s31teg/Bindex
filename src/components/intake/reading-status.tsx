import { Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { Button, Icon } from "@/components/ui";

export type ReadingView =
  /** Vision is not configured and there is nothing to look up. */
  | { state: "off" }
  /** Vision is on and no photo has been added yet. */
  | { state: "waiting" }
  | { state: "running"; lookingUp: boolean }
  | { state: "done"; fromPhoto: boolean }
  | { state: "error"; message: string };

export type ReadingStatusProps = {
  view: ReadingView;
  onReadAgain: () => void;
  onTypeIn: () => void;
  /** True while a "Read again" request is on its way. */
  busy?: boolean;
};

/**
 * One quiet line (or, for a failure, a short message with two buttons) about
 * where the form's values came from. It never shows a spinner unless a
 * reading is really running; that state lives in the draft, so reloading the
 * page or unlocking the phone shows it again.
 */
export function ReadingStatus({
  view,
  onReadAgain,
  onTypeIn,
  busy = false,
}: ReadingStatusProps) {
  switch (view.state) {
    case "off":
      return (
        <p className="type-small m-0 flex items-start gap-2 text-muted">
          <Icon icon={Info} size={16} className="mt-0.5" />
          <span className="min-w-0">
            Photos are not read on this server. Type the details in. Or, under
            Supplier, press Add link and paste the line printed on the packaging
            into Find: it fills the name and size.
          </span>
        </p>
      );
    case "waiting":
      return (
        <p className="type-small m-0 flex items-start gap-2 text-muted">
          <Icon icon={Info} size={16} className="mt-0.5" />
          Add a photo and Bindex reads the packaging.
        </p>
      );
    case "running":
      return (
        <output className="type-small-strong m-0 flex items-center gap-2 text-ink">
          <Icon
            icon={LoaderCircle}
            size={20}
            className="animate-spin motion-reduce:animate-none"
          />
          {view.lookingUp
            ? "Looking up the product…"
            : "Reading the packaging…"}
        </output>
      );
    case "done":
      return view.fromPhoto ? (
        <p className="type-small m-0 flex items-start gap-2 text-muted">
          <Icon icon={Info} size={16} className="mt-0.5" />
          Read from your photo. Check before saving.
        </p>
      ) : null;
    case "error":
      return (
        <div role="alert" className="flex flex-col gap-3">
          <p className="type-small m-0 flex items-start gap-2 text-danger-text">
            <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
            <span className="min-w-0 break-words">{view.message}</span>
          </p>
          <div className="flex gap-2">
            <Button onClick={onReadAgain} busy={busy} busyLabel="Reading…">
              Read again
            </Button>
            <Button variant="ghost" onClick={onTypeIn}>
              Type it in
            </Button>
          </div>
        </div>
      );
  }
}
