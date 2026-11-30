import type { ReactNode } from "react";

/**
 * One dashed block for every empty list and permission note.
 *
 * Sixteen screens wrote the same panel: the same dashed border, the same padding,
 * the same 13 px title over a muted line, and a call to action retyped at each.
 * They had drifted — one was 10 px shorter, the copy column was 46, 48 or 52
 * characters wide depending on the file, and a screen with two actions laid them
 * out by hand. The panel is now one edit.
 *
 * `variant="inline"` is the same dashed border without the panel: one muted
 * sentence in the flow of a screen, where a whole empty state would be too much —
 * a role that may read a sheet but not count it.
 *
 * `action` takes the controls themselves rather than a href, so a screen still
 * chooses its own `ButtonLink` variant and whether the button opens a panel; the
 * wrapper only places them, centred, and wraps two onto a second line on a phone.
 */
export type NoticeVariant = "panel" | "inline";

export function Notice({
  title,
  action,
  variant = "panel",
  className,
  children,
}: {
  title?: ReactNode;
  /** In visual order, primary action first. */
  action?: ReactNode;
  variant?: NoticeVariant;
  className?: string;
  children: ReactNode;
}) {
  if (variant === "inline") {
    return (
      <p
        className={[
          "rounded border border-dashed border-line px-3 py-2.5 text-[12px] text-ink-muted",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {children}
      </p>
    );
  }

  return (
    <div
      className={[
        "rounded border border-dashed border-line bg-panel px-4 py-12 text-center",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {title ? <p className="text-[13px] font-medium">{title}</p> : null}
      <p className="mx-auto mt-1 max-w-[48ch] text-[12px] text-ink-muted">
        {children}
      </p>
      {action ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}
