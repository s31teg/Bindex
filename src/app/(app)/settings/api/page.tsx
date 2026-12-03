import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ApiTokensPanel } from "@/components/account/api-tokens-panel";
import { ConnectCard } from "@/components/account/connect-card";
import type { TokenRow } from "@/components/account/token-list";
import { ToolsCard } from "@/components/account/tools-card";
import { formatMovementWhen } from "@/components/movement-row";
import { PageBody, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui";
import { API_SCOPES } from "@/lib/domain";
import { listApiTokens } from "@/server/auth/api-tokens";
import { requireUserOrRedirect } from "@/server/auth/guards";
import { passwordAskedNow } from "@/server/auth/sign-in-page";
import { getDb } from "@/server/db/client";
import { getPublicBaseUrl } from "@/server/services/settings";
import { mcpToolRows } from "./mcp-tools";

export const metadata: Metadata = { title: "API & MCP" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="API & MCP"
        back={{ href: "/settings", to: "Settings", desktop: false }}
      />
      <PageBody className="lg:gap-6">
        <Suspense fallback={<ApiSkeleton />}>
          <ApiContent />
        </Suspense>
        <p className="type-caption m-0 text-muted">
          Claude on the web and phone can only reach Bindex over public HTTPS.
        </p>
      </PageBody>
    </>
  );
}

function ApiSkeleton() {
  return (
    <>
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-96 w-full" />
    </>
  );
}

async function ApiContent() {
  await connection();
  const user = await requireUserOrRedirect("/settings/api");
  const db = getDb();
  const [tokens, baseUrl, signInOff] = await Promise.all([
    listApiTokens(db, user.id),
    getPublicBaseUrl(db),
    passwordAskedNow(db),
  ]);

  const now = new Date();
  const rows: TokenRow[] = tokens
    .filter((token) => token.revokedAt === null)
    .map((token) => ({
      id: token.id,
      name: token.name,
      scopes: API_SCOPES.filter((scope) => token.scopes.includes(scope)),
      prefix: token.prefix,
      created: formatMovementWhen(token.createdAt, now),
      lastUsed: token.lastUsedAt
        ? formatMovementWhen(token.lastUsedAt, now)
        : "Never",
      expires: token.expiresAt
        ? formatMovementWhen(token.expiresAt, now)
        : "Never",
      expired: token.expiresAt !== null && token.expiresAt <= now,
    }));

  return (
    <>
      <ApiTokensPanel
        tokens={rows}
        revokedCount={tokens.filter((token) => token.revokedAt !== null).length}
        signInOff={signInOff}
      />
      <ConnectCard baseUrl={baseUrl} />
      <ToolsCard tools={mcpToolRows()} />
    </>
  );
}
