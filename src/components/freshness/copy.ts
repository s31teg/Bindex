import type { Notice } from "./notice-machine";

/** The words of the notice, one place for the dialog, the error pages and their tests. */
export const NOTICE_COPY: Record<Notice, { title: string; text: string }> = {
  updated: {
    title: "Bindex was updated",
    text: "This page is from before the update, so its buttons no longer work. Reload to carry on. Anything typed here and not yet saved is lost when you reload.",
  },
  "signed-out": {
    title: "Sign in again",
    text: "The sign-in page in front of Bindex has signed you out, so nothing on this page reaches Bindex. Reload to sign in.",
  },
};

export const RELOAD_LABEL = "Reload";
export const NOT_NOW_LABEL = "Not now";
