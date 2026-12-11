"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import {
  closeShortOrder,
  type OrderActionState,
} from "@/app/(app)/purchase-orders/actions";

/**
 * Writes off what never arrived. The delivered quantities stay on the order; only
 * the status and this reason change, so the shortfall has an explanation later.
 *
 * The reason is held in state, because React resets an uncontrolled form after
 * every action: a refused close would otherwise lose the explanation the owner
 * just typed and leave only the banner.
 */
export function CloseShortForm({ orderId }: { orderId: string }) {
  const [state, formAction, pending] = useActionState<
    OrderActionState,
    FormData
  >(closeShortOrder, {});
  const [reason, setReason] = useState("");

  return (
    <form
      action={formAction}
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        if (
          !window.confirm(
            "Close this order short? The outstanding quantity will not be received, and this cannot be undone.",
          )
        ) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={orderId} />
      <p className="text-[11px] text-ink-muted">
        Use this when the rest is not coming. The order closes as received.
      </p>
      <Input
        name="reason"
        dictation
        maxLength={500}
        required
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Why is the rest not coming?"
        aria-label="Why the order is closing short"
      />
      {state.error ? (
        <p role="alert" className="text-[12px] text-danger">
          {state.error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="danger"
        pending={pending}
        pendingLabel="Closing…"
      >
        Close balance short
      </Button>
    </form>
  );
}
