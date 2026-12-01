import type { Metadata } from "next";
import { PageNotFoundScreen } from "@/components/status/not-found-screens";

export const metadata: Metadata = { title: "Page not found" };

/** An address that is no page of Bindex: the lockup, one sentence, the way back. */
export default function NotFound() {
  return <PageNotFoundScreen />;
}
