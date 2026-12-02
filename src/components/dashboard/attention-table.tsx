import { PendingLink } from "@/components/pending-link";
import { ListCard } from "@/components/list-card";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { formatQuantity, stockStatus } from "@/lib/product-input";
import type { AttentionItem } from "@/lib/dashboard";
import { StatusChip, StatusLabel } from "@/components/products/status-label";

/**
 * Out of stock first, then low, because that is the order in which they stop
 * service. On order sits next to on hand so the reader can tell whether a shortage
 * is already being fixed.
 */
export function AttentionTable({
  items,
  total,
  limit,
}: {
  items: AttentionItem[];
  total: number;
  limit: number;
}) {
  return (
    <div className="rounded border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2">
        <h2 className="text-section uppercase tracking-[0.07em] text-ink-muted">
          Needs attention
        </h2>
        <p className="text-[11px] text-ink-faint">
          {total} product{total === 1 ? "" : "s"} at or below the reorder level
        </p>
        <PendingLink
          href="/inventory"
          className="ml-auto inline-flex min-h-[36px] items-center text-[11px] font-medium text-accent hover:underline"
        >
          Open inventory
        </PendingLink>
      </div>

      {items.length === 0 ? (
        <div className="px-3 py-8 text-center">
          <p className="text-[13px] font-medium">Nothing needs attention</p>
          <p className="mx-auto mt-1 max-w-[46ch] text-[12px] text-ink-muted">
            Every active product is above its reorder level. New shortages
            appear here as soon as stock crosses it.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 p-2 min-[900px]:hidden">
            {items.map((item) => {
              const status = stockStatus(item.onHand, item.reorderLevel);
              return (
                <ListCard
                  key={item.id}
                  href={`/inventory?product=${item.id}`}
                  title={item.name}
                  meta={item.sku}
                  badge={<StatusChip status={status} />}
                  figures={[
                    {
                      label: "On hand",
                      value: `${formatQuantity(item.onHand)} ${item.unitOfMeasure}`,
                    },
                    {
                      label: "Reorder",
                      value: formatQuantity(item.reorderLevel),
                    },
                    {
                      label: "On order",
                      value:
                        Number(item.onOrder) > 0
                          ? formatQuantity(item.onOrder)
                          : "—",
                    },
                  ]}
                  footer={`Supplier ${item.supplierName ?? "—"}`}
                />
              );
            })}
          </div>

          <div className="hidden overflow-x-auto min-[900px]:block">
            <Table className="min-w-[600px]">
              <caption className="sr-only">
                Products out of stock or at their reorder level, with on-hand,
                reorder level, quantity on order and supplier
              </caption>
              <TableHead>
                <tr>
                  <Th>Product</Th>
                  <Th align="right">On hand</Th>
                  <Th align="right">Reorder</Th>
                  <Th align="right">On order</Th>
                  <Th>Supplier</Th>
                  <Th>Status</Th>
                </tr>
              </TableHead>
              <tbody>
                {items.map((item) => {
                  const status = stockStatus(item.onHand, item.reorderLevel);
                  return (
                    <TableRow key={item.id} hover>
                      <Td className="border-l-2 border-transparent">
                        <PendingLink
                          href={`/inventory?product=${item.id}`}
                          className="font-medium hover:text-accent"
                        >
                          {item.name}
                        </PendingLink>
                        <span className="ml-2 font-mono text-[11px] text-ink-faint">
                          {item.sku}
                        </span>
                      </Td>
                      <Td numeric>
                        {formatQuantity(item.onHand)}
                        <span className="ml-1 text-[11px] text-ink-faint">
                          {item.unitOfMeasure}
                        </span>
                      </Td>
                      <Td numeric className="text-ink-muted">
                        {formatQuantity(item.reorderLevel)}
                      </Td>
                      <Td
                        numeric
                        className={
                          Number(item.onOrder) > 0
                            ? "text-accent"
                            : "text-ink-faint"
                        }
                      >
                        {Number(item.onOrder) > 0
                          ? formatQuantity(item.onOrder)
                          : "—"}
                      </Td>
                      <Td className="text-ink-muted">
                        {item.supplierName ?? "—"}
                      </Td>
                      <Td className="text-ink-muted">
                        <StatusLabel status={status} />
                      </Td>
                    </TableRow>
                  );
                })}
              </tbody>
            </Table>
          </div>
        </>
      )}

      {items.length > 0 && total > limit ? (
        <p className="border-t border-line px-3 py-1.5 text-[11px] text-ink-faint">
          Showing the {limit} most urgent of {total}.{" "}
          <PendingLink
            href="/inventory"
            className="font-medium text-accent hover:underline"
          >
            See the rest in inventory
          </PendingLink>
          .
        </p>
      ) : null}
    </div>
  );
}
