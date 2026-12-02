import { ChevronRight } from "lucide-react";
import { PartPicture } from "@/components/part-picture";
import { RowList } from "@/components/row-list";
import { Icon } from "@/components/ui";
import { RUN_KIND_IDS, type RunKindId } from "@/lib/item-run";
import { KIND_LABELS } from "@/lib/part-kind/kinds";

/** What a row shows in front of its words: a drawn part, or nothing (the room is kept so the words line up). */
const SAMPLES: Partial<
  Record<RunKindId, { name: string; spec: string; material?: string }>
> = {
  "machine-screw": { name: "SHCS Machine Screw", spec: "M3×12" },
  nut: { name: "Hex Nut", spec: "M3" },
  washer: { name: "Flat Washer", spec: "M3" },
  insert: { name: "Heat-set insert", spec: "M3×5×4", material: "Brass" },
};

const PICTURE = { width: 40, height: 40 } as const;

/**
 * Step 1: what are you adding? One row for each kind a run can add, 56 px
 * tall, each a button. The place the run was opened from is named under the
 * explanation.
 */
export function RunWhat({
  placeName,
  onChoose,
}: {
  /** The box or place named in the address, or null. */
  placeName: string | null;
  onChoose: (kind: RunKindId) => void;
}) {
  return (
    <div className="flex flex-col gap-4 pb-4">
      <div className="flex flex-col gap-1">
        <h2 className="type-h2 m-0">What are you adding?</h2>
        <p className="type-small m-0 text-muted">
          Several sizes of one kind at once. Each size becomes its own item,
          with its own count, place and label.
        </p>
        {placeName && (
          <p className="type-small m-0 text-muted">They go in {placeName}.</p>
        )}
      </div>
      <RowList label="Kinds of part">
        {RUN_KIND_IDS.map((kind) => {
          const sample = SAMPLES[kind];
          return (
            <li key={kind} className="m-0 flex">
              <button
                type="button"
                onClick={() => onChoose(kind)}
                className="box-border flex min-h-14 min-w-0 flex-1 items-center gap-3 border-0 bg-surface px-4 py-2 text-left text-ink active:bg-surface-2"
              >
                <span
                  className="flex flex-none items-center justify-center"
                  style={{ width: PICTURE.width, height: PICTURE.height }}
                >
                  {sample && (
                    <PartPicture
                      name={sample.name}
                      spec={sample.spec}
                      material={sample.material ?? null}
                      kind="part"
                      pictureChoice={null}
                      slot={PICTURE}
                    />
                  )}
                </span>
                <span className="type-body-strong min-w-0 flex-1">
                  {KIND_LABELS[kind]}
                </span>
                <Icon icon={ChevronRight} size={20} className="text-muted" />
              </button>
            </li>
          );
        })}
      </RowList>
    </div>
  );
}
