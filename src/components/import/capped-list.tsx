"use client";

import { useState } from "react";

/**
 * A capped validation list with a show-all toggle.
 *
 * Both import workbenches show the first few errors/warnings and used to end
 * with a dead "and N more" line the user could not act on. This renders the
 * visible slice plus a button that expands to every entry and collapses back,
 * so the whole list is one click away without pushing the review step to an
 * unreasonable height on first paint.
 *
 * The expanded state resets whenever the entry set changes (a new file parses
 * into new keys), so a re-upload never opens on a stale expanded list. The
 * entries array itself is rebuilt every render, which is why the effect tracks
 * a key signature string rather than the array identity.
 */
export type CappedEntry = {
  key: string;
  rowNumber: number;
  message: string;
};

type CappedListProps = {
  entries: CappedEntry[];
  limit: number;
  /** Plural noun for the toggle label, e.g. "errors" or "warnings". */
  noun: string;
  listClassName: string;
  toneClassName: string;
};

export function CappedList(props: CappedListProps) {
  // Remounting on a new entry set resets the expanded state, so a re-upload
  // never opens on a stale expanded list. The signature string (not the array
  // identity, which is rebuilt every render) is the remount trigger.
  const signature = props.entries.map((entry) => entry.key).join("\n");
  return <CappedListInner key={signature} {...props} />;
}

function CappedListInner({
  entries,
  limit,
  noun,
  listClassName,
  toneClassName,
}: CappedListProps) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? entries : entries.slice(0, limit);
  const hidden = entries.length - visible.length;

  return (
    <>
      <ul className={listClassName}>
        {visible.map((entry) => (
          <li key={entry.key}>
            Row {entry.rowNumber}: {entry.message}
          </li>
        ))}
      </ul>
      {hidden > 0 || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className={`mt-1 cursor-pointer text-[11px] font-medium underline underline-offset-2 ${toneClassName}`}
        >
          {expanded
            ? `Show fewer ${noun}`
            : `Show all ${entries.length} ${noun} (${hidden} more)`}
        </button>
      ) : null}
    </>
  );
}
