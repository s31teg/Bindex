import type { ReactNode } from "react";
import { ActiveSettingsNav } from "../_components/active-nav";

/**
 * Settings: from 1024 px the sections are listed at the left, beside the page
 * (one column, at most 720 px). Below that each page shows its own header.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="lg:flex lg:items-start">
      <div className="hidden w-56 flex-none lg:block lg:pt-6 lg:pl-6 min-[90rem]:pl-8">
        <ActiveSettingsNav />
      </div>
      <div className="min-w-0 flex-1 lg:max-w-[780px]">{children}</div>
    </div>
  );
}
