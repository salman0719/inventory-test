import { formatMoney, formatQuantity, stockStatus } from "@/lib/product-input";
import type { ProductSummary } from "@/lib/products";
import { ListCardSkeletons } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { ListCard } from "../list-card";
import { PanelLink } from "../panel-link";
import { StatusChip, StatusLabel } from "./status-label";

/**
 * Dense product table (Direction C), with a card per product below 600px.
 *
 * Selecting a row loads the detail panel through the URL, so the list itself stays
 * a server component and the selection survives a reload. On a phone the table's
 * columns are wider than the screen, so the same records render as cards and the
 * whole card is the link.
 */
export function ProductTable({
  products,
  currency,
  rowHref,
  canViewValues = true,
}: {
  products: ProductSummary[];
  currency: string;
  /** The panel's URL for one row, carrying the current filters and page. */
  rowHref: (productId: string) => string;
  /** Viewers do not receive cost prices. */
  canViewValues?: boolean;
}) {
  return (
    <>
      <div data-card-rows className="flex min-[900px]:hidden flex-col gap-2">
        {products.map((product) => (
          <ListCard
            key={product.id}
            href={rowHref(product.id)}
            title={
              <>
                {product.name}
                {product.isArchived ? (
                  <Badge
                    tone="neutral"
                    variant="tag"
                    className="ml-2 align-middle"
                  >
                    Archived
                  </Badge>
                ) : null}
              </>
            }
            meta={
              <>
                <span className="font-mono">{product.sku}</span>
                {" · "}
                {product.categoryName ?? "—"}
              </>
            }
            badge={
              <StatusChip
                status={stockStatus(product.onHand, product.reorderLevel)}
              />
            }
            figures={[
              {
                label: "On hand",
                value: `${formatQuantity(product.onHand)} ${product.unitOfMeasure}`,
              },
              {
                label: "Reorder",
                value: formatQuantity(product.reorderLevel),
              },
              ...(canViewValues
                ? [
                    {
                      label: "Cost",
                      value: formatMoney(product.costPrice ?? "0", currency),
                    },
                  ]
                : []),
            ]}
          />
        ))}
      </div>

      <ListCardSkeletons figures={canViewValues ? 3 : 2} />

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[680px]">
          <caption className="sr-only">
            Products, with SKU, category, on hand, reorder level, cost and stock
            status
          </caption>
          <TableHead>
            <tr>
              <Th>Product</Th>
              <Th>Category</Th>
              <Th align="right">On hand</Th>
              <Th align="right">Reorder</Th>
              {canViewValues ? <Th align="right">Cost</Th> : null}
              <Th>Status</Th>
            </tr>
          </TableHead>
          <tbody data-rows>
            {products.map((product) => {
              const status = stockStatus(product.onHand, product.reorderLevel);
              return (
                <TableRow key={product.id} hover>
                  <Td className="border-l-2 border-transparent">
                    {/* The open row is marked by the link's own state, because the
                        panel opens without a page render. */}
                    <PanelLink
                      href={rowHref(product.id)}
                      className="font-medium hover:text-accent"
                    >
                      {product.name}
                    </PanelLink>
                    <span className="ml-2 font-mono text-[11px] text-ink-faint">
                      {product.sku}
                    </span>
                    {product.isArchived ? (
                      <Badge tone="neutral" variant="tag" className="ml-2">
                        Archived
                      </Badge>
                    ) : null}
                  </Td>
                  <Td className="text-ink-muted">
                    {product.categoryName ?? "—"}
                  </Td>
                  <Td numeric>{formatQuantity(product.onHand)}</Td>
                  <Td numeric className="text-ink-muted">
                    {formatQuantity(product.reorderLevel)}
                  </Td>
                  {canViewValues ? (
                    <Td numeric>
                      {formatMoney(product.costPrice ?? "0", currency)}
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
