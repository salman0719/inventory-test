import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AttentionTable } from "@/components/dashboard/attention-table";
import { DashboardStats } from "@/components/dashboard/dashboard-stats";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { RecentMovements } from "@/components/dashboard/recent-movements";
import { NoBusinessNotice } from "@/components/no-business-notice";
import { PageHeader } from "@/components/page-header";
import { getActiveBusiness } from "@/lib/businesses";
import { ATTENTION_LIMIT, getDashboard } from "@/lib/dashboard";
import { canSeePrices } from "@/lib/permissions";
import { getSessionUser } from "@/lib/session";

/**
 * The dashboard answers three questions in order: how much stock is there and what
 * is it worth, what is about to run out, and what moved recently. Every figure is
 * read from the tables and the ledger, so it is never a separately stored number
 * that can drift.
 */
export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) return null;

  const { active } = await getActiveBusiness(user.id);
  if (!active) return <NoBusinessNotice />;

  const canViewValues = canSeePrices(active.role);

  const { summary, attention, movements, activity } = await getDashboard(
    user.id,
    active.id,
    canViewValues,
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow="Dashboard"
        title={active.name}
        summary={
          <>
            {active.businessType === "cafe" ? "Cafe" : "Retail"} ·{" "}
            {active.currencyCode} · Live from the catalogue, orders and stock
            ledger.
          </>
        }
      />

      <DashboardStats
        summary={summary}
        currency={active.currencyCode}
        canViewValues={canViewValues}
      />

      {/* Two independent columns, so each card sits directly under the one above it
          rather than in a shared grid row. Below 1100px the wrappers stop existing
          and order puts the cards back into reading order. */}
      <div className="flex flex-col gap-4 min-[1100px]:flex-row min-[1100px]:items-start">
        <div className="contents min-[1100px]:flex min-[1100px]:min-w-0 min-[1100px]:flex-[1.45] min-[1100px]:flex-col min-[1100px]:gap-4">
          {summary.products === 0 ? (
            <Notice
              title="No products yet"
              action={<ButtonLink href="/products">Open products</ButtonLink>}
            >
              Add products and their opening stock, and this page will show what
              is low, what is on order and what moved.
            </Notice>
          ) : (
            <AttentionTable
              items={attention}
              total={summary.lowCount + summary.outCount}
              limit={ATTENTION_LIMIT}
            />
          )}

          <div className="order-3 min-[1100px]:order-none">
            <RecentActivity entries={activity} />
          </div>
        </div>

        <div className="contents min-[1100px]:flex min-[1100px]:min-w-0 min-[1100px]:flex-1 min-[1100px]:flex-col">
          <div className="order-2 min-[1100px]:order-none">
            <RecentMovements movements={movements} />
          </div>
        </div>
      </div>
    </div>
  );
}
