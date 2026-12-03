import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { describeDevice } from "@/components/account/device";
import { DeviceList } from "@/components/account/device-list";
import { SignInCard } from "@/components/account/sign-in-card";
import { reopensWithoutPassword } from "@/components/account/sign-in-view";
import { SignOutButton } from "@/components/account/sign-out-button";
import { NoNavigationNote } from "@/components/back/no-navigation-note";
import { formatMovementWhen } from "@/components/movement-row";
import { PageBody, PageHeader } from "@/components/page-header";
import { Card, Skeleton } from "@/components/ui";
import { PASSWORD_MIN } from "@/server/auth/credentials";
import { requireSessionOrRedirect } from "@/server/auth/guards";
import { listSessions } from "@/server/auth/sessions";
import { loadSignInCard } from "@/server/auth/sign-in-page";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Account" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Account"
        back={{ href: "/settings", to: "Settings", desktop: false }}
      />
      <PageBody className="lg:gap-6">
        <Suspense fallback={<AccountSkeleton />}>
          <AccountContent />
        </Suspense>
        <NoNavigationNote />
      </PageBody>
    </>
  );
}

function AccountSkeleton() {
  return (
    <>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-80 w-full" />
      <Skeleton className="h-48 w-full" />
    </>
  );
}

async function AccountContent() {
  await connection();
  const { user, session } = await requireSessionOrRedirect("/settings/account");
  const db = getDb();
  const [sessions, signIn] = await Promise.all([
    listSessions(db, user.id, { currentSessionId: session.id }),
    loadSignInCard(db, await headers()),
  ]);
  const off = signIn.state.state === "off";
  // Sign out is hidden only for a browser that would be let straight in again.
  // One that would be asked for the password (a computer on the network behind
  // Access, an address the owner did not list) keeps it.
  const reopens = reopensWithoutPassword(signIn.props.thisPageView);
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
      <SignInCard {...signIn.props} />
      <Card eyebrow="Change password">
        <ChangePasswordForm passwordMin={PASSWORD_MIN} />
      </Card>
      <Card eyebrow={off ? "Browsers with Bindex open" : "Signed-in devices"}>
        <DeviceList
          devices={devices}
          browsers={off}
          intro={
            off
              ? "With sign-in off, every browser that opens Bindex gets a session of its own and is listed here. Signing one out ends its session, but it gets a new one the next time it opens Bindex at an open address."
              : undefined
          }
        />
      </Card>
      {!reopens && (
        <div>
          <SignOutButton />
        </div>
      )}
    </>
  );
}
