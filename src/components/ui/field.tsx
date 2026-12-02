import type { ComponentProps, ReactNode } from "react";

/**
 * One field shape for the whole app.
 *
 * The same story as the button: seven files met the same form field with their
 * own class string, at 32, 36 and 40 px, and the label above it was an identical
 * constant typed out seven times. `Input`, `Select` and `Textarea` now own that
 * shape, and `Field` owns the label, the hint and the 1 px gap between them.
 *
 * Two deliberate limits:
 *
 * - No height in the class string. `globals.css` floors every control at 44 px
 *   below 900 px and fixes it at 30 px above, which is why a field is tappable
 *   on a phone and dense on a desktop whatever its size; a height here would be
 *   a copy of that rule that could never win.
 * - `w-full` is in the base and there is no class-merge utility in this repo, so
 *   a field that needs to be narrower caps itself with `max-w-*` rather than
 *   fighting the base with `w-24`. A control that should shrink to its text
 *   (a filter select on a desktop) uses the `min-[600px]:w-auto` pattern the
 *   filter bars already relied on.
 */
export type FieldSize = "sm" | "md" | "lg";

/** The small uppercase label every form puts above its control. */
export const labelClass = "text-label uppercase text-ink-muted";

/** A sentence under a field: what it is for, or what a blank means. */
export const hintClass = "text-[11px] text-ink-faint";

const BASE =
  "w-full rounded border border-line bg-surface text-ink outline-none focus:border-accent disabled:bg-panel disabled:text-ink-muted";

const SIZES: Record<FieldSize, string> = {
  sm: "px-2 text-[12px]",
  md: "px-2 text-[13px]",
  lg: "px-2.5 text-[13px]",
};

/** Multi-line fields carry their own padding instead of a fixed height. */
const TEXTAREA =
  "w-full rounded border border-line bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent disabled:bg-panel disabled:text-ink-muted";

/** The control shape alone, for a field that brings its own behaviour. */
export function fieldClass({
  size = "md",
  mono = false,
  className,
}: {
  size?: FieldSize;
  mono?: boolean;
  className?: string;
} = {}): string {
  return [BASE, SIZES[size], mono ? "font-mono" : "", className]
    .filter(Boolean)
    .join(" ");
}

/** A single-line text or number field. `mono` marks a code or a quantity. */
export function Input({
  size = "md",
  mono = false,
  className,
  ...rest
}: Omit<ComponentProps<"input">, "size"> & {
  size?: FieldSize;
  mono?: boolean;
}) {
  return <input {...rest} className={fieldClass({ size, mono, className })} />;
}

export function Select({
  size = "md",
  className,
  ...rest
}: Omit<ComponentProps<"select">, "size"> & { size?: FieldSize }) {
  // `select` has no size attribute, so the intersection needs no omission.

  return <select {...rest} className={fieldClass({ size, className })} />;
}

export function Textarea({
  className,
  rows = 3,
  ...rest
}: ComponentProps<"textarea">) {
  return (
    <textarea
      {...rest}
      rows={rows}
      className={[TEXTAREA, className].filter(Boolean).join(" ")}
    />
  );
}

/**
 * A label, its control and an optional hint. The control is the child, so the
 * label stays associated the accessible way — by wrapping it — without an id on
 * every field.
 */
export function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className={labelClass}>{label}</span>
      {children}
      {hint ? <span className={hintClass}>{hint}</span> : null}
    </label>
  );
}
