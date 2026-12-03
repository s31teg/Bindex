import type { Metadata } from "next";
import { DesktopRedirect } from "@/components/account/desktop-redirect";
import { SettingsRows } from "@/components/more-row";
import { PageBody, PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Settings" };

/**
 * On a phone this lists the sections. From 1024 px the sections are already in
 * the left column, so the page opens the Printer section instead.
 */
export default function Page() {
  return (
    <>
      <PageHeader
        title="Settings"
        back={{ href: "/more", to: "More", desktop: false }}
      />
      <PageBody>
        {/* The same rows as More: icon, label, chevron, so they read as links. */}
        <SettingsRows className="lg:hidden" />
        <p className="type-body m-0 hidden text-muted lg:block">
          Opening the printer settings.
        </p>
        <DesktopRedirect to="/settings/printer" />
      </PageBody>
    </>
  );
}
