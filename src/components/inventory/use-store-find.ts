"use client";

import { useState } from "react";
import type { VariantOption } from "@/components/intake/snapshot";
import type { FindMessage } from "@/components/intake/store-find";
import {
  CHECK_THEN_SAVE,
  type FindAnswer,
  findView,
  type LinkValues,
  valuesFromOption,
} from "./supplier-link-find";

/** What a server action answers, as far as the Find field reads it. */
export type AskResult =
  | { ok: true; data: FindAnswer }
  | { ok: false; error: { message: string } };

/**
 * The state behind one Find field: what was typed, whether the store is being
 * asked, what was said, and the variants on offer. An answer that fills the
 * link's fields hands them to `apply`; nothing is saved here. Used by the item
 * page's store-link sheet and by the item form's store-link card.
 */
export function useStoreFind(
  ask: (query: string) => Promise<AskResult>,
  apply: (values: LinkValues) => void,
) {
  const [typed, setTyped] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<FindMessage | null>(null);
  const [offered, setOffered] = useState<{
    supplier: string;
    list: VariantOption[];
  } | null>(null);

  /** Asks the store about the typed text. The answer fills the fields; nothing is saved. */
  async function find(text: string) {
    if (text.trim() === "" || finding) return;
    setFinding(true);
    setFound(null);
    const result = await ask(text.trim());
    setFinding(false);
    if (!result.ok) {
      setFound({ tone: "error", text: result.error.message });
      return;
    }
    const view = findView(result.data);
    setFound(view.message);
    setOffered(view.options ?? null);
    if (view.fill) apply(view.fill);
  }

  function choose(option: VariantOption) {
    if (!offered) return;
    apply(valuesFromOption(offered.supplier, option));
    setOffered(null);
    setFound({
      tone: "info",
      text: `Filled in from the store. ${CHECK_THEN_SAVE}`,
    });
  }

  return { typed, setTyped, finding, found, offered, find, choose };
}
