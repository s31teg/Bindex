"use client";

import { useEffect, useState } from "react";
import { findStoreTextAction } from "@/app/i/[code]/actions";
import {
  StoreFindField,
  VariantChoiceList,
} from "@/components/intake/store-find-field";
import { AddressField, Card, CodeField, TextField } from "@/components/ui";
import type { FormValues } from "./form-state";
import type { LinkValues } from "./supplier-link-find";
import { useStoreFind } from "./use-store-find";

export type StoreLinkCardProps = {
  /** What the five store fields start with. */
  defaults: Pick<
    FormValues,
    "supplierUrl" | "productName" | "productCode" | "packQty" | "supplierName"
  >;
  fieldError: (
    name:
      | "supplierUrl"
      | "productName"
      | "productCode"
      | "packQty"
      | "supplierName",
  ) => string | undefined;
  /** The form's Name and Spec as they stand now, saved or not. */
  readHints: () => { name: string; spec: string };
  /**
   * A match filled the Product name with `line` and the Pack size with
   * `packQty` (a found product or a chosen variant). The form fills a Name and
   * Spec that are empty, or that the last match filled, and starts the
   * quantity at the pack size when nothing was counted.
   */
  onMatch?: (match: { line: string; packQty: string }) => void;
};

/**
 * "Store link (optional)": the Find field first, then the five fields it
 * fills. Find reads what is typed against the form's current Name and Spec,
 * fills the fields for the owner to check and saves nothing; Save is the
 * form's own. A match also offers the form its wording (`onMatch`), which fills
 * an empty Name and Spec. The Find field needs a script to run, so it is not rendered
 * until the page is live; the five fields work without one.
 */
export function StoreLinkCard({
  defaults,
  fieldError,
  readHints,
  onMatch,
}: StoreLinkCardProps) {
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  const [values, setValues] = useState<LinkValues>({
    url: defaults.supplierUrl,
    productName: defaults.productName,
    productCode: defaults.productCode,
    packQty: defaults.packQty,
    supplier: defaults.supplierName,
  });
  const set = (name: keyof LinkValues) => (value: string) =>
    setValues((previous) => ({ ...previous, [name]: value }));

  const { typed, setTyped, finding, found, offered, find, choose } =
    useStoreFind(
      (query) => findStoreTextAction({ query, ...readHints() }),
      (next) => {
        setValues(next);
        onMatch?.({ line: next.productName, packQty: next.packQty });
      },
    );

  return (
    <Card eyebrow="Store link (optional)">
      {live && (
        <>
          <StoreFindField
            value={typed}
            onChange={setTyped}
            onFind={(text) => void find(text)}
            busy={finding}
            message={found}
          />
          {offered && (
            <VariantChoiceList
              options={offered.list}
              onChoose={choose}
              pending={finding}
            />
          )}
        </>
      )}
      <AddressField
        label="Store address"
        name="supplierUrl"
        type="url"
        value={values.url}
        onChange={(event) => set("url")(event.target.value)}
        error={fieldError("supplierUrl")}
      />
      <TextField
        label="Product name"
        name="productName"
        value={values.productName}
        onChange={(event) => set("productName")(event.target.value)}
        error={fieldError("productName")}
        autoComplete="off"
      />
      <div className="grid grid-cols-2 gap-3">
        <CodeField
          label="Product code"
          name="productCode"
          value={values.productCode}
          onChange={(event) => set("productCode")(event.target.value)}
          error={fieldError("productCode")}
        />
        <TextField
          label="Pack size"
          name="packQty"
          inputMode="numeric"
          value={values.packQty}
          onChange={(event) => set("packQty")(event.target.value)}
          error={fieldError("packQty")}
          autoComplete="off"
        />
      </div>
      <TextField
        label="Supplier"
        enterKeyHint="done"
        name="supplierName"
        value={values.supplier}
        onChange={(event) => set("supplier")(event.target.value)}
        error={fieldError("supplierName")}
        help="Leave empty to use the usual one."
        autoComplete="off"
      />
    </Card>
  );
}
