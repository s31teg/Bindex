import { connection } from "next/server";
import { PageBody, PageHeader } from "@/components/page-header";
import { SegmentedControl } from "@/components/ui";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { passwordAskedNow } from "@/server/auth/sign-in-page";
import { getDb } from "@/server/db/client";
import { labelBaseUrl } from "../../labels/base-url";
import { AdvancedSection } from "./advanced-section";
import { ConnectionSection } from "./connection-section";
import { CreatePrinterForm } from "./create-printer-form";
import { FormatsSection } from "./formats-section";
import { loadPrinterPage } from "./load";
import { MediaSection } from "./media-section";
import { PreviewCard } from "./preview-card";
import { StatusSection } from "./status-section";
import { TestSection } from "./test-section";
import { TuningSection } from "./tuning-section";

/**
 * /settings/printer for a signed-in user: the add form when there is no
 * printer, otherwise the sections in order. Runs under <Suspense>.
 */
export async function PrinterPage({ requestedId }: { requestedId?: string }) {
  // Dynamic first: the session check reads the clock and the cookie.
  await connection();
  await requireUserOrRedirect();
  const db = getDb();
  const [
    { choices, printer, formats, largeLabels, roll, renderedAt },
    baseUrl,
    signInOff,
  ] = await Promise.all([
    loadPrinterPage(db, requestedId),
    labelBaseUrl(db),
    passwordAskedNow(db),
  ]);

  if (!printer) {
    return (
      <>
        <Header />
        <PageBody>
          <CreatePrinterForm signInOff={signInOff} />
        </PageBody>
      </>
    );
  }

  return (
    <>
      <Header />
      {/* The shell reserves room at the bottom for the action bar that carries Print test label on a phone. */}
      <PageBody className="lg:gap-6 lg:pb-4">
        {choices.length > 1 && (
          <SegmentedControl
            label="Printer"
            value={printer.id}
            items={choices.map((choice) => ({
              value: choice.id,
              label: choice.name,
              href: choice.isDefault
                ? "/settings/printer"
                : `/settings/printer?printer=${choice.id}`,
            }))}
          />
        )}
        {/* key: switching printer resets every section's form state. */}
        <StatusSection
          key={`s-${printer.id}`}
          printer={printer}
          roll={largeLabels ? roll : null}
        />
        <ConnectionSection
          key={`c-${printer.id}`}
          printer={printer}
          signInOff={signInOff}
        />
        <MediaSection
          key={`m-${printer.id}`}
          printer={printer}
          largeLabels={largeLabels}
          roll={roll}
        />
        <FormatsSection
          key={`f-${printer.id}`}
          printer={printer}
          formats={formats}
          renderedAt={renderedAt}
        />
        <TestSection
          key={`t-${printer.id}`}
          printer={printer}
          largeLabels={largeLabels}
          roll={roll}
        />
        <PreviewCard printer={printer} baseUrl={baseUrl} />
        <TuningSection
          key={`u-${printer.id}`}
          printer={printer}
          largeLabels={largeLabels}
        />
        <AdvancedSection
          key={`a-${printer.id}`}
          printer={printer}
          signInOff={signInOff}
        />
      </PageBody>
    </>
  );
}

function Header() {
  return (
    <PageHeader
      title="Printer"
      back={{ href: "/settings", to: "Settings", desktop: false }}
    />
  );
}
