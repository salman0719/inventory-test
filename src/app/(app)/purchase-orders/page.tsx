import { ResultsBusy } from "@/components/results-busy";
import { NoBusinessNotice } from "@/components/no-business-notice";
import { PanelGrid, PanelProvider } from "@/components/panel-host";
import { PageHeader } from "@/components/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PurchaseOrderFilters } from "@/components/purchase-orders/purchase-order-filters";
import { OrderPanelColumn } from "@/components/purchase-orders/order-panel-column";
import { PurchaseOrderTable } from "@/components/purchase-orders/purchase-order-table";
import { getActiveBusiness } from "@/lib/businesses";
import { canManageOrders, canSeePrices } from "@/lib/permissions";
import { formatMoney } from "@/lib/product-input";
import { parseOrderFilter } from "@/lib/purchase-order-input";
import { getPurchaseOrdersPage } from "@/lib/purchase-orders";
import { getSessionUser } from "@/lib/session";

type SearchParams = Record<string, string | string[] | undefined>;

function single(params: SearchParams, key: string): string {
  const value = params[key];
  return typeof value === "string" ? value : "";
}

/**
 * Purchase orders: one list, one open order per supplier, and the receiving panel
 * beside the row being worked on.
 *
 * The list's state lives in the URL; the open order does too, but its panel is
 * fetched by the panel itself (`/api/purchase-orders/panel`) — including the draft
 * editor's options and the receipt's idempotency key — so a row click never re-runs
 * this list.
 */
export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const user = await getSessionUser();
  if (!user) return null;

  const { active } = await getActiveBusiness(user.id);
  if (!active) return <NoBusinessNotice />;

  const q = single(params, "q").slice(0, 80);
  const filter = parseOrderFilter(single(params, "status"));
  const selectedId = single(params, "order");
  const creating = single(params, "new") === "true";
  const editing = single(params, "edit") === "true";
  const saved = single(params, "saved");
  const canViewValues = canSeePrices(active.role);
  const canManage = canManageOrders(active.role);

  // One transaction for the filtered list and the counts above it.
  const { orders, summary } = await getPurchaseOrdersPage(user.id, active.id, {
    search: q,
    status: filter === "all" ? "" : filter,
    canSeePrices: canViewValues,
  });

  const filtered = q !== "" || filter !== "all";

  function hrefFor(overrides: Record<string, string | undefined>): string {
    const values: Record<string, string | undefined> = {
      q: q || undefined,
      status: filter === "all" ? undefined : filter,
      order: selectedId || undefined,
      new: creating ? "true" : undefined,
      edit: editing ? "true" : undefined,
      saved: saved || undefined,
      ...overrides,
    };
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
      if (value) search.set(key, value);
    }
    const query = search.toString();
    return query ? `/purchase-orders?${query}` : "/purchase-orders";
  }

  return (
    <PanelProvider initialHref={hrefFor({})}>
      <section className="flex flex-col gap-4">
        <PageHeader
          title="Purchase orders"
          summary={
            <>
              {filtered
                ? `${orders.length} match these filters`
                : `${summary.total} order${summary.total === 1 ? "" : "s"}`}{" "}
              · {summary.awaiting} awaiting delivery
              {canViewValues ? (
                <>
                  {" "}
                  ·{" "}
                  {formatMoney(
                    summary.onOrderValue ?? "0",
                    active.currencyCode,
                  )}{" "}
                  on order
                </>
              ) : null}{" "}
              · {active.name}
            </>
          }
          actions={
            canManage ? (
              <>
                <ButtonLink href="/reorder" variant="secondary">
                  Reorder
                </ButtonLink>
                {creating ? null : (
                  <ButtonLink
                    panel
                    href={hrefFor({
                      new: "true",
                      order: undefined,
                      edit: undefined,
                      saved: undefined,
                    })}
                    variant="primary"
                  >
                    New order
                  </ButtonLink>
                )}
              </>
            ) : undefined
          }
        />

        <ResultsBusy>
          <PurchaseOrderFilters q={q} status={filter} />

          <PanelGrid panel={<OrderPanelColumn />} label="Order details">
            <div className="flex min-w-0 flex-col gap-3">
              {orders.length > 0 ? (
                <PurchaseOrderTable
                  orders={orders}
                  currency={active.currencyCode}
                  // A row click replaces whatever the panel was showing, so the
                  // create and edit flags must not survive into the new href: left
                  // in, `new=true` would win over `order` and reopen the blank
                  // editor instead of the order the person clicked.
                  rowHref={(orderId) =>
                    hrefFor({
                      order: orderId,
                      new: undefined,
                      edit: undefined,
                      saved: undefined,
                    })
                  }
                  canViewValues={canViewValues}
                />
              ) : (
                <Notice
                  title={
                    filtered
                      ? "No orders match those filters"
                      : "No purchase orders yet"
                  }
                  action={
                    filtered ? (
                      <ButtonLink href="/purchase-orders">
                        Clear filters
                      </ButtonLink>
                    ) : canManage ? (
                      <ButtonLink panel href={hrefFor({ new: "true" })}>
                        New order
                      </ButtonLink>
                    ) : undefined
                  }
                >
                  {filtered
                    ? "Clear the filters, or search for a different order number or supplier."
                    : "Create an order for one supplier, then receive it in full or in parts as deliveries arrive."}
                </Notice>
              )}

              {orders.length === 100 ? (
                <p className="text-[11.5px] text-ink-faint">
                  Showing the 100 most recent orders. Filter by status or search
                  to narrow the list.
                </p>
              ) : null}
            </div>
          </PanelGrid>
        </ResultsBusy>
      </section>
    </PanelProvider>
  );
}
