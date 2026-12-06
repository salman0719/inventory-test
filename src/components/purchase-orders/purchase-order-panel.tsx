"use client";

import type { ReactNode } from "react";
import { PanelFrame } from "@/components/panel-frame";
import { PendingLink } from "@/components/pending-link";
import { ButtonLink } from "@/components/ui/button";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { formatDay, formatMoment } from "@/lib/format-dates";
import { formatMoney, formatQuantity } from "@/lib/product-input";
import type { OrderPhoto } from "@/lib/order-photos";
import { canReceive, outstandingQuantity } from "@/lib/purchase-order-input";
import type { PurchaseOrderDetail } from "@/lib/purchase-orders";
import { CloseShortForm } from "./close-short-form";
import { OrderActions } from "./order-actions";
import { OrderPhotoGallery } from "./order-photo-gallery";
import { OrderStatusLabel } from "./order-status-label";
import { ReceiveForm, type ReceivableLine } from "./receive-form";

/** What just happened, in the operator's words rather than the status code. */
const SAVED_MESSAGES: Record<string, string> = {
  true: "Draft saved.",
  ordered: "Marked as ordered. Receive it as stock arrives.",
  cancelled: "Order cancelled.",
  partially_received: "Part received. The rest stays outstanding.",
  received: "Delivery received. Stock and the order are updated.",
  closed_short:
    "Order closed short. The outstanding quantity will not be received.",
};

/**
 * One order: what was ordered, what has arrived, the one control that receives a
 * delivery, and the receipt history. Every number here is derived from the lines
 * and the ledger, so this panel can explain the stock position it created.
 */
export function PurchaseOrderPanel({
  detail,
  photos,
  currency,
  saved,
  closeHref,
  editHref,
  idempotencyKey,
  canViewValues = true,
  canManage = true,
  canReceiveStock = true,
}: {
  detail: PurchaseOrderDetail;
  /** The order's photos, already signed for this request. */
  photos: OrderPhoto[];
  currency: string;
  saved: string;
  closeHref: string;
  editHref: string;
  idempotencyKey: string;
  /** Money is owner-only. */
  canViewValues?: boolean;
  /** Create, edit, send, cancel or close short. Staff cannot manage orders. */
  canManage?: boolean;
  /** Owners and staff receive deliveries; viewers do not. */
  canReceiveStock?: boolean;
}) {
  const { order, lines, receipts } = detail;

  const receivable: ReceivableLine[] = canReceive(order.status)
    ? lines
        .map((line) => ({
          id: line.id,
          productName: line.productName,
          unitOfMeasure: line.unitOfMeasure,
          outstanding: outstandingQuantity(
            line.quantityOrdered,
            line.quantityReceived,
          ),
        }))
        .filter((line) => line.outstanding > 0)
    : [];

  const message = SAVED_MESSAGES[saved] ?? "";

  return (
    <PanelFrame
      label="Purchase order details"
      header={
        <>
          <div className="min-w-0">
            <h2 className="truncate font-mono text-[13px] font-semibold">
              {order.orderNumber}
            </h2>
            <p className="truncate text-[11px] text-ink-muted">
              {order.supplierName}
            </p>
          </div>
          <ButtonLink
            panel
            href={closeHref}
            aria-label="Close order panel"
            className="ml-auto shrink-0"
          >
            Close
          </ButtonLink>
        </>
      }
    >
      {message !== "" ? (
        <p
          role="status"
          className={`border-b border-line px-3 py-1.5 text-[12px] ${
            saved === "cancelled"
              ? "bg-warning-soft text-warning"
              : "bg-success-soft text-success"
          }`}
        >
          {message}
        </p>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 px-3 py-3">
        <Value label="Status">
          <OrderStatusLabel status={order.status} />
        </Value>
        {canViewValues ? (
          <Value label="Value">
            <span className="font-mono">
              {formatMoney(order.totalValue ?? "0", currency)}
            </span>
          </Value>
        ) : null}
        <Value label="Ordered">
          {order.orderedAt ? formatMoment(order.orderedAt) : "Not yet sent"}
        </Value>
        <Value label="Expected">{formatDay(order.expectedDeliveryAt)}</Value>
        {canViewValues && Number(order.damaged) + Number(order.rejected) > 0 ? (
          <div className="col-span-2 min-w-0">
            <dt className="text-label uppercase text-ink-muted">Written off</dt>
            <dd className="text-[12px]">
              <span className="text-warning">
                {formatMoney(order.damagedValue ?? "0", currency)} damaged
              </span>
              <span className="text-ink-faint">{" · "}</span>
              <span className="text-danger">
                {formatMoney(order.rejectedValue ?? "0", currency)} rejected
              </span>
              <span className="mt-0.5 block text-[10.5px] text-ink-faint">
                At the ordered unit cost. Nothing was added to stock.
              </span>
            </dd>
          </div>
        ) : null}
        {order.notes ? (
          <div className="col-span-2 min-w-0">
            <dt className="text-label uppercase text-ink-muted">Notes</dt>
            <dd className="whitespace-pre-wrap text-[12px]">{order.notes}</dd>
          </div>
        ) : null}
        {order.closedShortAt ? (
          <div className="col-span-2 min-w-0">
            <dt className="text-label uppercase text-ink-muted">
              Closed short
            </dt>
            <dd className="text-[12px]">
              {order.closeReason}
              <span className="mt-0.5 block text-[10.5px] text-ink-faint">
                {formatMoment(order.closedShortAt)}
              </span>
            </dd>
          </div>
        ) : null}
      </dl>

      {order.status === "draft" && canManage ? (
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          <ButtonLink panel href={editHref}>
            Edit draft
          </ButtonLink>
          <span className="text-[11px] text-ink-muted">
            A draft is not visible to the supplier yet.
          </span>
        </div>
      ) : null}

      {canManage && (order.status === "draft" || canReceive(order.status)) ? (
        <OrderActions orderId={order.id} status={order.status} />
      ) : null}

      {canManage && order.status === "partially_received" ? (
        <div className="border-t border-line px-3 py-3">
          <h3 className="mb-1.5 text-section uppercase tracking-[0.07em] text-ink-muted">
            Close the balance short
          </h3>
          <CloseShortForm orderId={order.id} />
        </div>
      ) : null}

      <div className="border-t border-line px-3 py-2">
        <h3 className="text-section uppercase tracking-[0.07em] text-ink-muted">
          Lines
        </h3>
        <div className="mt-1 overflow-x-auto">
          <Table size="sm">
            <TableHead>
              <tr>
                <Th>Product</Th>
                <Th align="right">Ordered</Th>
                <Th align="right">In</Th>
                <Th align="right">Due</Th>
              </tr>
            </TableHead>
            <tbody>
              {lines.map((line) => {
                const outstanding = outstandingQuantity(
                  line.quantityOrdered,
                  line.quantityReceived,
                );
                return (
                  <TableRow key={line.id}>
                    <Td className="min-w-0">
                      <span className="block truncate">{line.productName}</span>
                      {canViewValues ? (
                        <span className="block text-[10.5px] text-ink-faint">
                          {formatMoney(line.unitCost ?? "0", currency)} /{" "}
                          {line.unitOfMeasure}
                        </span>
                      ) : null}
                    </Td>
                    <Td numeric>{formatQuantity(line.quantityOrdered)}</Td>
                    <Td numeric className="text-ink-muted">
                      {formatQuantity(line.quantityReceived)}
                    </Td>
                    <Td
                      numeric
                      className={
                        outstanding > 0 ? "text-warning" : "text-ink-faint"
                      }
                    >
                      {formatQuantity(outstanding)}
                    </Td>
                  </TableRow>
                );
              })}
            </tbody>
          </Table>
        </div>
      </div>

      <OrderPhotoGallery
        orderId={order.id}
        photos={photos}
        canEdit={canReceiveStock}
      />

      {canReceiveStock && receivable.length > 0 ? (
        <div className="border-t border-line px-3 py-3">
          <h3 className="mb-1.5 text-section uppercase tracking-[0.07em] text-ink-muted">
            Receive a delivery
          </h3>
          <ReceiveForm
            orderId={order.id}
            idempotencyKey={idempotencyKey}
            lines={receivable}
            photos={photos}
          />
        </div>
      ) : null}

      <div className="border-t border-line px-3 py-2">
        <h3 className="text-section uppercase tracking-[0.07em] text-ink-muted">
          Deliveries
        </h3>
        {receipts.length === 0 ? (
          <p className="mt-1 text-[12px] text-ink-muted">
            Nothing received on this order yet.
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-2">
            {/* Each delivery keeps its own split: what was accepted as opposed to
                damaged or rejected, then the line that explains it and the note
                typed at receiving. */}
            {receipts.map((receipt) => (
              <li
                key={receipt.id}
                className="border-t border-line pt-1.5 first:border-t-0 first:pt-0"
              >
                <div className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
                  <PendingLink
                    href={`/receipts/${receipt.id}`}
                    className="font-mono font-medium hover:text-accent"
                  >
                    {receipt.number}
                  </PendingLink>
                  <span className="text-ink-muted">
                    {formatMoment(receipt.receivedAt)}
                  </span>
                  <span className="ml-auto shrink-0 text-[11px] text-ink-faint">
                    {formatQuantity(receipt.accepted)} in
                    {Number(receipt.damaged) > 0 ? (
                      <span className="text-warning">
                        {` · ${formatQuantity(receipt.damaged)} damaged`}
                      </span>
                    ) : null}
                    {Number(receipt.rejected) > 0 ? (
                      <span className="text-danger">
                        {` · ${formatQuantity(receipt.rejected)} rejected`}
                      </span>
                    ) : null}
                  </span>
                </div>
                <ul className="mt-0.5 flex flex-col">
                  {receipt.lines.map((line) => (
                    <li key={line.id} className="text-[11px] leading-snug">
                      <span className="text-ink-muted">{line.productName}</span>
                      <span className="text-ink-faint">
                        {` — ${formatQuantity(line.received)} in`}
                      </span>
                      {Number(line.damaged) > 0 ? (
                        <span className="text-warning">
                          {` · ${formatQuantity(line.damaged)} damaged`}
                        </span>
                      ) : null}
                      {Number(line.rejected) > 0 ? (
                        <span className="text-danger">
                          {` · ${formatQuantity(line.rejected)} rejected`}
                        </span>
                      ) : null}
                      {line.reason ? (
                        <span className="block text-ink-faint">
                          {line.reason}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PanelFrame>
  );
}

function Value({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-label uppercase text-ink-muted">{label}</dt>
      <dd className="truncate text-[13px]">{children}</dd>
    </div>
  );
}
