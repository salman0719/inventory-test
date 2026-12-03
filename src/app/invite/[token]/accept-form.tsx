"use client";

import { useActionState } from "react";
import { acceptInvite, type AcceptInviteState } from "../actions";
import { Button } from "@/components/ui/button";

export function AcceptInviteForm({
  token,
  businessName,
  roleLabel,
}: {
  token: string;
  businessName: string;
  roleLabel: string;
}) {
  const [state, action, pending] = useActionState<AcceptInviteState, FormData>(
    acceptInvite,
    {},
  );

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      <Button
        type="submit"
        variant="primary"
        size="lg"
        pending={pending}
        pendingLabel="Joining…"
      >
        Join {businessName} as {roleLabel}
      </Button>
      {state.error ? (
        <p
          role="alert"
          className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger"
        >
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
