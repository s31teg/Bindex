import { ShoppingCart, Tag } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { NoNavigationNote } from "@/components/back/no-navigation-note";
import { MoreAccountRowView } from "@/components/more-account-row";
import { MoreRow, SettingsRows } from "@/components/more-row";
import { PageBody, PageHeader } from "@/components/page-header";
import { RowList } from "@/components/row-list";
import { opensWithoutPassword } from "@/server/auth/sign-in-page";
import { getDb } from "@/server/db/client";
import { version } from "../../../../package.json";

export const metadata: Metadata = { title: "More" };

/**
 * The account row, read per request: Sign out while sign-in is on, forced or
 * unreadable, and for a browser that would be asked for the password if it
 * signed out; "Sign-in is off" for a browser that Bindex opens without one. Under Suspense, with Sign out
 * as the first paint, so the page's first paint is what it always was.
 */
async function AccountRow() {
  await connection();
  const opens = await opensWithoutPassword(getDb(), await headers());
  return <MoreAccountRowView off={opens} />;
}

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
          <Suspense fallback={<MoreAccountRowView off={false} />}>
            <AccountRow />
          </Suspense>
        </RowList>

        <p className="type-caption m-0 text-muted">Bindex {version}</p>
        <NoNavigationNote />
      </PageBody>
    </>
  );
}
