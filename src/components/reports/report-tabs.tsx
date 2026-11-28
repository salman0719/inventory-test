import { PendingLink } from "@/components/pending-link";
import {
  REPORT_VIEWS,
  REPORT_VIEW_LABELS,
  type ReportView,
} from "@/lib/report-input";

/**
 * Every tab has its own filters, so switching starts a fresh view: carrying one
 * report's search into another would show a confusing empty table.
 *
 * Activity keeps its own URL — it is a feed with a cursor rather than a query with
 * a page number — but it is a tab here, so the row stays put when an operator
 * follows a change from Reports into the log.
 *
 * The six tabs fit one wrapped row on a desk. Below 600px they are a two-column
 * grid at a full touch height rather than a wrapping row that leaves the last tab
 * alone beside a half-empty panel.
 */
export function ReportTabs({ view }: { view: ReportView }) {
  return (
    <nav
      aria-label="Reports"
      className="grid grid-cols-2 gap-1 rounded border border-line bg-panel p-1 min-[600px]:flex min-[600px]:flex-wrap"
    >
      {REPORT_VIEWS.map((option) => {
        const active = option === view;
        return (
          <PendingLink
            key={option}
            href={
              option === "activity" ? "/activity" : `/reports?report=${option}`
            }
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-[44px] items-center justify-center rounded px-2.5 text-[12px] min-[600px]:min-h-[32px] min-[600px]:justify-start ${
              active
                ? "bg-accent-soft font-medium text-accent"
                : "text-ink-muted hover:bg-surface hover:text-ink"
            }`}
          >
            {REPORT_VIEW_LABELS[option]}
          </PendingLink>
        );
      })}
    </nav>
  );
}
