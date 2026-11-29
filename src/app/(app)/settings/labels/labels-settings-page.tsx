import { cookies } from "next/headers";
import { connection } from "next/server";
import { PageBody, PageHeader } from "@/components/page-header";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { passwordAskedNow } from "@/server/auth/sign-in-page";
import { getDb } from "@/server/db/client";
import { getSetting } from "@/server/services/settings";
import { labelBaseUrl } from "../../labels/base-url";
import { AfterPrintForm } from "./after-print-form";
import { BaseUrlForm } from "./base-url-form";
import { COPIES_COOKIE, readCopies } from "./copies";
import { CopiesForm } from "./copies-form";
import { qrTemplateFor } from "./handlers";
import { LabelSizesForm } from "./label-sizes-form";

/** /settings/labels for a signed-in user. Runs under <Suspense>. */
export async function LabelsSettingsPage() {
  await connection();
  await requireUserOrRedirect();
  const db = getDb();
  const [current, template, store, largeLabels, afterPrint, signInOff] =
    await Promise.all([
      labelBaseUrl(db),
      qrTemplateFor(db),
      cookies(),
      getSetting(db, "largeLabels"),
      getSetting(db, "labelSheetAfterPrint"),
      passwordAskedNow(db),
    ]);
  return (
    <>
      <PageHeader
        title="Label settings"
        back={{ href: "/settings", label: "Settings" }}
      />
      <PageBody className="lg:gap-6">
        <BaseUrlForm
          current={current}
          template={template}
          signInOff={signInOff}
        />
        <CopiesForm initial={readCopies(store.get(COPIES_COOKIE)?.value)} />
        <LabelSizesForm initial={largeLabels === true} />
        <AfterPrintForm initial={afterPrint ?? "close"} />
      </PageBody>
    </>
  );
}
