import type { ReactNode } from "react";

/**
 * One badge for the whole app: the status pill beside a row and the quiet marker
 * inside a line of text.
 *
 * Stock, orders and registrations each had their own chip component with its own
 * colour map, and six active/archived markers were written inline in two tables.
 * The maps had already drifted — a draft order and a cancelled one were tones of
 * grey decided separately. Every tone is now a role token here, so a token change
 * reaches every status at once.
 *
 * `variant` is the role, not a density knob:
 *
 * - `pill` — a status beside a row or a card: stock, order, supplier state.
 * - `decision` — an admin decision, a little louder: bordered and semibold.
 * - `tag` — a quiet inline marker that sits inside a line of text, like
 *   "Archived" after a product name.
 *
 * `dot` draws the dot-plus-word shape (0006): colour is never the only signal, and
 * the word is what a screen reader and a colour-blind operator read. It belongs to
 * the pill; a decision and a tag are words on their own.
 *
 * `className` is for layout only (`ml-2`, `align-middle`) — colour comes from
 * `tone`, and there is no class-merge utility to settle a conflict.
 */
export type BadgeTone =
  "neutral" | "faint" | "accent" | "success" | "warning" | "danger";
export type BadgeVariant = "pill" | "decision" | "tag";

/**
 * `fill` is the tint and the text; `line` is the same tint as a border, used by
 * the two variants that draw one. `neutral` and `faint` are the greys: a draft
 * against a cancelled order, an archived record against a quiet one.
 */
const TONES: Record<BadgeTone, { fill: string; line: string }> = {
  neutral: { fill: "bg-panel text-ink-muted", line: "border-line" },
  faint: { fill: "bg-panel text-ink-faint", line: "border-line" },
  accent: { fill: "bg-accent-soft text-accent", line: "border-accent-soft" },
  success: {
    fill: "bg-success-soft text-success",
    line: "border-success-soft",
  },
  warning: {
    fill: "bg-warning-soft text-warning",
    line: "border-warning-soft",
  },
  danger: { fill: "bg-danger-soft text-danger", line: "border-danger-soft" },
};

const VARIANTS: Record<BadgeVariant, string> = {
  pill: "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap",
  decision:
    "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tracking-[0.02em] whitespace-nowrap",
  tag: "inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] tracking-[0.06em] uppercase whitespace-nowrap",
};

export function Badge({
  tone = "neutral",
  variant = "pill",
  dot = false,
  className,
  children,
}: {
  tone?: BadgeTone;
  variant?: BadgeVariant;
  /** The dot that keeps colour from being the only signal. */
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { fill, line } = TONES[tone];
  return (
    <span
      className={[
        VARIANTS[variant],
        fill,
        variant === "pill" ? "" : line,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {dot ? (
        <span
          aria-hidden
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {children}
    </span>
  );
}
