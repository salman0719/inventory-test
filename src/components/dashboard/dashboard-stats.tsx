import { PendingLink } from "@/components/pending-link";
import { formatMoney } from "@/lib/product-input";
import type { DashboardSummary } from "@/lib/dashboard";

/**
 * The five figures a cafe owner checks first. Each card is the link into the screen
 * that explains it, so a number that looks wrong is one click from its detail.
 */
export function DashboardStats({
  summary,
  currency,
  canViewValues = true,
}: {
  summary: DashboardSummary;
  currency: string;
  /** Viewers see counts, never cost or value. */
  canViewValues?: boolean;
}) {
  const attention = summary.lowCount + summary.outCount;

  return (
    <section
      aria-label="Summary figures"
      className="grid grid-cols-2 gap-2 min-[600px]:grid-cols-3 min-[900px]:flex min-[900px]:gap-px min-[900px]:overflow-hidden min-[900px]:rounded min-[900px]:border min-[900px]:border-line min-[900px]:bg-line max-[599px]:[&>*:last-child:nth-child(odd)]:col-span-2"
    >
      <Stat
        href="/products"
        label="Products"
        value={String(summary.products)}
        note={summary.products === 1 ? "active product" : "active products"}
      />
      {canViewValues ? (
        <Stat
          href="/inventory"
          label="Stock value"
          value={formatMoney(summary.stockValue ?? "0", currency)}
          note="at cost, on hand"
        />
      ) : null}
      <Stat
        href="/inventory?sort=low"
        label="Low or out"
        value={String(attention)}
        note={`${summary.outCount} out · ${summary.lowCount} low`}
        tone={attention > 0 ? "warning" : "plain"}
      />
      <Stat
        href="/purchase-orders?status=open"
        label="Open orders"
        value={String(summary.openOrders)}
        note={
          canViewValues
            ? `${formatMoney(summary.onOrderValue ?? "0", currency)} on order`
            : "awaiting delivery"
        }
      />
      <Stat
        href="/suppliers"
        label="Suppliers"
        value={String(summary.suppliers)}
        note={summary.suppliers === 1 ? "active supplier" : "active suppliers"}
      />
    </section>
  );
}

function Stat({
  href,
  label,
  value,
  note,
  tone = "plain",
}: {
  href: string;
  label: string;
  value: string;
  note: string;
  tone?: "plain" | "warning";
}) {
  return (
    <PendingLink
      href={href}
      className="flex min-h-[74px] flex-col justify-center rounded border border-line bg-surface px-3 py-2 hover:border-accent min-[900px]:min-w-0 min-[900px]:flex-1 min-[900px]:rounded-none min-[900px]:border-0 min-[900px]:hover:bg-panel"
    >
      <span className="text-label uppercase text-ink-muted">{label}</span>
      <span
        className={`font-mono font-[550] text-[20px] leading-tight tracking-[-0.025em] ${
          tone === "warning" ? "text-warning" : "text-ink"
        }`}
      >
        {value}
      </span>
      <span className="text-[10.5px] text-ink-faint">{note}</span>
    </PendingLink>
  );
}
