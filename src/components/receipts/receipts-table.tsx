import { ListCardSkeletons } from "@/components/skeletons";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { formatMoment, formatShortDay } from "@/lib/format-dates";
import { formatMoney, formatQuantity } from "@/lib/product-input";
import type { ReceiptListItem } from "@/lib/receipts";
import { ListCard } from "../list-card";
import { PendingLink } from "../pending-link";

/** What arrived unusable on a receipt: damaged and rejected, added up. */
function shortQuantity(receipt: ReceiptListItem): number {
  return Number(receipt.damaged) + Number(receipt.rejected);
}

/** "1 damaged · 0.5 rejected", so the cell explains its own total. */
function shortBreakdown(receipt: ReceiptListItem): string {
  const parts: string[] = [];
  if (Number(receipt.damaged) > 0) {
    parts.push(`${formatQuantity(receipt.damaged)} damaged`);
  }
  if (Number(receipt.rejected) > 0) {
    parts.push(`${formatQuantity(receipt.rejected)} rejected`);
  }
  return parts.join(" · ");
}

/**
 * The receipts list (R3): a dense table from 900px, a card per receipt below it.
 *
 * Each row opens the document itself, so the row link is a route link rather than
 * a panel one — the receipt is a page to print, not a column beside the list. The
 * receipt number leads, because that is what a supplier quotes on the phone.
 */
export function ReceiptsTable({
  receipts,
  currency,
  canViewValues = true,
}: {
  receipts: ReceiptListItem[];
  currency: string;
  /** Viewers and staff read quantities; the value column is the owner's. */
  canViewValues?: boolean;
}) {
  return (
    <>
      <div data-card-rows className="flex min-[900px]:hidden flex-col gap-2">
        {receipts.map((receipt) => (
          <ListCard
            key={receipt.id}
            href={`/receipts/${receipt.id}`}
            title={<span className="font-mono">{receipt.number}</span>}
            meta={`${receipt.supplier.name} · ${receipt.order.number}`}
            aside={formatShortDay(receipt.receivedAt)}
            figures={[
              { label: "Lines", value: receipt.lineCount },
              { label: "Photos", value: receipt.photoCount },
              ...(shortQuantity(receipt) > 0
                ? [
                    {
                      label: "Short",
                      value: formatQuantity(shortQuantity(receipt)),
                    },
                  ]
                : []),
              ...(canViewValues
                ? [
                    {
                      label: "Value",
                      value: formatMoney(
                        receipt.acceptedValue ?? "0",
                        currency,
                      ),
                    },
                  ]
                : []),
            ]}
            footer={receipt.receivedBy ?? undefined}
          />
        ))}
      </div>

      <ListCardSkeletons figures={canViewValues ? 3 : 2} />

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[900px]">
          <caption className="sr-only">
            Goods received receipts, with the purchase order, supplier, received
            date, receiver, line count, damaged or rejected quantities, cited
            photos and accepted value
          </caption>
          <TableHead>
            <tr>
              <Th>Receipt</Th>
              <Th>Order</Th>
              <Th>Supplier</Th>
              <Th>Received</Th>
              <Th>Receiver</Th>
              <Th align="right">Lines</Th>
              <Th align="right">Short</Th>
              <Th align="right">Photos</Th>
              {canViewValues ? <Th align="right">Value</Th> : null}
            </tr>
          </TableHead>
          <tbody data-rows>
            {receipts.map((receipt) => {
              const short = shortQuantity(receipt);
              return (
                <TableRow key={receipt.id} hover>
                  <Td>
                    <PendingLink
                      href={`/receipts/${receipt.id}`}
                      className="font-mono font-medium hover:text-accent"
                    >
                      {receipt.number}
                    </PendingLink>
                  </Td>
                  <Td className="font-mono text-[12px] text-ink-muted">
                    {receipt.order.number}
                  </Td>
                  <Td className="text-ink-muted">{receipt.supplier.name}</Td>
                  <Td className="text-ink-muted">
                    {formatMoment(receipt.receivedAt)}
                  </Td>
                  <Td className="text-ink-muted">
                    {receipt.receivedBy ?? "—"}
                  </Td>
                  <Td numeric className="text-ink-muted">
                    {receipt.lineCount}
                  </Td>
                  <Td
                    numeric
                    className={short > 0 ? "text-warning" : "text-ink-faint"}
                  >
                    {short > 0 ? (
                      <>
                        {formatQuantity(short)}
                        <span className="block text-[10.5px] font-sans text-ink-faint">
                          {shortBreakdown(receipt)}
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td
                    numeric
                    className={
                      receipt.photoCount > 0
                        ? "text-ink-muted"
                        : "text-ink-faint"
                    }
                  >
                    {receipt.photoCount > 0 ? receipt.photoCount : "—"}
                  </Td>
                  {canViewValues ? (
                    <Td numeric>
                      {formatMoney(receipt.acceptedValue ?? "0", currency)}
                    </Td>
                  ) : null}
                </TableRow>
              );
            })}
          </tbody>
          {/* Shown by `[data-busy="true"]` while a filter change is in flight, so
              the rows are replaced in place instead of the page. */}
          <tbody
            data-skeleton
            aria-hidden
            className="animate-pulse motion-reduce:animate-none"
          >
            {Array.from({ length: 8 }, (_, row) => (
              <TableRow key={row}>
                {Array.from({ length: canViewValues ? 9 : 8 }, (_, column) => (
                  <Td key={column}>
                    <span
                      className={`block h-3 rounded bg-line ${
                        column === 0 ? "w-24" : "w-10"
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
