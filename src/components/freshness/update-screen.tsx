"use client";

import { RotateCw } from "lucide-react";
import { useLayoutEffect } from "react";
import { PageBody, PageHeader } from "@/components/page-header";
import { StatusScreen } from "@/components/status/status-screen";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NOTICE_COPY, RELOAD_LABEL } from "./copy";
import { updateScreens } from "./update-screens";

/** The header of the framed screen: the words of the notice are said once, by the body. */
const FRAMED_HEADER_TITLE = "Out of date";

/**
 * What an error page shows when the error is an unrecognised server action:
 * the page is from before an update. Reloading is the cure, so that is the one
 * button. `framed` as for ErrorScreen: inside the signed-in shell, or a page of
 * its own. It tells the notice dialog (`update-screens.ts`) that it is on the
 * page, so the words are not shown twice.
 */
export function UpdateScreen({ framed }: { framed: boolean }) {
  // While this is on the page the notice dialog does not say it a second time.
  useLayoutEffect(() => updateScreens.add(), []);
  const { title, text } = NOTICE_COPY.updated;
  const reload = (
    <Button
      variant="primary"
      icon={RotateCw}
      onClick={() => window.location.reload()}
    >
      {RELOAD_LABEL}
    </Button>
  );
  if (!framed) {
    return (
      <StatusScreen title={title} action={reload}>
        {text}
      </StatusScreen>
    );
  }
  return (
    <>
      <PageHeader title={FRAMED_HEADER_TITLE} />
      <PageBody className="lg:max-w-3xl">
        <div role="alert">
          <EmptyState title={title} action={reload}>
            {text}
          </EmptyState>
        </div>
      </PageBody>
    </>
  );
}
