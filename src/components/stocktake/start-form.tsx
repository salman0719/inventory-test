"use client";

import { useActionState, useState } from "react";
import {
  startStocktakeAction,
  type StocktakeFormState,
} from "@/app/(app)/stocktake/actions";
import type { CategoryOption } from "@/lib/products";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";

/**
 * Start a sheet. The filters are stored with the session and decide which products
 * get a line; every active product is counted when both are empty.
 */
export function StartStocktakeForm({
  categories,
}: {
  categories: CategoryOption[];
}) {
  const [state, formAction, pending] = useActionState<
    StocktakeFormState,
    FormData
  >(startStocktakeAction, {});
  // Held in state so a rejected scope keeps what was typed, not a reset form.
  const [categoryId, setCategoryId] = useState("");
  const [search, setSearch] = useState("");

  return (
    <form action={formAction} className="flex flex-col gap-2.5">
      <div className="grid gap-2 sm:grid-cols-[200px_minmax(0,1fr)]">
        <Field label="Category">
          <Select
            name="categoryId"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Name or SKU contains">
          <Input
            name="search"
            maxLength={80}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Leave empty to count everything"
          />
        </Field>
      </div>

      <p className="text-[11px] text-ink-muted">
        The sheet snapshots what is on hand now. Products added to the catalogue
        after it opens are not part of this count.
      </p>

      {state.error ? (
        <p
          role="alert"
          className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger"
        >
          {state.error}
        </p>
      ) : null}

      <Button
        type="submit"
        variant="primary"
        className="sm:w-fit"
        pending={pending}
        pendingLabel="Opening sheet…"
      >
        Start counting
      </Button>
    </form>
  );
}
