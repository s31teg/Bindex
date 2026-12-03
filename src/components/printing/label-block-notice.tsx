import type { Route } from "next";
import Link from "next/link";
import { withFrom } from "@/lib/navigation/from";
import type { LabelBlockData } from "./label-block";

const LINK =
  "type-body-strong text-accent underline underline-offset-2 inline-flex min-h-11 items-center";

/**
 * What the label block says when there is no label to show: no address set,
 * a label that cannot be made, a refusal, or a missing item. Plain markup with
 * no state, so a server component and a client sheet render it the same way.
 */
export function LabelBlockNotice({
  block,
  from,
}: {
  block: Exclude<LabelBlockData, { status: "ready" } | { status: "not-found" }>;
  /** The page the notice is drawn on: Label settings' Back returns there. */
  from?: string | null;
}) {
  const settings = withFrom("/settings/labels", from) as Route;
  if (block.status === "no-address") {
    return (
      <>
        <p className="type-body m-0">
          Labels cannot be printed yet. The QR code on each label needs the
          address this app is reached at.
        </p>
        <p className="m-0">
          <Link href={settings} className={LINK}>
            Set the label address
          </Link>
        </p>
      </>
    );
  }
  if (block.status === "unmakeable") {
    return (
      <>
        <p className="type-body m-0">This label cannot be printed yet.</p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {block.warnings.map((warning) => (
            <li key={warning} className="type-small">
              {warning}
            </li>
          ))}
        </ul>
        <p className="m-0">
          <Link href={settings} className={LINK}>
            Change the label address
          </Link>
        </p>
      </>
    );
  }
  return <p className="type-body m-0">{block.message}</p>;
}
