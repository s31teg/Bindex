import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SetupForm } from "@/components/account/setup-form";
import { Card, Skeleton } from "@/components/ui";
import { PASSWORD_MIN } from "@/server/auth/credentials";
import { ensureSetupCode, isSetupRequired } from "@/server/auth/setup";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Set up Bindex" };

export default function Page() {
  return (
    <Suspense fallback={<SetupSkeleton />}>
      <SetupContent />
    </Suspense>
  );
}

function SetupSkeleton() {
  return (
    <div data-skeleton="">
      <Card className="gap-4 p-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-13 w-full" />
      </Card>
    </div>
  );
}

/**
 * First run, only while no account exists. Asking the service to ensure a live
 * setup code prints a fresh one to the log if the last has expired, so the
 * sentence below is always true.
 */
async function SetupContent() {
  await connection();
  const db = getDb();
  if (!(await isSetupRequired(db))) redirect("/login" as Route);
  await ensureSetupCode(db);

  return (
    <Card className="gap-4 p-6">
      <h1 className="type-h2 m-0">Set up Bindex</h1>
      <p className="type-body m-0 text-muted">
        The one-time setup code is printed in the app&apos;s log. Run{" "}
        <code className="type-code text-ink">docker compose logs app</code> to
        find it.
      </p>
      <SetupForm passwordMin={PASSWORD_MIN} />
    </Card>
  );
}
