"use client";

import { TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { Icon } from "@/components/ui";
import type { ActionResult } from "@/server/actions";

export type Failure = {
  message: string;
  /** One message per input path, when the action could say which. */
  fields: Record<string, string>;
  /** The service's error code ("conflict", "validation_error" ...). */
  code?: string;
  /** What the service said about the refusal, for copy that names the places. */
  details?: Record<string, unknown>;
};

/**
 * Runs a server action in a transition: `pending` while it runs, `failure`
 * with the service's own message when it refuses. `run` resolves true when the
 * action succeeded.
 */
export function useRunner() {
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<Failure | null>(null);

  function run<T>(
    action: () => Promise<ActionResult<T>>,
    onOk?: (data: T) => unknown,
  ) {
    startTransition(async () => {
      let result: ActionResult<T>;
      try {
        result = await action();
      } catch {
        setFailure({
          message:
            "Could not reach the server. Check the connection and try again.",
          fields: {},
        });
        return;
      }
      if (result.ok) {
        setFailure(null);
        await onOk?.(result.data);
      } else {
        setFailure({
          message: result.error.message,
          fields: result.error.fields ?? {},
          code: result.error.code,
          details: result.error.details,
        });
      }
    });
  }

  return { run, pending, failure, clear: () => setFailure(null) };
}

/** The service's refusal, or short copy for it, with the warning icon. */
export function FormError({
  failure,
  message,
}: {
  failure: Failure | null;
  /** Short copy to show in place of the service's message. */
  message?: string;
}) {
  return (
    <div aria-live="polite">
      {failure && (
        <p
          role="alert"
          className="type-small m-0 flex items-start gap-2 font-semibold text-danger-text"
        >
          <Icon icon={TriangleAlert} size={16} className="mt-0.5" />
          <span className="min-w-0">{message ?? failure.message}</span>
        </p>
      )}
    </div>
  );
}
