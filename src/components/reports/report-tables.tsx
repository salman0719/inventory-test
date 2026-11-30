import { formatMoney, formatQuantity, stockStatus } from "@/lib/product-input";
import {
  LEDGER_MOVEMENT_LABELS,
  formatSignedQuantity,
} from "@/lib/stock-input";
import type {
  MovementReportRow,
  OrderReportRow,
  StockReportRow,
  ValuationReport,
} from "@/lib/reports";
import { DataCard } from "@/components/list-card";
import { StatusChip, StatusLabel } from "@/components/products/status-label";
import { OrderStatusLabel } from "@/components/purchase-orders/order-status-label";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";

function formatDay(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatMoment(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-AU", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

/** Receipts are the only reference the ledger writes today; name it in words. */
function referenceLabel(referenceType: string | null): string {
  if (!referenceType) return "—";
  if (referenceType === "purchase_receipt") return "Receipt";
  return referenceType.replace(/_/g, " ");
}

export function StockReportTable({
  rows,
  currency,
  canViewValues = true,
}: {
  rows: StockReportRow[];
  currency: string;
  /** Viewers do not receive unit cost or value at cost. */
  canViewValues?: boolean;
}) {
  return (
    <>
      <div className="flex flex-col gap-2 min-[900px]:hidden">
        {rows.map((row) => (
          <DataCard
            key={row.id}
            title={row.name}
            meta={`${row.sku} · ${row.categoryName ?? "No category"}`}
            badge={
              <StatusChip status={stockStatus(row.onHand, row.reorderLevel)} />
            }
            figures={[
              {
                label: "On hand",
                value: `${formatQuantity(row.onHand)} ${row.unitOfMeasure}`,
              },
              { label: "Reorder", value: formatQuantity(row.reorderLevel) },
              {
                label: "On order",
                value:
                  Number(row.onOrder) > 0 ? formatQuantity(row.onOrder) : "—",
              },
              ...(canViewValues
                ? [
                    {
                      label: "Cost",
                      value: formatMoney(row.unitCost, currency),
                    },
                    {
                      label: "Value",
                      value: formatMoney(row.stockValue, currency),
                    },
                  ]
                : []),
            ]}
            footer={`Supplier ${row.supplierName ?? "—"}`}
          />
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[920px]">
          <caption className="sr-only">
            Products with on-hand, reorder level, stock on order, unit cost,
            value at cost and stock status
          </caption>
          <TableHead>
            <tr>
              <Th>Product</Th>
              <Th>Category</Th>
              <Th>Supplier</Th>
              <Th align="right">On hand</Th>
              <Th align="right">Reorder</Th>
              <Th align="right">On order</Th>
              {canViewValues ? (
                <>
                  <Th align="right">Cost</Th>
                  <Th align="right">Value</Th>
                </>
              ) : null}
              <Th>Status</Th>
            </tr>
          </TableHead>
          <tbody>
            {rows.map((row) => (
              <TableRow key={row.id} hover>
                <Td className="border-l-2 border-transparent">
                  <span className="font-medium">{row.name}</span>
                  <span className="ml-2 font-mono text-[11px] text-ink-faint">
                    {row.sku}
                  </span>
                </Td>
                <Td className="text-ink-muted">{row.categoryName ?? "—"}</Td>
                <Td className="text-ink-muted">{row.supplierName ?? "—"}</Td>
                <Td numeric>
                  {formatQuantity(row.onHand)}
                  <span className="ml-1 text-[11px] text-ink-faint">
                    {row.unitOfMeasure}
                  </span>
                </Td>
                <Td numeric className="text-ink-muted">
                  {formatQuantity(row.reorderLevel)}
                </Td>
                <Td
                  numeric
                  className={
                    Number(row.onOrder) > 0 ? "text-accent" : "text-ink-faint"
                  }
                >
                  {Number(row.onOrder) > 0 ? formatQuantity(row.onOrder) : "—"}
                </Td>
                {canViewValues ? (
                  <>
                    <Td numeric className="text-ink-muted">
                      {formatMoney(row.unitCost, currency)}
                    </Td>
                    <Td numeric>{formatMoney(row.stockValue, currency)}</Td>
                  </>
                ) : null}
                <Td className="text-ink-muted">
                  <StatusLabel
                    status={stockStatus(row.onHand, row.reorderLevel)}
                  />
                </Td>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}

export function MovementReportTable({ rows }: { rows: MovementReportRow[] }) {
  return (
    <>
      <div className="flex flex-col gap-2 min-[900px]:hidden">
        {rows.map((row) => (
          <DataCard
            key={row.id}
            title={row.productName}
            meta={`${row.sku} · ${formatMoment(row.createdAt)}`}
            figures={[
              {
                label: "Type",
                value: LEDGER_MOVEMENT_LABELS[row.movementType],
              },
              {
                label: "Quantity",
                value: (
                  <span
                    className={
                      Number(row.quantityDelta) < 0
                        ? "text-danger"
                        : "text-success"
                    }
                  >
                    {formatSignedQuantity(row.quantityDelta)}{" "}
                    {row.unitOfMeasure}
                  </span>
                ),
              },
            ]}
            footer={`${row.reason ?? "—"} · ${referenceLabel(row.referenceType)}`}
          />
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[820px]">
          <caption className="sr-only">
            Stock movements with date, product, type, quantity, reason and
            reference
          </caption>
          <TableHead>
            <tr>
              <Th>Date</Th>
              <Th>Product</Th>
              <Th>Type</Th>
              <Th align="right">Quantity</Th>
              <Th>Reason</Th>
              <Th>Reference</Th>
            </tr>
          </TableHead>
          <tbody>
            {rows.map((row) => (
              <TableRow key={row.id} hover>
                <Td className="border-l-2 border-transparent font-mono text-[11px] text-ink-faint">
                  {formatMoment(row.createdAt)}
                </Td>
                <Td>
                  <span>{row.productName}</span>
                  <span className="ml-2 font-mono text-[11px] text-ink-faint">
                    {row.sku}
                  </span>
                </Td>
                <Td className="text-ink-muted">
                  {LEDGER_MOVEMENT_LABELS[row.movementType]}
                </Td>
                <Td
                  numeric
                  className={
                    Number(row.quantityDelta) < 0
                      ? "text-danger"
                      : "text-success"
                  }
                >
                  {formatSignedQuantity(row.quantityDelta)}
                  <span className="ml-1 text-[11px] text-ink-faint">
                    {row.unitOfMeasure}
                  </span>
                </Td>
                <Td className="max-w-[280px] truncate text-ink-muted">
                  {row.reason ?? "—"}
                </Td>
                <Td className="text-ink-muted">
                  {referenceLabel(row.referenceType)}
                </Td>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}

export function OrderReportTable({
  rows,
  currency,
  canViewValues = true,
}: {
  rows: OrderReportRow[];
  currency: string;
  /** Viewers do not receive order or outstanding values. */
  canViewValues?: boolean;
}) {
  return (
    <>
      <div className="flex flex-col gap-2 min-[900px]:hidden">
        {rows.map((row) => (
          <DataCard
            key={row.id}
            title={<span className="font-mono">{row.orderNumber}</span>}
            meta={row.supplierName}
            badge={<OrderStatusLabel status={row.status} />}
            figures={[
              {
                label: "Lines",
                value: `${row.receivedLines} of ${row.lineCount}`,
              },
              { label: "Ordered", value: formatDay(row.orderedAt) },
              {
                label: "Expected",
                value: formatDay(row.expectedDeliveryAt),
              },
              ...(canViewValues
                ? [
                    {
                      label: "Value",
                      value: formatMoney(row.totalValue, currency),
                    },
                    {
                      label: "Outstanding",
                      value:
                        Number(row.outstandingValue) > 0
                          ? formatMoney(row.outstandingValue, currency)
                          : "—",
                    },
                  ]
                : []),
            ]}
          />
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[920px]">
          <caption className="sr-only">
            Purchase orders with supplier, status, dates, received lines, value
            and outstanding value
          </caption>
          <TableHead>
            <tr>
              <Th>Order</Th>
              <Th>Supplier</Th>
              <Th>Status</Th>
              <Th>Ordered</Th>
              <Th>Expected</Th>
              <Th align="right">Lines</Th>
              {canViewValues ? (
                <>
                  <Th align="right">Value</Th>
                  <Th align="right">Outstanding</Th>
                </>
              ) : null}
            </tr>
          </TableHead>
          <tbody>
            {rows.map((row) => (
              <TableRow key={row.id} hover>
                <Td className="border-l-2 border-transparent font-mono font-medium">
                  {row.orderNumber}
                </Td>
                <Td className="text-ink-muted">{row.supplierName}</Td>
                <Td className="text-ink-muted">
                  <OrderStatusLabel status={row.status} />
                </Td>
                <Td className="text-ink-muted">{formatDay(row.orderedAt)}</Td>
                <Td className="text-ink-muted">
                  {formatDay(row.expectedDeliveryAt)}
                </Td>
                <Td numeric className="text-[12px] text-ink-muted">
                  {row.receivedLines} of {row.lineCount}
                </Td>
                {canViewValues ? (
                  <>
                    <Td numeric>{formatMoney(row.totalValue, currency)}</Td>
                    <Td
                      numeric
                      className={
                        Number(row.outstandingValue) > 0
                          ? "text-warning"
                          : "text-ink-faint"
                      }
                    >
                      {Number(row.outstandingValue) > 0
                        ? formatMoney(row.outstandingValue, currency)
                        : "—"}
                    </Td>
                  </>
                ) : null}
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}

export function ValuationReportTable({
  report,
  currency,
  canViewValues = true,
}: {
  report: ValuationReport;
  currency: string;
  canViewValues?: boolean;
}) {
  const totalCents = Math.round(Number(report.totalValue) * 100);

  if (!canViewValues) {
    return (
      <div className="rounded border border-dashed border-line bg-panel px-4 py-12 text-center">
        <p className="text-[13px] font-medium">
          Stock value is hidden for your role
        </p>
        <p className="mx-auto mt-1 max-w-[46ch] text-[12px] text-ink-muted">
          Valuation is visible to owners and staff. The stock and movements
          reports still show quantities.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-2 min-[900px]:hidden">
        {report.rows.map((row) => {
          const share =
            totalCents === 0
              ? 0
              : (Math.round(Number(row.value) * 100) / totalCents) * 100;
          return (
            <DataCard
              key={row.categoryName}
              title={row.categoryName}
              figures={[
                { label: "Products", value: row.products },
                {
                  label: "Value",
                  value: formatMoney(row.value, currency),
                },
                { label: "Share", value: `${share.toFixed(1)}%` },
              ]}
            />
          );
        })}
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border border-line bg-panel p-3 text-[11.5px] text-ink-muted">
          <span className="text-[10px] uppercase tracking-[0.07em]">Total</span>
          <span className="font-mono text-[12.5px] font-medium text-ink">
            {report.totalProducts} products
          </span>
          <span className="font-mono text-[12.5px] font-medium text-ink">
            {formatMoney(report.totalValue, currency)}
          </span>
          <span className="ml-auto font-mono">100%</span>
        </div>
      </div>

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[520px]">
          <caption className="sr-only">
            Stock value at cost by category, with each category&rsquo;s share of
            the total
          </caption>
          <TableHead>
            <tr>
              <Th>Category</Th>
              <Th align="right">Products</Th>
              <Th align="right">Value at cost</Th>
              <Th align="right">Share</Th>
            </tr>
          </TableHead>
          <tbody>
            {report.rows.map((row) => {
              const share =
                totalCents === 0
                  ? 0
                  : (Math.round(Number(row.value) * 100) / totalCents) * 100;
              return (
                <TableRow key={row.categoryName} hover>
                  <Td className="border-l-2 border-transparent">
                    {row.categoryName}
                  </Td>
                  <Td numeric className="text-ink-muted">
                    {row.products}
                  </Td>
                  <Td numeric>{formatMoney(row.value, currency)}</Td>
                  <Td numeric className="text-ink-muted">
                    {share.toFixed(1)}%
                  </Td>
                </TableRow>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line bg-panel">
              <Th scope="row" className="text-ink">
                Total
              </Th>
              <Td numeric>{report.totalProducts}</Td>
              <Td numeric className="font-medium">
                {formatMoney(report.totalValue, currency)}
              </Td>
              <Td numeric className="text-ink-muted">
                100%
              </Td>
            </tr>
          </tfoot>
        </Table>
      </div>
    </>
  );
}
