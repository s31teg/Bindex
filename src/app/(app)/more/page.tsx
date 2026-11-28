import { ShoppingCart, Tag } from "lucide-react";
import type { Metadata } from "next";
import { SignOutButton } from "@/components/account/sign-out-button";
import { MoreRow, SettingsRows } from "@/components/more-row";
import { PageBody, PageHeader } from "@/components/page-header";
import { RowList } from "@/components/row-list";
import { version } from "../../../../package.json";

export const metadata: Metadata = { title: "More" };

/**
 * The phone's menu for everything the tab bar does not hold: the labels queue,
 * reorder, the settings sections, the app version and Sign out. On desktop the
 * sidebar covers the same ground; this page stays correct there too.
 */
export default function Page() {
  return (
    <>
      <PageHeader title="More" />
      <PageBody className="lg:max-w-xl">
        <RowList label="Labels and reorder">
          <MoreRow
            href="/labels"
            icon={Tag}
            label="Labels"
            hint="Waiting and recent labels"
          />
          <MoreRow
            href="/reorder"
            icon={ShoppingCart}
            label="Reorder"
            hint="What to buy"
          />
        </RowList>

        <section className="flex flex-col gap-2">
          <h2 className="type-caps-label text-muted">Settings</h2>
          <SettingsRows />
        </section>

        <RowList label="Account actions">
          <li className="m-0 flex">
            <div className="flex-1">
              <SignOutButton variant="row" />
            </div>
          </li>
        </RowList>

        <p className="type-caption m-0 text-muted">Bindex {version}</p>
      </PageBody>
    </>
  );
}
