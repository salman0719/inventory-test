import type { ReactNode } from "react";
import { PanelLink } from "./panel-link";

type CardContent = {
  title: ReactNode;
  /** The identifying second line: SKU and category, contact, supplier and date. */
  meta?: ReactNode;
  /** The status chip, at the right of the title block. */
  badge?: ReactNode;
  /** The right-hand context when status does not apply, such as a movement's date. */
  aside?: ReactNode;
  figures: { label: string; value: ReactNode }[];
  /** A quiet line under the figures, for a supplier or a reason. */
  footer?: ReactNode;
};

/**
 * The card's three bands: the head, the figure grid and the quiet footer,
 * shared by both cards below.
 */
export function CardBody({
  title,
  meta,
  badge,
  aside,
  figures,
  footer,
}: CardContent) {
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0">
          <div className="text-[13.5px] leading-tight font-semibold">
            {title}
          </div>
          {meta ? (
            <div className="mt-0.5 truncate text-[10.5px] text-ink-faint">
              {meta}
            </div>
          ) : null}
        </div>
        {badge ? <div className="ml-auto shrink-0 pl-1">{badge}</div> : null}
        {aside ? (
          <div className="ml-auto shrink-0 pl-1 font-mono text-[11px] whitespace-nowrap text-ink-faint">
            {aside}
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px] text-ink-muted">
        {figures.map((figure) => (
          <div
            key={figure.label}
            className="flex min-w-0 items-baseline justify-between gap-2"
          >
            <span className="shrink-0 whitespace-nowrap">{figure.label}</span>
            <b className="min-w-0 text-right font-mono text-[12.5px] font-medium break-words text-ink">
              {figure.value}
            </b>
          </div>
        ))}
      </div>
      {footer ? (
        <div className="truncate text-[11px] text-ink-faint">{footer}</div>
      ) : null}
    </>
  );
}

/**
 * One record as a card, for the phone.
 *
 * Direction C's table is the desktop list. Below 900px its columns are 60–300px
 * outside the viewport, so the phone gets a card per record instead: the whole
 * card is the link, the record's identity sits above, its status where the eye
 * lands, and every figure the table's columns carry is visible without a gesture.
 *
 * The shape is the one chosen in `local/prototypes/mobile/lists`: title block,
 * tinted status chip, and labelled figures on a fixed two-column grid, so the
 * figure columns line up from card to card down the list. An odd count leaves
 * its last figure in one half rather than stretching it across both.
 */
export function ListCard({
  href,
  title,
  meta,
  badge,
  aside,
  figures,
  footer,
}: CardContent & { href: string }) {
  return (
    <PanelLink
      href={href}
      className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3 active:bg-panel data-[panel-active=true]:border-accent data-[panel-active=true]:bg-accent-soft"
    >
      <CardBody
        title={title}
        meta={meta}
        badge={badge}
        aside={aside}
        figures={figures}
        footer={footer}
      />
    </PanelLink>
  );
}

/**
 * The same card for a row that is not a link, such as a report line or a
 * stocktake count. Read-only figures only; controls stay in the owning form.
 */
export function DataCard({
  title,
  meta,
  badge,
  aside,
  figures,
  footer,
}: CardContent) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3">
      <CardBody
        title={title}
        meta={meta}
        badge={badge}
        aside={aside}
        figures={figures}
        footer={footer}
      />
    </div>
  );
}
