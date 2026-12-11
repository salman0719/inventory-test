import type { ComponentProps, ReactNode } from "react";
import {
  DictationButton,
  DictationMessage,
  DictationProvider,
} from "@/components/ui/dictation";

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
 *
 * A refused submission marks the control that caused it, not only a banner at the
 * bottom of the form: `invalid` paints that control, and `ErrorText` carries the
 * sentence directly under it.
 */
export type FieldSize = "sm" | "md" | "lg";

/** The small uppercase label every form puts above its control. */
export const labelClass = "text-label uppercase text-ink-muted";

/** A sentence under a field: what it is for, or what a blank means. */
export const hintClass = "text-[11px] text-ink-faint";

/** A sentence under a field the submission was refused for. */
export const errorClass = "text-[11px] text-danger";

const BASE =
  "w-full rounded border text-ink outline-none disabled:bg-panel disabled:text-ink-muted";

/**
 * The resting and refused skins are a pair, chosen here rather than composed by a
 * caller: with no class-merge utility, a later `bg-surface` and a `bg-danger-soft`
 * would be settled by the order Tailwind emits its rules, not by the caller.
 */
const SURFACE = "border-line bg-surface focus:border-accent";
const REFUSED = "border-danger bg-danger-soft focus:border-danger";

const SIZES: Record<FieldSize, string> = {
  sm: "px-2 text-[12px]",
  md: "px-2 text-[13px]",
  lg: "px-2.5 text-[13px]",
};

/**
 * Multi-line fields carry their own padding instead of a fixed height. `min-w-0`
 * lets one sit beside a dictation button and still shrink to the room left.
 */
const TEXTAREA =
  "w-full min-w-0 rounded border px-2 py-1.5 text-[13px] text-ink outline-none disabled:bg-panel disabled:text-ink-muted";

/** The control shape alone, for a field that brings its own behaviour. */
export function fieldClass({
  size = "md",
  mono = false,
  invalid = false,
  className,
}: {
  size?: FieldSize;
  mono?: boolean;
  invalid?: boolean;
  className?: string;
} = {}): string {
  return [
    BASE,
    SIZES[size],
    invalid ? REFUSED : SURFACE,
    mono ? "font-mono" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * The room the microphone takes on the right of a control. The button sits next
 * to the control, not inside it, in a 4 px gap, and the control gives up that
 * width: a text box that dictation can fill is narrower than one that cannot.
 * `min-w-0` lets the control shrink inside the row, since a flex item otherwise
 * refuses to go below its natural width.
 */
const DICTATION_ROW = "flex gap-1";
const DICTATION_CONTROL = "min-w-0 flex-1";

/**
 * A single-line text or number field. `mono` marks a code or a quantity.
 *
 * `dictation` puts a microphone to the right of the field, outside its border; it
 * is off by default and nothing shows unless a screen asks for it. The field sits
 * in a row only when the button is on, so the layout of the thirty-odd fields that
 * do not dictate is unchanged. A field the browser or the app has disabled, or one
 * that is read-only, gets a disabled microphone rather than a button that can only
 * refuse.
 */
export function Input({
  size = "md",
  mono = false,
  invalid = false,
  dictation = false,
  className,
  ...rest
}: Omit<ComponentProps<"input">, "size"> & {
  size?: FieldSize;
  mono?: boolean;
  invalid?: boolean;
  /** Show the microphone, and take dictation into this field. */
  dictation?: boolean;
}) {
  const field = (
    <input
      {...rest}
      aria-invalid={invalid || undefined}
      className={fieldClass({
        size,
        mono,
        invalid,
        className: dictation
          ? [className, DICTATION_CONTROL].filter(Boolean).join(" ")
          : className,
      })}
    />
  );

  if (!dictation) return field;

  // A span, not a div: `Field` wraps its control in a label, and a label may only
  // hold phrasing content. The row and the sentence share a column of their own, so
  // the gaps of whatever holds the field (`Field`'s own 4 px, or a form's) never
  // reach between the box and the sentence; the sentence keeps its 4 px of margin.
  return (
    <DictationProvider disabled={rest.disabled || rest.readOnly}>
      <span className="flex flex-col">
        <span data-dictation-root className={`${DICTATION_ROW} items-center`}>
          {field}
          <DictationButton />
        </span>
        <DictationMessage />
      </span>
    </DictationProvider>
  );
}

export function Select({
  size = "md",
  invalid = false,
  className,
  ...rest
}: Omit<ComponentProps<"select">, "size"> & {
  size?: FieldSize;
  invalid?: boolean;
}) {
  // `select` has no size attribute, so the intersection needs no omission.

  return (
    <select
      {...rest}
      aria-invalid={invalid || undefined}
      className={fieldClass({ size, invalid, className })}
    />
  );
}

/**
 * A multi-line field. It takes no microphone of its own: a `Field` with `dictation`
 * puts the button beside the box, at the top, so the caret's first line is never
 * covered and the box's scrollbar stays clear of the button.
 */
export function Textarea({
  invalid = false,
  className,
  rows = 3,
  ...rest
}: ComponentProps<"textarea"> & {
  invalid?: boolean;
}) {
  return (
    <textarea
      {...rest}
      rows={rows}
      aria-invalid={invalid || undefined}
      className={[TEXTAREA, invalid ? REFUSED : SURFACE, className]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

/**
 * The sentence under a control the submission was refused for. Let it be the id
 * the control's `aria-describedby` names: the message then belongs to the field,
 * so a screen reader reads it with the input rather than leaving it as loose text.
 */
export function ErrorText({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  return (
    <span id={id} className={errorClass}>
      {children}
    </span>
  );
}

/**
 * A label, its control and an optional hint. The control is the child, so the
 * label stays associated the accessible way — by wrapping it — without an id on
 * every field.
 *
 * `dictation` puts the microphone to the right of the control, outside its border
 * and level with its first line; the control gives up that width. The field it
 * dictates into is the control inside this label — the label holds exactly one.
 */
export function Field({
  label,
  hint,
  dictation = false,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** Put a microphone at the right of the label row. */
  dictation?: boolean;
  children: ReactNode;
}) {
  // The control and its button share a row, and the button is pinned to the top so
  // it sits level with a text box's first line rather than its middle. The row and
  // the sentence are one child, so the `gap-1` below spaces the label, that child
  // and the hint, and never the sentence from its own box.
  const content = (
    <label
      data-dictation-root={dictation ? "" : undefined}
      className="flex flex-col gap-1"
    >
      <span className={labelClass}>{label}</span>
      {dictation ? (
        <span className="flex flex-col">
          <span className={`${DICTATION_ROW} items-start`}>
            {children}
            <DictationButton />
          </span>
          <DictationMessage />
        </span>
      ) : (
        children
      )}
      {hint ? <span className={hintClass}>{hint}</span> : null}
    </label>
  );

  if (!dictation) return content;

  return <DictationProvider>{content}</DictationProvider>;
}
