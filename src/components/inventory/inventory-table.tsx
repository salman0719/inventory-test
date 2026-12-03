import { formatMoney, formatQuantity, stockStatus } from "@/lib/product-input";
import type { InventoryItem } from "@/lib/stock";
import { StatusChip, StatusLabel } from "@/components/products/status-label";
import { ListCardSkeletons } from "@/components/skeletons";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { ListCard } from "../list-card";
import { PanelLink } from "../panel-link";

/**
 * Dense inventory table (Direction C), with a card per product below 600px.
 *
 * The status word is the same dot-and-word label the product list uses, so "low"
 * means the same thing on both screens. The card leads with on hand, because the
 * question on this screen is how much is left.
 */
export function InventoryTable({
  items,
  currency,
  rowHref,
  canViewValues = true,
}: {
  items: InventoryItem[];
  currency: string;
  rowHref: (productId: string) => string;
  /** Viewers do not receive stock value. */
  canViewValues?: boolean;
}) {
  return (
    <>
      <div data-card-rows className="flex min-[900px]:hidden flex-col gap-2">
        {items.map((item) => {
          const status = stockStatus(item.onHand, item.reorderLevel);
          return (
            <ListCard
              key={item.id}
              href={rowHref(item.id)}
              title={item.name}
              meta={
                <>
                  <span className="font-mono">{item.sku}</span>
                  {" · "}
                  {item.categoryName ?? "—"}
                </>
              }
              badge={<StatusChip status={status} />}
              figures={[
                {
                  label: "On hand",
                  value: (
                    <span
                      className={
                        status === "out"
                          ? "text-danger"
                          : status === "low"
                            ? "text-warning"
                            : undefined
                      }
                    >
                      {formatQuantity(item.onHand)} {item.unitOfMeasure}
                    </span>
                  ),
                },
                {
                  label: "Reorder",
                  value: formatQuantity(item.reorderLevel),
                },
                ...(canViewValues
                  ? [
                      {
                        label: "Value",
                        value: formatMoney(item.stockValue ?? "0", currency),
                      },
                    ]
                  : []),
              ]}
            />
          );
        })}
      </div>

      <ListCardSkeletons figures={canViewValues ? 3 : 2} />

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[700px]">
          <caption className="sr-only">
            Inventory, with on-hand quantity, reorder level, stock value and
            status
          </caption>
          <TableHead>
            <tr>
              <Th>Product</Th>
              <Th>Category</Th>
              <Th align="right">On hand</Th>
              <Th align="right">Reorder</Th>
              {canViewValues ? <Th align="right">Value at cost</Th> : null}
              <Th>Status</Th>
            </tr>
          </TableHead>
          <tbody data-rows>
            {items.map((item) => {
              const status = stockStatus(item.onHand, item.reorderLevel);
              return (
                <TableRow key={item.id} hover>
                  <Td className="border-l-2 border-transparent">
                    {/* The open row is marked by the link's own state, because the
                        panel opens without a page render. */}
                    <PanelLink
                      href={rowHref(item.id)}
                      className="font-medium hover:text-accent"
                    >
                      {item.name}
                    </PanelLink>
                    <span className="ml-2 font-mono text-[11px] text-ink-faint">
                      {item.sku}
                    </span>
                  </Td>
                  <Td className="text-ink-muted">{item.categoryName ?? "—"}</Td>
                  <Td numeric>
                    {formatQuantity(item.onHand)}
                    <span className="ml-1 text-[11px] text-ink-faint">
                      {item.unitOfMeasure}
                    </span>
                  </Td>
                  <Td numeric className="text-ink-muted">
                    {formatQuantity(item.reorderLevel)}
                  </Td>
                  {canViewValues ? (
                    <Td numeric>
                      {formatMoney(item.stockValue ?? "0", currency)}
                    </Td>
                  ) : null}
                  <Td className="text-ink-muted">
                    <StatusLabel status={status} />
                  </Td>
                </TableRow>
              );
            })}
          </tbody>
          {/* Shown by `[data-busy="true"]` while a page or filter change is in
              flight, so the rows are replaced in place instead of the page. */}
          <tbody
            data-skeleton
            aria-hidden
            className="animate-pulse motion-reduce:animate-none"
          >
            {Array.from({ length: 8 }, (_, row) => (
              <TableRow key={row}>
                {Array.from({ length: canViewValues ? 6 : 5 }, (_, column) => (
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
