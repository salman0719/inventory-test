import type { SupplierSummary } from "@/lib/suppliers";
import { ListCardSkeletons } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { ListCard } from "../list-card";
import { PanelLink } from "../panel-link";

/**
 * Dense supplier table, with a card per supplier below 600px.
 *
 * Selecting a row opens its panel through the URL. The card carries the contact
 * and the phone the table hides off-screen on a phone, and the whole card is the
 * link, so the name is not the only target.
 */
export function SupplierTable({
  suppliers,
  hrefFor,
}: {
  suppliers: SupplierSummary[];
  hrefFor: (supplierId: string) => string;
}) {
  return (
    <>
      <div data-card-rows className="flex min-[900px]:hidden flex-col gap-2">
        {suppliers.map((supplier) => (
          <ListCard
            key={supplier.id}
            href={hrefFor(supplier.id)}
            title={supplier.name}
            meta={
              [supplier.contactName, supplier.phone]
                .filter(Boolean)
                .join(" · ") ||
              supplier.email ||
              "—"
            }
            badge={
              <Badge tone={supplier.isArchived ? "neutral" : "success"} dot>
                {supplier.isArchived ? "Archived" : "Active"}
              </Badge>
            }
            figures={[{ label: "Products", value: supplier.productCount }]}
          />
        ))}
      </div>

      <ListCardSkeletons figures={2} />

      <div className="hidden overflow-x-auto rounded border border-line bg-surface min-[900px]:block">
        <Table className="min-w-[620px]">
          <caption className="sr-only">
            Suppliers, with contact details and the number of products they
            supply
          </caption>
          <TableHead>
            <tr>
              <Th>Supplier</Th>
              <Th>Contact</Th>
              <Th>Phone</Th>
              <Th align="right">Products</Th>
            </tr>
          </TableHead>
          <tbody data-rows>
            {suppliers.map((supplier) => {
              return (
                <TableRow key={supplier.id} hover>
                  <Td className="border-l-2 border-transparent">
                    {/* The open row is marked by the link's own state, because the
                        panel opens without a page render. */}
                    <PanelLink
                      href={hrefFor(supplier.id)}
                      className="font-medium hover:text-accent"
                    >
                      {supplier.name}
                    </PanelLink>
                    {supplier.isArchived ? (
                      <Badge tone="neutral" variant="tag" className="ml-2">
                        Archived
                      </Badge>
                    ) : null}
                    {supplier.email ? (
                      <div className="text-[11px] text-ink-faint">
                        {supplier.email}
                      </div>
                    ) : null}
                  </Td>
                  <Td className="text-ink-muted">
                    {supplier.contactName ?? "—"}
                  </Td>
                  <Td className="font-mono text-[12px] text-ink-muted">
                    {supplier.phone ?? "—"}
                  </Td>
                  <Td numeric>{supplier.productCount}</Td>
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
                {Array.from({ length: 4 }, (_, column) => (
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
