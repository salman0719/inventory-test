import { NoBusinessNotice } from "@/components/no-business-notice";
import { PageHeader } from "@/components/page-header";
import { ReceiptFilters } from "@/components/receipts/receipt-filters";
import { ReceiptsTable } from "@/components/receipts/receipts-table";
import { ResultsBusy } from "@/components/results-busy";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getActiveBusiness } from "@/lib/businesses";
import { canSeePrices } from "@/lib/permissions";
import {
  normalizeReceiptRange,
  parseReceiptDate,
  parseReceiptSupplier,
} from "@/lib/receipt-input";
import { getReceiptsPage } from "@/lib/receipts";
import { getSessionUser } from "@/lib/session";

type SearchParams = Record<string, string | string[] | undefined>;

function single(params: SearchParams, key: string): string {
  const value = params[key];
  return typeof value === "string" ? value : "";
}

/**
 * Every delivery that was written down, newest first (R3).
 *
 * It is its own route rather than a tab on the purchase orders list: an order is
 * work still to do and a receipt is paper already issued, and the two are asked
 * for by different numbers — the order number from the supplier's confirmation,
 * the receipt number from the driver's docket.
 *
 * The layout is the URL's: filters, then one link per receipt to the document,
 * which is where printing happens. Nothing here prints.
 */
export default async function ReceiptsPage({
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
  const supplierId = parseReceiptSupplier(single(params, "supplier"));
  const range = normalizeReceiptRange(
    parseReceiptDate(single(params, "from")),
    parseReceiptDate(single(params, "to")),
  );
  const canViewValues = canSeePrices(active.role);

  const { receipts, suppliers } = await getReceiptsPage(user.id, active.id, {
    search: q,
    supplierId,
    from: range.from,
    to: range.to,
    canSeePrices: canViewValues,
  });

  const filtered =
    q !== "" || supplierId !== "" || range.from !== "" || range.to !== "";

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Receipts"
        summary={
          <>
            {filtered
              ? `${receipts.length} match these filters`
              : `${receipts.length} receipt${receipts.length === 1 ? "" : "s"}`}{" "}
            · {active.name}
          </>
        }
      />

      <ResultsBusy>
        <ReceiptFilters
          q={q}
          supplierId={supplierId}
          from={range.from}
          to={range.to}
          suppliers={suppliers}
        />

        {receipts.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-3">
            <ReceiptsTable
              receipts={receipts}
              currency={active.currencyCode}
              canViewValues={canViewValues}
            />
            {receipts.length === 100 ? (
              <p className="text-[11.5px] text-ink-faint">
                Showing the 100 most recent receipts. Narrow the range or search
                to find an older one.
              </p>
            ) : null}
          </div>
        ) : (
          <Notice
            title={
              filtered ? "No receipts match those filters" : "No receipts yet"
            }
            action={
              filtered ? (
                <ButtonLink href="/receipts">Clear filters</ButtonLink>
              ) : (
                <ButtonLink href="/purchase-orders">Purchase orders</ButtonLink>
              )
            }
          >
            {filtered
              ? "Clear the filters, or search for a different receipt number, order or supplier."
              : "A receipt is issued each time a delivery is received. Open an order that is awaiting delivery to receive one."}
          </Notice>
        )}
      </ResultsBusy>
    </section>
  );
}
