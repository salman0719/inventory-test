"use client";

import { useRouter } from "next/navigation";
import { Button, ButtonLink } from "@/components/ui/button";
import { useTransition, type ReactNode } from "react";
import { LinkBusy, TransitionBusy, useResultsRegion } from "./results-busy";

/**
 * The URL is still the filter state; the browser no longer navigates to set it.
 *
 * A native `method="get"` form throws the document away, so the shell, the session
 * and every query are fetched again and the screen is blank until the answer
 * arrives. This submits the same URL through the router inside a transition: the
 * current rows stay on screen, scroll position is kept, and Apply reports that the
 * request is in flight. `method`/`action` stay on the element so the query still
 * works before React hydrates.
 */
export function FilterForm({
  action,
  clearHref = action,
  filtered,
  children,
}: {
  action: string;
  /** Where Clear goes when the bare action would drop a param, e.g. the report. */
  clearHref?: string;
  filtered: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // A results region announces the change once, for the table and the pager both.
  const inResultsRegion = useResultsRegion();

  return (
    <form
      method="get"
      action={action}
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        const search = new URLSearchParams();
        new FormData(event.currentTarget).forEach((value, key) => {
          if (typeof value === "string" && value !== "") search.set(key, value);
        });
        const query = search.toString();
        startTransition(() => {
          router.push(query === "" ? action : `${action}?${query}`, {
            scroll: false,
          });
        });
      }}
      className="flex flex-wrap items-end gap-2 rounded border border-line bg-panel px-2.5 py-2"
    >
      <TransitionBusy id="filters" pending={pending} />
      {children}
      <Button
        type="submit"
        variant="primary"
        pending={pending}
        pendingLabel="Applying…"
      >
        Apply
      </Button>
      {filtered ? (
        <ButtonLink href={clearHref}>
          {/* Clear starts the same navigation Apply does, so the region has to hear
              about it too; otherwise only the bar moves and the rows stand still. */}
          <LinkBusy id="filters-clear" />
          Clear
        </ButtonLink>
      ) : null}
      {inResultsRegion ? null : (
        <span role="status" className="sr-only">
          {pending ? "Updating results" : ""}
        </span>
      )}
    </form>
  );
}
