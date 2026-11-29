"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { revokeTokenAction } from "@/app/(app)/settings/api/actions";
import { Button, Card, Dialog, useToast } from "@/components/ui";
import { NewTokenDialog } from "./new-token-dialog";
import { TokenCards, type TokenRow, TokenTable } from "./token-list";

/**
 * The "Tokens" card: the list, "New token" (the screen's one primary action)
 * and the confirmation before a token is revoked.
 */
export function ApiTokensPanel({
  tokens,
  revokedCount = 0,
  signInOff = false,
}: {
  tokens: readonly TokenRow[];
  /** Tokens that were revoked: they are not listed, but they existed. */
  revokedCount?: number;
  /** Sign-in is off: a new token needs the password. */
  signInOff?: boolean;
}) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<TokenRow | null>(null);
  const [pending, startTransition] = useTransition();

  function revoke() {
    const target = revoking;
    if (!target) return;
    startTransition(async () => {
      const result = await revokeTokenAction({ tokenId: target.id });
      setRevoking(null);
      toast.show(
        result.ok
          ? { message: `Revoked ${target.name}.` }
          : { message: result.error.message, kind: "error" },
      );
    });
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-caps-label text-muted">Tokens</h2>
        <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
          New token
        </Button>
      </div>
      {tokens.length === 0 ? (
        <p className="type-body m-0 text-muted">
          {revokedCount > 0
            ? "No active tokens. Create one to connect Claude or another program."
            : "No tokens yet. Create one to connect Claude or another program."}
        </p>
      ) : (
        <>
          <TokenTable tokens={tokens} onRevoke={setRevoking} />
          <TokenCards tokens={tokens} onRevoke={setRevoking} />
        </>
      )}
      <NewTokenDialog
        open={creating}
        onClose={() => setCreating(false)}
        signInOff={signInOff}
      />
      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={revoking ? `Revoke ${revoking.name}?` : "Revoke token"}
        description="Anything using this token stops working at once. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRevoking(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              busy={pending}
              busyLabel="Revoking…"
              onClick={revoke}
            >
              Revoke token
            </Button>
          </>
        }
      />
    </Card>
  );
}
