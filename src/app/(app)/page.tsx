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

  const canViewValues = active.role !== "viewer";

  const { summary, attention, movements, activity } = await getDashboard(
    user.id,
    active.id,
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

      {summary.products === 0 ? (
        <Notice
          title="No products yet"
          action={<ButtonLink href="/products">Open products</ButtonLink>}
        >
          Add products and their opening stock, and this page will show what is
          low, what is on order and what moved.
        </Notice>
      ) : (
        <AttentionTable
          items={attention}
          total={summary.lowCount + summary.outCount}
          limit={ATTENTION_LIMIT}
        />
      )}

      <RecentMovements movements={movements} />

      <RecentActivity entries={activity} />
    </div>
  );
}
