import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ClearStaleSession } from "@/components/account/clear-stale-session";
import { LoginForm } from "@/components/account/login-form";
import { Card, Skeleton } from "@/components/ui";
import { safeNextPath } from "@/lib/auth-paths";
import { readSessionCookie } from "@/server/auth/cookies";
import { validateSession } from "@/server/auth/sessions";
import { isSetupRequired } from "@/server/auth/setup";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Sign in" };

export default function Page({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<LoginSkeleton />}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}

function LoginSkeleton() {
  return (
    <div data-skeleton="">
      <Card className="gap-4 p-6">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-13 w-full" />
      </Card>
    </div>
  );
}

/**
 * Where the sign-in page sends you before showing the form: to /setup while no
 * account exists, and straight to the target when a live session is already
 * there. A cookie that is not a live session is cleared by ClearStaleSession.
 */
async function LoginContent({
  searchParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
}) {
  const params = await searchParams;
  const raw = params.next;
  const next = safeNextPath(Array.isArray(raw) ? raw[0] : raw);
  const db = getDb();
  const token = await readSessionCookie();
  if (await isSetupRequired(db)) redirect("/setup" as Route);
  const session = token ? await validateSession(db, token) : null;
  if (session) redirect(next as Route);

  return (
    <Card className="gap-4 p-6">
      {token && <ClearStaleSession />}
      <h1 className="type-h2 m-0">Sign in</h1>
      <LoginForm next={next} />
    </Card>
  );
}
