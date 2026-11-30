import type { ComponentProps } from "react";

/**
 * One checkbox for the whole app.
 *
 * The tick was written four ways: 14 px in the reorder tables, 20 px in the same
 * group's phone rows, 16 px in both filter bars, and the browser default beside
 * the import workbenches' options. Only the reorder boxes named the accent, so
 * the filters and the import options ticked in the browser's own blue.
 *
 * `sm` is the table cell, `md` the box beside a label and `lg` the one inside a
 * phone row, where the tap target is the label around it. The 44 px floor below
 * 900 px comes from `globals.css`, which matches a label that holds a checkbox
 * and leaves the box's own height alone.
 */
export type CheckboxSize = "sm" | "md" | "lg";

const BASE = "accent-accent disabled:opacity-40";

const SIZES: Record<CheckboxSize, string> = {
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};

export function Checkbox({
  size = "md",
  className,
  ...rest
}: Omit<ComponentProps<"input">, "type" | "size"> & { size?: CheckboxSize }) {
  return (
    <input
      {...rest}
      type="checkbox"
      className={[BASE, SIZES[size], className].filter(Boolean).join(" ")}
    />
  );
}
