"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RowMarker } from "@/components/row-list";
import { EmptyState, Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { KindIcon } from "./kind-icon";
import {
  holdingText,
  type PlaceTreeNode,
  placeHref,
  placeRowName,
} from "./model";
import { PLACE_COLUMNS_GRID } from "./place-columns";
import { PlaceName } from "./place-name";
import { revealRow } from "./scroll-row";

export type PlaceTreeProps = {
  nodes: readonly PlaceTreeNode[];
  /** Accessible name of the list. */
  label?: string;
  className?: string;
  /**
   * From 1024 px one column per top-level place, the /places overview
   * (design/screens.md D16); below 1024 px the list, as without it.
   */
  columns?: boolean;
};

/** Rooms first, then anything else at the top level, each group in tree order. */
export function roomsFirst(nodes: readonly PlaceTreeNode[]): PlaceTreeNode[] {
  return [
    ...nodes.filter((node) => node.kind === "room"),
    ...nodes.filter((node) => node.kind !== "room"),
  ];
}

function Rows({
  nodes,
  depth,
  heading = false,
  selected,
  collapsed,
  toggle,
}: {
  nodes: readonly PlaceTreeNode[];
  depth: number;
  /** A column's top row: its link sits in an h2. */
  heading?: boolean;
  selected: string | null;
  collapsed: ReadonlySet<string>;
  toggle: (id: string) => void;
}) {
  return (
    <ul
      className={cx(
        "m-0 flex list-none flex-col divide-y divide-line p-0",
        depth > 0 && "border-line border-t",
      )}
    >
      {nodes.map((node) => {
        const isSelected =
          selected !== null && node.code?.toUpperCase() === selected;
        const open = !collapsed.has(node.id);
        const hasChildren = node.children.length > 0;
        return (
          <li key={node.id} className="m-0">
            <div
              className={cx(
                "relative flex items-stretch",
                isSelected ? "bg-accent-quiet" : "bg-surface",
              )}
            >
              {isSelected && <RowMarker />}
              {heading && depth === 0 ? (
                <h2 className="m-0 flex min-w-0 flex-1">
                  <Link
                    href={placeHref(node) as Route}
                    aria-label={placeRowName(node)}
                    aria-current={isSelected ? "true" : undefined}
                    className="box-border flex min-h-18 min-w-0 flex-1 items-center gap-3 py-2 pr-2 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2"
                    style={{ paddingLeft: `${16 + depth * 20}px` }}
                  >
                    <KindIcon kind={node.kind} className="text-muted" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <PlaceName
                        kind={node.kind}
                        name={node.name}
                        description={node.description}
                      />
                      <span className="type-small truncate text-muted">
                        {holdingText(node)}
                      </span>
                    </span>
                  </Link>
                </h2>
              ) : (
                <Link
                  href={placeHref(node) as Route}
                  aria-label={placeRowName(node)}
                  aria-current={isSelected ? "true" : undefined}
                  className="box-border flex min-h-18 min-w-0 flex-1 items-center gap-3 py-2 pr-2 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2"
                  style={{ paddingLeft: `${16 + depth * 20}px` }}
                >
                  <KindIcon kind={node.kind} className="text-muted" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <PlaceName
                      kind={node.kind}
                      name={node.name}
                      description={node.description}
                    />
                    <span className="type-small truncate text-muted">
                      {holdingText(node)}
                    </span>
                  </span>
                </Link>
              )}
              {hasChildren ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={`${open ? "Hide" : "Show"} places inside ${node.name}`}
                  onClick={() => toggle(node.id)}
                  className="flex w-16 flex-none items-center justify-center bg-transparent text-muted focus-visible:outline-offset-[-2px] active:bg-surface-2"
                >
                  <Icon icon={open ? ChevronDown : ChevronRight} />
                </button>
              ) : (
                <span className="w-2 flex-none" aria-hidden="true" />
              )}
            </div>
            {hasChildren && open && (
              <Rows
                nodes={node.children}
                depth={depth + 1}
                selected={selected}
                collapsed={collapsed}
                toggle={toggle}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The place tree: rooms first, each place a row with its kind icon, name and
 * what it holds in words ("9 items · 1 low · 2 out"). Rows link to the place;
 * a chevron beside a row folds what is inside. The place whose page is open
 * (the layout's selected segment) is marked. With `columns` the same data is
 * also drawn from 1024 px as one column per top-level place (D16), and the
 * list is hidden from then on.
 */
export function PlaceTree({
  nodes,
  label = "Places",
  className,
  columns = false,
}: PlaceTreeProps) {
  const segment = useSelectedLayoutSegment();
  const selected = segment ? decodeURIComponent(segment).toUpperCase() : null;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const navRef = useRef<HTMLElement>(null);
  // The column scrolls on its own: bring the open place into view, so the tree shows what is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the open place changes
  useEffect(() => {
    const row = navRef.current?.querySelector<HTMLElement>(
      '[aria-current="true"]',
    );
    if (row) revealRow(row);
  }, [selected]);
  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  if (nodes.length === 0) {
    return (
      <EmptyState title="No places yet" className={className}>
        Add a room first, then the shelves, cabinets and organiser boxes in it.
      </EmptyState>
    );
  }
  const ordered = roomsFirst(nodes);
  const list = (
    <nav
      ref={navRef}
      aria-label={label}
      className={cx(columns && "lg:hidden", className)}
    >
      <div className="overflow-hidden rounded-lg border border-wall bg-surface">
        <Rows
          nodes={ordered}
          depth={0}
          selected={selected}
          collapsed={collapsed}
          toggle={toggle}
        />
      </div>
    </nav>
  );
  if (!columns) return list;
  return (
    <>
      {list}
      <nav aria-label={label} className="hidden lg:block">
        <ul
          data-place-columns=""
          className={cx("m-0 list-none p-0", PLACE_COLUMNS_GRID)}
        >
          {ordered.map((node) => (
            <li
              key={node.id}
              data-place-column=""
              className="m-0 min-w-0 overflow-hidden rounded-lg border border-wall bg-surface"
            >
              <Rows
                nodes={[node]}
                depth={0}
                heading
                selected={selected}
                collapsed={collapsed}
                toggle={toggle}
              />
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
