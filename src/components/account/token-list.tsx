import { Button } from "@/components/ui";

export type TokenRow = {
  id: string;
  name: string;
  /** Scopes in a fixed order: read, write, print, admin. */
  scopes: readonly string[];
  /** The stored prefix, without "bdx_" ("1a2b3c4d"). */
  prefix: string;
  /** "12 Nov". */
  created: string;
  /** "Today 14:02", or "Never". */
  lastUsed: string;
  /** "Never" when it has no expiry, otherwise the date ("12 Feb"). */
  expires: string;
  expired: boolean;
};

export type TokenListProps = {
  tokens: readonly TokenRow[];
  onRevoke?: (token: TokenRow) => void;
};

/** "bdx_1a2b3c4d…": enough to tell tokens apart, nothing secret. */
export function tokenPrefixLabel(prefix: string): string {
  return `bdx_${prefix}…`;
}

function revokeLabel(token: TokenRow): string {
  return `Revoke ${token.name}`;
}

function RevokeButton({
  token,
  onRevoke,
}: {
  token: TokenRow;
  onRevoke?: TokenListProps["onRevoke"];
}) {
  return (
    <Button
      variant="danger-ghost"
      aria-label={revokeLabel(token)}
      onClick={() => onRevoke?.(token)}
    >
      Revoke
    </Button>
  );
}

function expiryText(token: TokenRow): string {
  if (token.expires === "Never") return "No expiry";
  return token.expired
    ? `Expired ${token.expires}`
    : `Expires ${token.expires}`;
}

/**
 * The tokens as a table with the columns name, scopes, prefix, created, last
 * used and expires, and a Revoke button per row. Shown from 1280 px, where the
 * settings column is wide enough; below that see TokenCards.
 */
export function TokenTable({ tokens, onRevoke }: TokenListProps) {
  return (
    <div className="hidden overflow-x-auto min-[80rem]:block">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <caption className="sr-only">API tokens</caption>
        <thead>
          <tr className="border-wall border-b">
            {[
              "Name",
              "Scopes",
              "Prefix",
              "Created",
              "Last used",
              "Expires",
            ].map((heading) => (
              <th
                key={heading}
                scope="col"
                className="type-caps-label py-2 pr-3 font-bold text-muted"
              >
                {heading}
              </th>
            ))}
            <th scope="col" className="w-24 py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {tokens.map((token) => (
            <tr key={token.id} className="h-14">
              <th
                scope="row"
                className="type-body-strong max-w-48 truncate py-2 pr-3 text-left"
              >
                {token.name}
              </th>
              <td className="type-small py-2 pr-3">
                {token.scopes.join(", ")}
              </td>
              <td className="type-code whitespace-nowrap py-2 pr-3">
                {tokenPrefixLabel(token.prefix)}
              </td>
              <td className="type-small whitespace-nowrap py-2 pr-3">
                {token.created}
              </td>
              <td className="type-small whitespace-nowrap py-2 pr-3">
                {token.lastUsed}
              </td>
              <td className="type-small whitespace-nowrap py-2 pr-3">
                {token.expired ? `Expired ${token.expires}` : token.expires}
              </td>
              <td className="py-1 text-right">
                <RevokeButton token={token} onRevoke={onRevoke} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The same tokens as stacked rows, for a phone and for a narrow desktop column. */
export function TokenCards({ tokens, onRevoke }: TokenListProps) {
  return (
    <ul
      aria-label="API tokens"
      className="m-0 flex list-none flex-col divide-y divide-line p-0 min-[80rem]:hidden"
    >
      {tokens.map((token) => (
        <li
          key={token.id}
          className="m-0 flex items-start gap-3 py-3 first:pt-0"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="type-body-strong truncate">{token.name}</span>
            <span className="type-code text-muted">
              {tokenPrefixLabel(token.prefix)}
            </span>
            <span className="type-small">
              Scopes: {token.scopes.join(", ")}
            </span>
            <span className="type-caption text-muted">
              Created {token.created} · Last used {token.lastUsed} ·{" "}
              {expiryText(token)}
            </span>
          </div>
          <RevokeButton token={token} onRevoke={onRevoke} />
        </li>
      ))}
    </ul>
  );
}
