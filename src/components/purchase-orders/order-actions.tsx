"use client";

import { useActionState } from "react";
import {
  cancelOrder,
  markOrdered,
  type OrderActionState,
} from "@/app/(app)/purchase-orders/actions";
import { Button } from "@/components/ui/button";
import type { OrderStatus } from "@/lib/purchase-order-input";

/**
 * The two order transitions a person makes by hand. Receiving is the third, and it
 * has its own form because it takes quantities. Cancelling asks first: the state
 * change cannot be undone.
 */
export function OrderActions({
  orderId,
  status,
}: {
  orderId: string;
  status: OrderStatus;
}) {
  const [markState, markAction, marking] = useActionState<
    OrderActionState,
    FormData
  >(markOrdered, {});
  const [cancelState, cancelAction, cancelling] = useActionState<
    OrderActionState,
    FormData
  >(cancelOrder, {});

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
      {status === "draft" ? (
        <form action={markAction}>
          <input type="hidden" name="id" value={orderId} />
          <Button
            type="submit"
            variant="primary"
            pending={marking}
            pendingLabel="Marking…"
          >
            Mark as ordered
          </Button>
        </form>
      ) : null}

      <form
        action={cancelAction}
        onSubmit={(event) => {
          if (
            !window.confirm(
              "Cancel this order? It can no longer be received, and any outstanding quantities stay unordered.",
            )
          ) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={orderId} />
        <Button
          type="submit"
          variant="danger"
          pending={cancelling}
          pendingLabel="Cancelling…"
        >
          Cancel order
        </Button>
      </form>

      {markState.error || cancelState.error ? (
        <p role="alert" className="w-full text-[12px] text-danger">
          {markState.error ?? cancelState.error}
        </p>
      ) : null}
    </div>
  );
}
