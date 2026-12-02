import type { ComponentProps, ReactNode } from "react";
import { PanelLink } from "@/components/panel-link";
import { PendingLink } from "@/components/pending-link";

/**
 * One button shape for the whole app.
 *
 * Before this existed, every screen wrote its own classes: the same secondary
 * recipe was copy-pasted into seven files at three heights, and the primary
 * button was spelled five ways. Colour was already centralised in role tokens,
 * but height, padding, radius, label size and the disabled treatment were not, so
 * the product, settings and import screens had drifted apart. They now share this
 * file, and changing the shape is one edit.
 *
 * Use `Button` for a `<button>` and `ButtonLink` for anything that navigates, so a
 * control still looks the same whether it runs an action or opens a screen.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "control inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded font-medium";

/**
 * No height here on purpose. `globals.css` owns the control shape — 44 px below
 * 900 px, 30 px from 900 px up — and `BASE` carries the `control` marker it
 * matches, because a `ButtonLink` is an anchor rather than a `button` element. A
 * height in this table would be a second, always-losing copy of that rule.
 *
 * The larger screen therefore shares one control height across all three sizes,
 * which differ only in padding and label. `md` is the admin chrome; `lg` marks a
 * primary one-handed action such as the scan screen's.
 */
const SIZES: Record<ButtonSize, string> = {
  sm: "px-2 text-[11.5px]",
  md: "px-3 text-[12px]",
  lg: "px-3 text-[12px]",
};

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-accent font-semibold text-on-accent disabled:bg-line disabled:text-ink-faint",
  secondary:
    "border border-line bg-surface hover:border-accent hover:text-accent disabled:opacity-50",
  /** For a control beside a field: it should not read as a second submit. */
  ghost: "text-ink-muted hover:bg-panel hover:text-accent disabled:opacity-50",
  /** Destructive, but outlined: red is on the label until the pointer is on it. */
  danger:
    "border border-line bg-surface text-danger hover:border-danger hover:text-danger disabled:opacity-50",
};

/** The shape alone, for a link component that brings its own behaviour. */
export function buttonClass({
  variant = "secondary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return [BASE, SIZES[size], VARIANTS[variant], className]
    .filter(Boolean)
    .join(" ");
}

/**
 * A button that runs an action. `pending` disables it and, when `pendingLabel` is
 * given, replaces the label: "Saving…" rather than a dead "Save".
 */
export function Button({
  variant,
  size,
  className,
  pending = false,
  pendingLabel,
  disabled,
  children,
  ...rest
}: ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pending?: boolean;
  pendingLabel?: string;
}) {
  return (
    <button
      {...rest}
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      className={buttonClass({ variant, size, className })}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

type LinkButtonProps = Omit<ComponentProps<typeof PanelLink>, "className"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  /** Open in the detail panel: no route fetch, so no pending cue is needed. */
  panel?: boolean;
  children: ReactNode;
};

/**
 * A link shaped as a button. It stays a real anchor — middle click, new tab and
 * the pre-hydration page all behave as before — and a route link paints the
 * pending bar the moment it is clicked.
 */
export function ButtonLink({
  variant,
  size,
  className,
  panel = false,
  ...rest
}: LinkButtonProps) {
  const classes = buttonClass({ variant, size, className });
  return panel ? (
    <PanelLink {...rest} className={classes} />
  ) : (
    <PendingLink {...rest} className={classes} />
  );
}
