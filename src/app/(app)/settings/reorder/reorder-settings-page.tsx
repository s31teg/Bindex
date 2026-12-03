import { connection } from "next/server";
import { PageBody, PageHeader } from "@/components/page-header";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getDefaultMinQty, lowStockPreview } from "@/server/services/minimum";
import { DefaultMinimumForm } from "./default-minimum-form";

/** /settings/reorder for a signed-in user. Runs under <Suspense>. */
export async function ReorderSettingsPage() {
  await connection();
  await requireUserOrRedirect();
  const db = getDb();
  const [stored, preview] = await Promise.all([
    getDefaultMinQty(db),
    lowStockPreview(db),
  ]);
  return (
    <>
      <PageHeader
        title="Reorder settings"
        back={{ href: "/settings", to: "Settings", desktop: false }}
      />
      <PageBody className="lg:gap-6">
        <DefaultMinimumForm stored={stored} preview={preview} />
      </PageBody>
    </>
  );
}
