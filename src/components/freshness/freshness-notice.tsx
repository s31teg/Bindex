"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Dialog } from "@/components/ui";
import { buildId } from "@/lib/build-id";
import { checkServer, type ServerCheck } from "./check-server";
import { NOT_NOW_LABEL, NOTICE_COPY, RELOAD_LABEL } from "./copy";
import {
  type CheckTrigger,
  createNoticeMachine,
  type Notice,
  type NoticeMachine,
  shownNotice,
} from "./notice-machine";
import { observeFetch } from "./observe-fetch";
import { updateScreens } from "./update-screens";

/**
 * Tells the person when the page they have open can no longer work, and offers
 * Reload. Mounted once, in the root layout. It shows nothing and takes no room
 * until there is something to say (the wrapper is `display: contents`).
 *
 * Two cases, found without touching the call sites of the server actions:
 *
 * - The page is from before an update: a server action is answered "not
 *   found", or /api/health reports another build id.
 * - Something in front of Bindex (a sign-in proxy) has ended the session: a
 *   request fails the way a redirect to another origin does, and /api/health
 *   answers with a redirect.
 *
 * It never reloads by itself: what is typed on the page would be lost.
 * docs/architecture.md ("A page that is out of date or signed out") has the
 * reasoning.
 */
export function FreshnessNotice() {
  const [wanted, setNotice] = useState<Notice | null>(null);
  const updateScreenOnPage = useSyncExternalStore(
    updateScreens.subscribe,
    () => updateScreens.count() > 0,
    () => false,
  );
  // An error page that already says "Bindex was updated" makes the dialog
  // redundant: it is left shut while that page is there, and shuts if the
  // page appears after it opened.
  const notice = shownNotice(wanted, updateScreenOnPage);
  const machine = useRef<NoticeMachine | null>(null);
  const id = buildId();

  useEffect(() => {
    const state = createNoticeMachine(() => Date.now());
    machine.current = state;
    let alive = true;
    const sync = () => {
      if (alive) setNotice(state.notice);
    };
    // The browser's own fetch: a check that failed must not start a check.
    const plainFetch = window.fetch.bind(window);

    async function check(trigger: CheckTrigger) {
      // The machine lets one check run at a time and ends it in `checked`.
      if (!state.want(trigger)) return;
      let result: ServerCheck = "unknown";
      try {
        result = await checkServer(plainFetch, id);
      } finally {
        state.checked(result);
      }
      sync();
    }

    const stopObserving = observeFetch(window, {
      onActionNotFound: () => {
        state.actionNotFound();
        sync();
      },
      onFailed: () => void check("failed"),
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible") void check("visible");
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check("pageshow");
    };
    const onOnline = () => void check("online");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);

    return () => {
      alive = false;
      stopObserving();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
    };
  }, [id]);

  function dismiss() {
    machine.current?.dismiss();
    setNotice(machine.current?.notice ?? null);
  }

  const copy = notice ? NOTICE_COPY[notice] : null;
  return (
    <div
      className="contents"
      data-freshness=""
      data-build-id={id ?? ""}
      data-notice={notice ?? "none"}
    >
      {copy && (
        <Dialog
          open={true}
          onClose={dismiss}
          title={copy.title}
          description={copy.text}
          footer={
            <>
              <Button variant="secondary" onClick={dismiss}>
                {NOT_NOW_LABEL}
              </Button>
              <Button
                variant="primary"
                onClick={() => window.location.reload()}
              >
                {RELOAD_LABEL}
              </Button>
            </>
          }
        />
      )}
    </div>
  );
}
