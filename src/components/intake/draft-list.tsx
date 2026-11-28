"use client";

import { ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LabelledSection } from "@/components/labelled-section";
import { PhotoFrame } from "@/components/photo-frame";
import { Card, Icon } from "@/components/ui";
import { formatWhen } from "./snapshot";

export type DraftRow = {
  id: string;
  name: string | null;
  photoCount: number;
  thumbUrl: string | null;
  /** ISO time of the last change. */
  updatedAt: string;
};

/** "2 photos" or "1 photo", "No photos". */
export function photoCountText(count: number): string {
  if (count === 0) return "No photos";
  return count === 1 ? "1 photo" : `${count} photos`;
}

/**
 * The time in the browser's own zone: the server renders it in its own, so
 * the first paint says what the server said and the browser corrects it.
 */
function When({ iso, nowIso }: { iso: string; nowIso: string }) {
  const [text, setText] = useState(() =>
    formatWhen(new Date(iso), new Date(nowIso)),
  );
  useEffect(() => setText(formatWhen(new Date(iso))), [iso]);
  return <span suppressHydrationWarning>{text}</span>;
}

/** Drafts in progress to continue, newest first. */
export function DraftList({
  drafts,
  nowIso,
}: {
  drafts: readonly DraftRow[];
  /** The server's clock, so the first paint needs none of its own. */
  nowIso: string;
}) {
  if (drafts.length === 0) return null;
  return (
    <LabelledSection heading="Drafts to continue">
      <Card flush as="div">
        <ul className="m-0 list-none divide-y divide-line p-0">
          {drafts.map((draft) => (
            <li key={draft.id}>
              <Link
                href={`/add/${draft.id}` as Route}
                className="box-border flex min-h-[72px] items-center gap-3 px-4 py-3 text-ink active:bg-surface-2"
              >
                <PhotoFrame src={draft.thumbUrl} alt="" size={48} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="type-body-strong truncate">
                    {draft.name ?? "Untitled draft"}
                  </span>
                  <span className="type-small text-muted">
                    {photoCountText(draft.photoCount)} ·{" "}
                    <When iso={draft.updatedAt} nowIso={nowIso} />
                  </span>
                </span>
                <Icon icon={ChevronRight} className="text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </LabelledSection>
  );
}
