import { formatMoney, formatQuantity } from "@/lib/product-input";
import type { PurchaseOrderSummary } from "@/lib/purchase-orders";
import { ListCardSkeletons } from "@/components/skeletons";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { ListCard } from "../list-card";
import { PanelLink } from "../panel-link";
import { OrderStatusChip, OrderStatusLabel } from "./order-status-label";

/**
 * What arrived unusable on an order, so a write-off is visible in the list instead
 * of only inside the order's own deliveries.
 */
function shortQuantity(order: PurchaseOrderSummary): number {
  return Number(order.damaged) + Number(order.rejected);
}

/** What the damaged and rejected quantities were worth on this order. */
function writtenOffValue(order: PurchaseOrderSummary): number {
  return Number(order.damagedValue ?? 0) + Number(order.rejectedValue ?? 0);
}

/** "24 Nov", so the list stays a single line. The panel shows the full date. */
function formatDay(value: string | null): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
  }).format(date);
}

/**
 * Dense order table, with a card per order below 600px.
 *
 * The progress column is the useful one at a glance: how many lines still owe
 * stock, not how many rows the order has. The card keeps that and adds the
 * supplier and expected date the wide table pushes off-screen on a phone.
 */
export function PurchaseOrderTable({
  orders,
  currency,
  rowHref,
  canViewValues = true,
}: {
  orders: PurchaseOrderSummary[];
  currency: string;
  rowHref: (orderId: string) => string;
  /** Viewers do not receive order values. */
  canViewValues?: boolean;
}) {
  return (
    <>
      <div data-card-rows className="flex min-[900px]:hidden flex-col gap-2">
        {orders.map((order) => (
          <ListCard
            key={order.id}
            href={rowHref(order.id)}
            title={<span className="font-mono">{order.orderNumber}</span>}
            meta={`${order.supplierName} · expected ${formatDay(order.expectedDeliveryAt)}`}
            badge={<OrderStatusChip status={order.status} />}
            figures={[
              { label: "Lines", value: order.lineCount },
              ...(canViewValues
                ? [
                    {
                      label: "Value",
                      value: formatMoney(order.totalValue ?? "0", currency),
                    },
                  ]
                : []),
              ...(shortQuantity(order) > 0
                ? [
                    {
                      label: "Short",
                      value: formatQuantity(shortQuantity(order)),
                    },
                  ]
                : []),
              ...(canViewValues && shortQuantity(order) > 0
                ? [
                    {
                      label: "Written off",
                      value: formatMoney(writtenOffValue(order), currency),
                    },
                  ]
                : []),
              {
                label: "Received",
                value:
                  order.status === "received"
                    ? "all"
                    : `${order.receivedLines} of ${order.lineCount}`,
              },
              ...(order.photoCount > 0
                ? [{ label: "Photos", value: order.photoCount }]
                : []),
            ]}
          />
        ))}
      </div>

      <ListCardSkeletons figures={canViewValues ? 3 : 2} />

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[760px]">
          <caption className="sr-only">
            Purchase orders, with supplier, status, received lines, photos of
            what arrived, damaged or rejected quantities and what they cost,
            order value and expected delivery
          </caption>
          <TableHead>
            <tr>
              <Th>Order</Th>
              <Th>Supplier</Th>
              <Th>Status</Th>
              <Th>Lines</Th>
              <Th align="right">Photos</Th>
              <Th align="right">Short</Th>
              {canViewValues ? <Th align="right">Value</Th> : null}
              <Th>Expected</Th>
            </tr>
          </TableHead>
          <tbody data-rows>
            {orders.map((order) => {
              const progress =
                order.status === "received"
                  ? "all received"
                  : `${order.receivedLines} of ${order.lineCount}`;
              const short = shortQuantity(order);
              return (
                <TableRow key={order.id} hover>
                  <Td className="border-l-2 border-transparent">
                    {/* The open row is marked by the link's own state, because the
                        panel opens without a page render. */}
                    <PanelLink
                      href={rowHref(order.id)}
                      className="font-mono font-medium hover:text-accent"
                    >
                      {order.orderNumber}
                    </PanelLink>
                  </Td>
                  <Td className="text-ink-muted">{order.supplierName}</Td>
                  <Td className="text-ink-muted">
                    <OrderStatusLabel status={order.status} />
                  </Td>
                  <Td className="font-mono text-[12px] text-ink-muted">
                    {progress}
                  </Td>
                  <Td
                    numeric
                    className={
                      order.photoCount > 0 ? "text-ink-muted" : "text-ink-faint"
                    }
                  >
                    {order.photoCount > 0 ? order.photoCount : "—"}
                  </Td>
                  <Td
                    numeric
                    className={short > 0 ? "text-warning" : "text-ink-faint"}
                  >
                    {short > 0 ? (
                      <>
                        {formatQuantity(short)}
                        {canViewValues ? (
                          <span className="block text-[10.5px] text-ink-faint">
                            {formatMoney(writtenOffValue(order), currency)}{" "}
                            written off
                          </span>
                        ) : null}
                      </>
                    ) : (
                      "—"
                    )}
                  </Td>
                  {canViewValues ? (
                    <Td numeric>
                      {formatMoney(order.totalValue ?? "0", currency)}
                    </Td>
                  ) : null}
                  <Td className="text-ink-muted">
                    {formatDay(order.expectedDeliveryAt)}
                  </Td>
                </TableRow>
              );
            })}
          </tbody>
          {/* Shown by `[data-busy="true"]` while a filter or pager change is in
              flight, so the rows are replaced in place instead of the page. */}
          <tbody
            data-skeleton
            aria-hidden
            className="animate-pulse motion-reduce:animate-none"
          >
            {Array.from({ length: 8 }, (_, row) => (
              <TableRow key={row}>
                {Array.from({ length: canViewValues ? 8 : 7 }, (_, column) => (
                  <Td key={column}>
                    <span
                      className={`block h-3 rounded bg-line ${
                        column === 0 ? "w-32" : "w-10"
                      }`}
                    />
                  </Td>
                ))}
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}
