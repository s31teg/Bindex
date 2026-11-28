import { cookies } from "next/headers";
import { connection } from "next/server";
import { PageBody, PageHeader } from "@/components/page-header";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { labelBaseUrl } from "../../labels/base-url";
import { BaseUrlForm } from "./base-url-form";
import { COPIES_COOKIE, readCopies } from "./copies";
import { CopiesForm } from "./copies-form";
import { qrTemplateFor } from "./handlers";

/** /settings/labels for a signed-in user. Runs under <Suspense>. */
export async function LabelsSettingsPage() {
  await connection();
  await requireUserOrRedirect();
  const db = getDb();
  const [current, template, store] = await Promise.all([
    labelBaseUrl(db),
    qrTemplateFor(db),
    cookies(),
  ]);
  return (
    <>
      <PageHeader
        title="Label settings"
        back={{ href: "/settings", label: "Settings" }}
      />
      <PageBody className="lg:gap-6">
        <BaseUrlForm current={current} template={template} />
        <CopiesForm initial={readCopies(store.get(COPIES_COOKIE)?.value)} />
      </PageBody>
    </>
  );
}
