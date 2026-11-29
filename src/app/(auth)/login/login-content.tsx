import type { Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ClearStaleSession } from "@/components/account/clear-stale-session";
import { LoginForm } from "@/components/account/login-form";
import { SignInOffNotice } from "@/components/account/sign-in-off-notice";
import { Card } from "@/components/ui";
import { safeNextPath } from "@/lib/auth-paths";
import { readDeviceCookie, readSessionCookie } from "@/server/auth/cookies";
import { isKnownDeviceHere } from "@/server/auth/owner-password";
import { validateSession } from "@/server/auth/sessions";
import { isSetupRequired } from "@/server/auth/setup";
import { decideOpen } from "@/server/auth/sign-in";
import { getDb } from "@/server/db/client";

/**
 * Where the sign-in page sends you before showing the form: to /setup while no
 * account exists, straight to the target when a live session is already
 * there, and to /enter while sign-in is off at an address that opens. A cookie that is not a live session is cleared by ClearStaleSession.
 *
 * Exception: /enter sends a browser here with entered=0 when it could not give
 * it a session (it could not write one, or the browser did not keep the
 * cookie). Then the page never goes on to /enter, so the two cannot send the
 * browser to each other for ever; it shows the form. The marker can only make
 * this page stricter: it is not passed to the form and is not part of "next".
 */
export async function LoginContent({
  searchParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
}) {
  const params = await searchParams;
  const raw = params.next;
  const next = safeNextPath(Array.isArray(raw) ? raw[0] : raw);
  const marker = params.entered;
  const cameFromEnter = (Array.isArray(marker) ? marker[0] : marker) === "0";
  const db = getDb();
  const token = await readSessionCookie();
  if (await isSetupRequired(db)) redirect("/setup" as Route);
  const session = token ? await validateSession(db, token) : null;
  if (session) redirect(next as Route);

  // While sign-in is off, a browser at an address the owner chose goes on to
  // /enter, which starts its session. Anywhere else the form shows, with a
  // line of explanation only for a browser that already knows this Bindex.
  const decision = await decideOpen(db, await headers());
  if (decision.open && !cameFromEnter) {
    redirect(`/enter?next=${encodeURIComponent(next)}` as Route);
  }
  const notice =
    !decision.open &&
    decision.reason !== "needed" &&
    (await isKnownDeviceHere(db, await readDeviceCookie()))
      ? decision
      : null;

  return (
    <Card className="gap-4 p-6">
      {token && <ClearStaleSession />}
      <h1 className="type-h2 m-0">Sign in</h1>
      {notice && <SignInOffNotice decision={notice} />}
      <LoginForm next={next} />
    </Card>
  );
}
