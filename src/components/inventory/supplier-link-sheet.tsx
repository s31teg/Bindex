"use client";

import { useId, useState, useTransition } from "react";
import {
  findStoreLinkAction,
  saveSupplierLinkAction,
} from "@/app/i/[code]/actions";
import {
  StoreFindField,
  VariantChoiceList,
} from "@/components/intake/store-find-field";
import {
  AddressField,
  BottomSheet,
  Button,
  CodeField,
  TextField,
  useToast,
} from "@/components/ui";

import type { LinkValues } from "./supplier-link-find";
import { useStoreFind } from "./use-store-find";

export type SupplierLinkValues = {
  id: string;
  supplier: string;
  productName: string | null;
  productCode: string | null;
  packQty: number | null;
  url: string;
};

export type SupplierLinkSheetProps = {
  itemId: string;
  /** The link being edited; leave out to add the first one. */
  link?: SupplierLinkValues;
  /** The trigger's variant: ghost under a reorder block, secondary when it stands alone. */
  variant?: "ghost" | "secondary";
};

/** "Add store link" or "Edit store link": a sheet with the supplier's product name, code, pack size and address. */
export function SupplierLinkSheet({
  itemId,
  link,
  variant = "ghost",
}: SupplierLinkSheetProps) {
  const [open, setOpen] = useState(false);
  // A new key after each close gives the next opening empty messages and the saved values.
  const [round, setRound] = useState(0);
  const close = () => {
    setOpen(false);
    setRound((n) => n + 1);
  };
  return (
    <>
      <Button variant={variant} block onClick={() => setOpen(true)}>
        {link ? "Edit store link" : "Add store link"}
      </Button>
      <LinkForm
        key={round}
        open={open}
        itemId={itemId}
        link={link}
        onClose={close}
      />
    </>
  );
}

function LinkForm({
  open,
  itemId,
  link,
  onClose,
}: {
  open: boolean;
  itemId: string;
  link?: SupplierLinkValues;
  onClose: () => void;
}) {
  const formId = useId();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [values, setValues] = useState<LinkValues>({
    url: link?.url ?? "",
    productName: link?.productName ?? "",
    productCode: link?.productCode ?? "",
    packQty: link?.packQty == null ? "" : String(link.packQty),
    supplier: link?.supplier ?? "",
  });
  const set = (name: keyof LinkValues) => (value: string) =>
    setValues((previous) => ({ ...previous, [name]: value }));

  const { typed, setTyped, finding, found, offered, find, choose } =
    useStoreFind(
      (query) => findStoreLinkAction({ itemId, query }),
      (filled) => {
        setValues(filled);
        setFields({});
      },
    );

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = (name: keyof LinkValues) => values[name].trim();
    const pack = text("packQty");
    if (pack !== "" && !/^[1-9]\d*$/.test(pack)) {
      setFields({ packQty: "Enter a whole number, like 20." });
      setMessage(null);
      return;
    }
    startTransition(async () => {
      const result = await saveSupplierLinkAction({
        itemId,
        linkId: link?.id,
        supplier: text("supplier"),
        productName: text("productName"),
        productCode: text("productCode"),
        packQty: pack === "" ? null : Number(pack),
        url: text("url"),
      });
      if (!result.ok) {
        setFields(result.error.fields ?? {});
        setMessage(result.error.fields ? null : result.error.message);
        return;
      }
      onClose();
      toast.show({ message: "Saved the store link." });
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={link ? "Edit store link" : "Add store link"}
      description="Where to buy it again."
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            size="lg"
            busy={pending}
            busyLabel="Saving…"
          >
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={submit}
        className="flex flex-col gap-4"
        noValidate
      >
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
        <AddressField
          label="Store address"
          name="url"
          type="url"
          value={values.url}
          onChange={(event) => set("url")(event.target.value)}
          error={fields.url}
          required
        />
        <TextField
          label="Product name"
          name="productName"
          value={values.productName}
          onChange={(event) => set("productName")(event.target.value)}
          error={fields.productName}
        />
        <div className="grid grid-cols-2 gap-3">
          <CodeField
            label="Product code"
            name="productCode"
            value={values.productCode}
            onChange={(event) => set("productCode")(event.target.value)}
            error={fields.productCode}
          />
          <TextField
            label="Pack size"
            name="packQty"
            inputMode="numeric"
            value={values.packQty}
            onChange={(event) => set("packQty")(event.target.value)}
            error={fields.packQty}
          />
        </div>
        <TextField
          label="Supplier"
          enterKeyHint="done"
          name="supplier"
          value={values.supplier}
          onChange={(event) => set("supplier")(event.target.value)}
          help="Leave empty to keep the usual one."
          error={fields.supplier}
        />
        {message && (
          <p className="type-small-strong text-danger-text">{message}</p>
        )}
      </form>
    </BottomSheet>
  );
}
