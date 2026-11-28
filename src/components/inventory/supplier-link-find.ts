/**
 * What the store-link form does with the answer to "Find on the store": which
 * fields to fill, which variants to offer and what to say. Plain values, so a
 * test can read them; the form applies the result and saves nothing.
 */

import type { VariantOption } from "@/components/intake/snapshot";
import {
  type FindMessage,
  type NoneReason,
  noneMessage,
  variantsMessage,
} from "@/components/intake/store-find";

/** The five fields the form holds, as the strings in its inputs. */
export type LinkValues = {
  url: string;
  productName: string;
  productCode: string;
  packQty: string;
  supplier: string;
};

/** The answer of the server action, as far as the form reads it. */
export type FindAnswer =
  | {
      status: "found";
      fields: {
        supplier: string;
        productName: string | null;
        productCode: string | null;
        packQty: number | null;
        url: string;
      };
      source: "store" | "other-site" | "page-only";
    }
  | {
      status: "choose";
      supplier: string;
      options: VariantOption[];
      /** How many store pages the variants come from (one when absent). */
      pages?: number;
    }
  | { status: "none"; reason: NoneReason };

export type FindView = {
  /** The fields to fill in, all five; undefined leaves the form as it is. */
  fill?: LinkValues;
  /** Variants to pick from; the pick fills the fields through `valuesFromOption`. */
  options?: { supplier: string; list: VariantOption[] };
  message: FindMessage;
};

export const CHECK_THEN_SAVE = "Check the details, then Save.";

export function valuesFromOption(
  supplier: string,
  option: VariantOption,
): LinkValues {
  return {
    url: option.url,
    productName: option.name || option.productName || "",
    productCode: option.productCode ?? "",
    packQty: option.packQty === null ? "" : String(option.packQty),
    supplier,
  };
}

export function findView(answer: FindAnswer): FindView {
  switch (answer.status) {
    case "none":
      return { message: { tone: "info", text: noneMessage(answer.reason) } };
    case "choose":
      return {
        options: { supplier: answer.supplier, list: answer.options },
        message: {
          tone: "info",
          text: variantsMessage(answer.pages ?? 1),
        },
      };
    case "found": {
      const { fields } = answer;
      const fill: LinkValues = {
        url: fields.url,
        productName: fields.productName ?? "",
        productCode: fields.productCode ?? "",
        packQty: fields.packQty === null ? "" : String(fields.packQty),
        supplier: fields.supplier,
      };
      const text =
        answer.source === "other-site"
          ? "Not the Bambu store: the address is filled in as it is. Add the rest by hand, then Save."
          : answer.source === "page-only"
            ? "No product details on that page. The address is filled in."
            : `Found it. ${CHECK_THEN_SAVE}`;
      return { fill, message: { tone: "info", text } };
    }
  }
}
