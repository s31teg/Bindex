"use client";

import { useSyncExternalStore } from "react";
import { Card, CodeBlock } from "@/components/ui";

const subscribe = () => () => {};
const browserOrigin = () => window.location.origin;
const noOrigin = () => null;

/** The command that connects Claude Code. `address` is a site address without a trailing slash. */
export function connectCommand(address: string): string {
  return `claude mcp add --transport http bindex ${address}/mcp --header "Authorization: Bearer <token>"`;
}

/** What shows until the browser has told us its address, and when it never will. */
export const ADDRESS_PLACEHOLDER = "http://<address>";

export type ConnectCardProps = {
  /** The configured public address (Settings or PUBLIC_BASE_URL), or null. */
  baseUrl: string | null;
};

/**
 * "Connect Claude Code": a copyable command with the placeholder <token>.
 * The address is the configured public address; without one, the address this
 * page was opened at.
 */
export function ConnectCard({ baseUrl }: ConnectCardProps) {
  const origin = useSyncExternalStore(subscribe, browserOrigin, noOrigin);
  const address = baseUrl ?? origin ?? ADDRESS_PLACEHOLDER;
  return (
    <Card eyebrow="Connect Claude Code">
      <p className="type-body m-0 text-muted">
        Create a token, then run this in a terminal and replace{" "}
        <code className="type-code text-ink">&lt;token&gt;</code> with it.
      </p>
      <CodeBlock code={connectCommand(address)} title="Terminal" wrap />
      {baseUrl === null && (
        <p className="type-caption m-0 text-muted">
          No public address is set, so this uses the address you opened Bindex
          at.
        </p>
      )}
    </Card>
  );
}
