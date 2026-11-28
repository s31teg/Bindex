import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { describeDevice } from "@/components/account/device";
import { DeviceList } from "@/components/account/device-list";
import { SignOutButton } from "@/components/account/sign-out-button";
import { formatMovementWhen } from "@/components/movement-row";
import { PageBody, PageHeader } from "@/components/page-header";
import { Card, Skeleton } from "@/components/ui";
import { PASSWORD_MIN } from "@/server/auth/credentials";
import { requireSessionOrRedirect } from "@/server/auth/guards";
import { listSessions } from "@/server/auth/sessions";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Account" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Account"
        back={{ href: "/settings", label: "Settings" }}
      />
      <PageBody className="lg:gap-6">
        <Suspense fallback={<AccountSkeleton />}>
          <AccountContent />
        </Suspense>
      </PageBody>
    </>
  );
}

function AccountSkeleton() {
  return (
    <>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-80 w-full" />
      <Skeleton className="h-48 w-full" />
    </>
  );
}

async function AccountContent() {
  await connection();
  const { user, session } = await requireSessionOrRedirect("/settings/account");
  const sessions = await listSessions(getDb(), user.id, {
    currentSessionId: session.id,
  });
  const now = new Date();
  const devices = sessions.map((entry) => ({
    id: entry.id,
    name: describeDevice(entry.userAgent),
    current: entry.current,
    lastUsed: formatMovementWhen(entry.lastSeenAt, now),
    lastUsedIso: entry.lastSeenAt.toISOString(),
  }));

  return (
    <>
      <Card eyebrow="Username">
        <p className="type-body-strong m-0">{user.username}</p>
      </Card>
      <Card eyebrow="Change password">
        <ChangePasswordForm passwordMin={PASSWORD_MIN} />
      </Card>
      <Card eyebrow="Signed-in devices">
        <DeviceList devices={devices} />
      </Card>
      <div>
        <SignOutButton />
      </div>
    </>
  );
}
