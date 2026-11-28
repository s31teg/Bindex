"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { inventoryHref } from "@/app/(app)/inventory/query";
import { SearchField } from "@/components/ui";
import { parseThreadSize } from "@/lib/spec";
import { createSearchDebounce, isLatest, searchText } from "./search-debounce";

export type LiveSearchFieldProps = {
  /** Accessible label, for example "Search inventory". */
  label: string;
  /** The search the address holds; the field follows it when it is not being typed in. */
  query: string;
  /** The Inventory filter the search keeps. */
  filter?: string;
  /** The Inventory size the search keeps ("M3"). */
  size?: string | null;
  resultCount?: string;
  enterKeyHint?: "search";
  wrapperClassName?: string;
};

const FILTERS = ["parts", "tools", "low", "out"] as const;
type Filter = (typeof FILTERS)[number];

/** The address a search goes to: the new text, with the tab and the size kept. */
export function liveSearchHref(
  text: string,
  filter?: string,
  size?: string | null,
): string {
  const known = (FILTERS as readonly string[]).includes(filter ?? "");
  return inventoryHref(
    {
      q: "",
      filter: known ? (filter as Filter) : "all",
      size: parseThreadSize(size),
      pages: 1,
      item: null,
    },
    { q: text },
  );
}

/**
 * The Inventory search box, live: about 250 ms after the last keystroke the
 * address is replaced with the new query (the filter stays), and the list
 * follows. The input is never remounted, so focus and the caret stay where
 * they are; only the latest question's answer is shown. Enter still submits
 * the form it sits in, which is also all there is with scripts off.
 */
export function LiveSearchField({
  label,
  query,
  filter,
  size,
  resultCount,
  enterKeyHint,
  wrapperClassName,
}: LiveSearchFieldProps) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [, startTransition] = useTransition();
  const latest = useRef(0);
  const shown = useRef(query);
  shown.current = query;
  // The debounce is made once; it reads the tab and the size as they are now,
  // not as they were on the first render.
  const keep = useRef({ filter, size });
  keep.current = { filter, size };

  const debounce = useRef<ReturnType<typeof createSearchDebounce> | null>(null);
  if (debounce.current === null) {
    debounce.current = createSearchDebounce((value, sequence) => {
      latest.current = sequence;
      const text = searchText(value);
      // The path is read when the text is handed on, not rendered: the top bar
      // also renders in a static shell, where the pathname is not known.
      const where = window.location.pathname;
      if (where === "/inventory" && text === shown.current) return;
      const href = liveSearchHref(text, keep.current.filter, keep.current.size);
      startTransition(() => {
        // A newer question has been asked since: this one is not worth showing.
        if (!isLatest(sequence, latest.current)) return;
        // Replace on the list itself (the Back button is not a log of keystrokes);
        // from another screen the first search is a step of its own.
        if (where === "/inventory") router.replace(href as Route);
        else router.push(href as Route);
      });
    });
  }

  useEffect(() => {
    const waiting = debounce.current;
    return () => waiting?.cancel();
  }, []);

  // A search changed by something else (Clear search, a link, Back) shows in
  // the box, unless the person is typing in it right now.
  useEffect(() => {
    const field = input.current;
    if (!field || document.activeElement === field) return;
    if (field.value !== query) field.value = query;
  }, [query]);

  return (
    <SearchField
      inputRef={input}
      label={label}
      name="q"
      defaultValue={query}
      enterKeyHint={enterKeyHint}
      resultCount={resultCount}
      wrapperClassName={wrapperClassName}
      onChange={(event) => debounce.current?.change(event.target.value)}
      onKeyDown={(event) => {
        // Enter submits the form natively; do not also navigate for the same text.
        if (event.key === "Enter") debounce.current?.cancel();
      }}
    />
  );
}
