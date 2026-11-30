import type { ComponentProps, ReactNode } from "react";

/**
 * One table shape for the whole app.
 *
 * Thirteen screens wrote their own table: the identical `TH` and `TD` strings in
 * nine files, three padding recipes, a tinted header on some screens and a ruled
 * one on others, and `text-right font-mono` retyped on every quantity cell. A
 * table's rules, header and alignment are now one edit here, not thirteen.
 *
 * Two limits, both deliberate:
 *
 * - Width is not in the base. A list that scrolls sideways below 900 px keeps its
 *   own `min-w-[Npx]`, which is data about that screen rather than shape.
 * - `className` is for colour and emphasis (`text-ink-muted`, `font-mono`), not for
 *   padding. There is no class-merge utility in this repo, so two padding
 *   utilities would resolve by Tailwind's order rather than by intent; a screen
 *   that genuinely needs another density gets a size here.
 */
export type TableSize = "md" | "sm";
export type CellAlign = "left" | "right";

const SIZES: Record<TableSize, string> = {
  md: "text-[13px]",
  sm: "text-[12px]",
};

/** The frame. A `caption` belongs inside it, so the table is still named. */
export function Table({
  size = "md",
  className,
  children,
  ...rest
}: ComponentProps<"table"> & { size?: TableSize }) {
  return (
    <table
      {...rest}
      className={["w-full border-collapse", SIZES[size], className]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </table>
  );
}

/**
 * The one header band: tinted and ruled the same way on every screen. The row is
 * the caller's, so a screen can put a checkbox or a second line in a heading.
 */
export function TableHead({ children }: { children: ReactNode }) {
  return <thead className="border-b border-line bg-panel">{children}</thead>;
}

const TH =
  "px-2.5 py-1.5 text-left text-[10px] font-medium uppercase tracking-[0.07em] text-ink-muted";

/** A column heading. `align` follows the column's numbers. */
export function Th({
  align = "left",
  className,
  scope = "col",
  ...rest
}: ComponentProps<"th"> & { align?: CellAlign }) {
  return (
    <th
      {...rest}
      scope={scope}
      className={[TH, align === "right" ? "text-right" : "", className]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

const TD = "px-2.5 py-1.5 align-middle";

/**
 * A body cell. `numeric` is the quantity and money shape — right-aligned and
 * monospaced — so digits line up down a column without every call site saying so.
 */
export function Td({
  align = "left",
  numeric = false,
  className,
  ...rest
}: ComponentProps<"td"> & { align?: CellAlign; numeric?: boolean }) {
  return (
    <td
      {...rest}
      className={[
        TD,
        numeric ? "font-mono" : "",
        align === "right" || numeric ? "text-right" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

/**
 * A row. `hover` marks a row that opens something: a tint is the only cue a table
 * row can give before it is clicked.
 */
export function TableRow({
  hover = false,
  className,
  ...rest
}: ComponentProps<"tr"> & { hover?: boolean }) {
  return (
    <tr
      {...rest}
      className={[
        "border-b border-line last:border-b-0",
        hover ? "hover:bg-panel" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}
