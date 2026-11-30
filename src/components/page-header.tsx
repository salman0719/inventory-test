import type { ReactNode } from "react";

/**
 * One header for every screen: a title block, an optional lead line, and an
 * actions slot.
 *
 * Products used to put four actions in a bare right-aligned row with no wrapping
 * rule, so two labels broke onto a second line at 320 px; Suppliers pushed Import
 * right but left the primary action to fall under it on the left. Both now hand
 * the same slot the same list, in visual order with the primary action last, so
 * every screen starts its content at the same place.
 *
 * `size` is the surface, not a density knob: `sm` is a 14 px title inside an auth
 * or approval panel, `md` the 15 px app screen and `lg` the 17 px admin chrome.
 * Those were three hand-written `h1` recipes; they differ because the surfaces
 * do, and nowhere else. `description` is the lead sentence some screens put
 * under the title row rather than beside it.
 *
 * Below 400 px an action is half the row, so four become a 2 × 2 grid, two stay on
 * one row and a single action fills the row. That rule lives on the slot, not on
 * each button, so the buttons themselves come from `ui/button`. From 400 px up the
 * slot sits at the right of the title.
 */
export type PageHeaderSize = "sm" | "md" | "lg";

const TITLES: Record<PageHeaderSize, string> = {
  sm: "text-[14px] font-semibold",
  md: "text-[15px] font-semibold tracking-tight",
  lg: "text-[17px] font-semibold tracking-tight",
};

export function PageHeader({
  eyebrow,
  title,
  summary,
  description,
  actions,
  size = "md",
}: {
  /**
   * Only where the screen really sits under a parent section — Dashboard and
   * Reports. It is one line, and every other screen skips it.
   */
  eyebrow?: ReactNode;
  title: ReactNode;
  /** The count and the business, on the title's line and wrapping under it. */
  summary?: ReactNode;
  /** A lead sentence under the title row, when the screen has one. */
  description?: ReactNode;
  /** In visual order, primary action last. */
  actions?: ReactNode;
  size?: PageHeaderSize;
}) {
  return (
    <header className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-[15rem]">
          {eyebrow ? (
            <p className="text-[10px] uppercase tracking-[0.08em] text-ink-muted">
              {eyebrow}
            </p>
          ) : null}
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h1 className={TITLES[size]}>{title}</h1>
            {summary ? (
              <p className="text-[12px] text-ink-muted">{summary}</p>
            ) : null}
          </div>
        </div>

        {actions ? (
          <div className="flex flex-wrap items-center gap-2 max-[399px]:w-full max-[399px]:[&>*]:basis-[calc(50%_-_0.25rem)] max-[399px]:[&>*:last-child]:grow min-[400px]:ml-auto">
            {actions}
          </div>
        ) : null}
      </div>

      {description ? (
        <p className="text-[12px] text-ink-muted">{description}</p>
      ) : null}
    </header>
  );
}
