import { ExternalLink } from "lucide-react";
import { Button, Card, KeyValue, KeyValueList } from "@/components/ui";

export type ReorderBlockProps = {
  supplier: string;
  /** The supplier's product name. Leave it out when the link has none: the Product row is then not shown. */
  productName?: string | null;
  /** The supplier's product code, for example "AB012". */
  code?: string | null;
  /** How many come in a pack. */
  packSize?: number | null;
  /** The minimum in force, which triggers a reorder. */
  minimum?: number | null;
  /** The minimum is the default minimum: the Minimum row reads "10 (default)". */
  minimumByDefault?: boolean;
  /** Drawn as the card's first child, before the key-value list. */
  lead?: React.ReactNode;
  /** The supplier's product page. Only http and https links are used. */
  storeUrl?: string | null;
  /** Where "Add store link" goes when there is no store page. */
  addLinkHref?: string;
  /** Low and nothing else primary on screen: the store button becomes the primary. */
  primary?: boolean;
  className?: string;
};

const isWebUrl = (value: string): boolean => /^https?:\/\//i.test(value);

/**
 * The reorder block: a label card with supplier, product, code, pack size and
 * minimum, and a 44 px "Open store page" link that opens the supplier's page
 * in a new tab (rel="noopener noreferrer").
 */
export function ReorderBlock({
  supplier,
  productName,
  code,
  packSize,
  minimum,
  minimumByDefault = false,
  lead,
  storeUrl,
  addLinkHref,
  primary = false,
  className,
}: ReorderBlockProps) {
  return (
    <Card eyebrow="Reorder" className={className}>
      {lead}
      <KeyValueList>
        <KeyValue label="Supplier">{supplier}</KeyValue>
        {productName && <KeyValue label="Product">{productName}</KeyValue>}
        {code && (
          <KeyValue label="Code" mono>
            {code}
          </KeyValue>
        )}
        {packSize != null && (
          <KeyValue label="Pack">Pack of {packSize}</KeyValue>
        )}
        {minimum != null && (
          <KeyValue label="Minimum" mono>
            {minimumByDefault ? `${minimum} (default)` : minimum}
          </KeyValue>
        )}
      </KeyValueList>
      {storeUrl && isWebUrl(storeUrl) ? (
        <Button
          href={storeUrl}
          target="_blank"
          rel="noopener noreferrer"
          icon={ExternalLink}
          variant={primary ? "primary" : "secondary"}
          block
        >
          Open store page
        </Button>
      ) : addLinkHref ? (
        <Button href={addLinkHref} variant="ghost" block>
          Add store link
        </Button>
      ) : null}
    </Card>
  );
}
