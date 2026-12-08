"use client";

/**
 * The remove control a photo carries, wherever the photo is shown.
 *
 * The gallery had it as an underlined "Remove" word and the receiving form had it
 * as a "×" badge that grew into "Remove?" on the first press. One round icon does
 * the same job in both places, and the press asks before anything is deleted:
 * `window.confirm` is the prompt the application has, and a photo that is gone
 * cannot be uploaded back.
 *
 * The label names the photo when it has a caption, so a reader who cannot see the
 * thumbnail still knows which one the control removes.
 *
 * It hangs off the thumbnail's top-right corner, half outside the picture: on a
 * 70px photo a badge inside the frame covers a fifth of the evidence, and a photo
 * is often brightest exactly where the badge would sit. `photo-remove` in
 * `globals.css` is what keeps it a circle, because the app's control floor would
 * otherwise stretch it.
 */
export function RemovePhotoButton({
  name,
  disabled,
  onRemove,
}: {
  /** The photo's caption, when the uploader gave one. */
  name?: string;
  disabled?: boolean;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={
        name
          ? `Remove ${name} from the order`
          : "Remove this photo from the order"
      }
      title="Remove this photo from the order"
      disabled={disabled}
      onClick={() => {
        const what = name ? `“${name}”` : "this photo";
        if (
          !window.confirm(
            `Remove ${what} from the order? This cannot be undone.`,
          )
        ) {
          return;
        }
        onRemove();
      }}
      className="photo-remove absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-ink-muted shadow-sm hover:border-danger hover:text-danger disabled:opacity-50"
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        aria-hidden
      >
        <path d="M5 5l14 14M19 5L5 19" />
      </svg>
    </button>
  );
}
